import type { Express } from 'express';
import { LLM_TIMEOUT, type AIProvider } from './index.ts';
import { loadSummaryData } from './summaryData.ts';
import { maskWithRestore } from './privacy.ts';
import { getAdmin } from '../notify/admin.ts';
import { addressInstruction, dialectInstruction, modelRisk } from '../risk/ai.ts';
import type { AddressForm } from '../../src/shared/types.ts';

const ID = /^[a-zA-Z0-9_-]{1,128}$/;
const ALLOWED_AUDIO_MIME = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-m4a',
  'audio/aac',
]);
const MAX_AUDIO_BASE64_LEN = 6_500_000; // ~4.8 MB binary audio (~4–6 min compressed)

function parseAddressForm(value: unknown): AddressForm {
  return value === 'male' || value === 'female' ? value : 'unspecified';
}

function boundedNumber(value: unknown, min: number, max: number): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : undefined;
}

export function registerAgentRoutes(app: Express, ai: AIProvider, adminProvider = getAdmin): void {
  // 1. Agent Check-in Framing & Closing Reflection
  app.post('/api/agent/checkin-reflection', async (req, res) => {
    try {
      const { dialect = 'egyptian', mood, sleepHours, medicationTaken, riskLevel } = req.body ?? {};
      const addressForm = parseAddressForm(req.body?.addressForm);
      if (!ai.available) {
        return res.status(503).json({ error: ai.unavailableReason });
      }

      const systemInstruction = `You are Etamman (اطمّن), a supportive non-clinical mental health follow-up companion.
${dialectInstruction(dialect)}
${addressInstruction(addressForm, dialect)}
Rules:
- Never diagnose, never mention clinical scores (PHQ/GAD/ASRM), never advise changing medication.
- Never use forbidden words like "مريض", "مرض", "اضطراب", "فشلت", "patient", "disorder".
- Write 1-2 short, warm, encouraging sentences based on today's de-identified check-in summary.
- If riskLevel >= 2, gently mention we will check in a little earlier tomorrow without alarming words.`;

      const prompt = `De-identified check-in data: mood=${boundedNumber(mood, 0, 10) ?? 'unknown'}/10, sleepHours=${boundedNumber(sleepHours, 0, 24) ?? 'unknown'}, medicationTaken=${typeof medicationTaken === 'boolean' ? medicationTaken : 'unknown'}, ruleRiskLevel=${modelRisk(riskLevel)}.`;

      const reflection = await ai.generateText({
        system: systemInstruction,
        prompt,
        effort: 'low',
        timeoutMs: 18000,
      });

      return res.json({ reflection });
    } catch (err) {
      const timeout = err instanceof Error && err.message === LLM_TIMEOUT;
      console.warn('[checkin-reflection] AI request failed');
      return res.status(timeout ? 504 : 500).json({ error: 'Could not generate reflection' });
    }
  });

  // 4. Pre-Visit Clinical Summary with Discrepancy Detection & Citations (SRS SUM-01, SUM-02)
  app.post('/api/agent/pre-visit-summary', async (req, res) => {
    try {
      const { locale, subjectUid } = req.body ?? {};
      if (typeof subjectUid !== 'string' || !ID.test(subjectUid)) {
        return res.status(400).json({ error: 'Invalid patient record' });
      }
      const token = /^Bearer (.+)$/.exec(req.header('authorization') || '')?.[1];
      if (!token) return res.status(401).json({ error: 'Sign in to continue' });
      const admin = adminProvider();
      if (!admin) return res.status(503).json({ error: 'Clinical summaries unavailable' });
      const identity = await admin.auth.verifyIdToken(token).catch((err) => {
        console.warn('[pre-visit-summary] verifyIdToken failed:', (err as { code?: string })?.code ?? (err instanceof Error ? err.message : String(err)));
        return null;
      });
      if (!identity) return res.status(401).json({ error: 'Sign in again to continue' });

      const subjectRef = admin.db.doc(`subjects/${subjectUid}`);
      const linkRef = admin.db.doc(`links/${subjectUid}_${identity.uid}_doctor`);
      const [doctor, subject, link] = await Promise.all([
        admin.db.doc(`doctors/${identity.uid}`).get(), subjectRef.get(), linkRef.get(),
      ]);
      const canSummarize = (patient: typeof subject, careLink: typeof link) =>
        patient.exists && (
          (patient.get('isSyntheticDemo') === true && patient.get('demoOwnerUid') === identity.uid) ||
          (patient.get('consent.shareWithDoctor') === true && careLink.get('status') === 'active' &&
            careLink.get('type') === 'doctor' && careLink.get('memberUid') === identity.uid && careLink.get('subjectUid') === subjectUid)
        );
      if (doctor.get('status') !== 'verified' || !canSummarize(subject, link)) {
        return res.status(403).json({ error: 'You cannot generate a summary for this patient' });
      }
      if (!ai.available) return res.status(503).json({ error: 'Clinical summaries unavailable' });

      const protocols = subject.get('protocolIds');
      const profile = await admin.db.doc(`users/${subjectUid}`).get();
      const data = await loadSummaryData(admin.db, subjectUid, Array.isArray(protocols) ? protocols : [], [
        subject.get('displayName'), profile.get('displayName'), doctor.get('displayName'), identity.name,
      ]);
      // Recheck consent after reading the record and before sending the model request.
      const [currentSubject, currentLink] = await Promise.all([subjectRef.get(), linkRef.get()]);
      if (!canSummarize(currentSubject, currentLink)) {
        return res.status(403).json({ error: 'Patient sharing is no longer available' });
      }

      const langNote =
        locale !== 'en'
          ? 'Write clinical summary, discrepancies, and suggestedQuestions in clear, professional Arabic clinical phrasing.'
          : 'Write clinical summary, discrepancies, and suggestedQuestions in concise, professional English.';

      const systemInstruction = `You are a clinical synthesis assistant preparing a 1-page pre-visit briefing for a psychiatrist.
${langNote}
STRICT RULES:
- Base EVERY claim strictly on the provided de-identified check-ins, alerts, medications, medication adherence logs, and relative reports.
- Cite dates explicitly (e.g. "2026-12-08").
- Explicitly note which specific medications were missed (with reasons if provided) and any active gradual taper schedule and stop dates.
- Highlight any discrepancies between the patient's self-reports and the trusted relative's observations (for example, patient reporting good sleep while relative reports staying awake until dawn, or patient claiming full adherence while relative reports missed doses).
- Do NOT prescribe, diagnose, or suggest changing medication doses; suggest 3-4 focused session discussion questions.`;

      const prompt = `Active protocol modules: ${JSON.stringify(data.protocolIds)}
Doctor's medication plan & taper schedules (as recorded by the doctor): ${JSON.stringify(data.medications)}
Daily medication adherence logs (missed meds & reasons): ${JSON.stringify(data.medicationLogs)}
Recent check-ins (de-identified): ${JSON.stringify(data.checkins)}
Alerts: ${JSON.stringify(data.alerts)}
Relative observer reports: ${JSON.stringify(data.reports)}
Periodic questionnaires (PHQ-9 / GAD-7 totals and standard bands): ${JSON.stringify(data.questionnaires)}
Note: "dailyIndicators" are single daily items, not validated scale totals; do not present them as PHQ/GAD scores.`;

      const parsed = await ai.generateJson<Record<string, unknown>>({
        system: systemInstruction,
        prompt,
        effort: 'medium',
        timeoutMs: 30000,
        schema: {
          type: 'object',
          properties: {
            text: {
              type: 'string',
              description: 'Concise overall clinical synthesis paragraph with inline date citations.',
            },
            trendSummary: {
              type: 'string',
              description: 'Key trend shifts in mood, sleep, energy, and medication adherence.',
            },
            discrepancies: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  topic: { type: 'string' },
                  subjectStatement: { type: 'string' },
                  relativeStatement: { type: 'string' },
                  dateRef: { type: 'string' },
                },
                required: ['topic', 'subjectStatement', 'relativeStatement', 'dateRef'],
              },
            },
            suggestedQuestions: { type: 'array', items: { type: 'string' } },
            citations: { type: 'array', items: { type: 'string' } },
          },
          required: ['text', 'trendSummary', 'discrepancies', 'suggestedQuestions', 'citations'],
        },
      });
      return res.json({
        ...parsed,
        checkinCount: data.checkins.length,
        modelVersion: ai.modelId,
        promptVersion: 'v1.1-previsit',
      });
    } catch (err) {
      const timeout = err instanceof Error && err.message === LLM_TIMEOUT;
      console.warn('[pre-visit-summary] Summary request failed');
      return res.status(timeout ? 504 : 500).json({ error: 'Could not generate pre-visit summary' });
    }
  });

  // Shared guard for clinician-only note voice/AI endpoints
  async function verifyDoctorForPatient(
    req: Parameters<Parameters<Express['post']>[1]>[0],
    subjectUid: string
  ): Promise<
    | { ok: true; knownNames: unknown[] }
    | { ok: false; status: number; error: string }
  > {
    const token = /^Bearer (.+)$/.exec(req.header('authorization') || '')?.[1];
    if (!token) return { ok: false, status: 401, error: 'Sign in to continue' };
    const admin = adminProvider();
    if (!admin) return { ok: false, status: 503, error: 'AI note service unavailable' };
    const identity = await admin.auth.verifyIdToken(token).catch((err) => {
      console.warn('[verifyDoctorForPatient] verifyIdToken failed:', (err as { code?: string })?.code ?? (err instanceof Error ? err.message : String(err)));
      return null;
    });
    if (!identity) return { ok: false, status: 401, error: 'Sign in again to continue' };

    const [doctor, subject, link, profile] = await Promise.all([
      admin.db.doc(`doctors/${identity.uid}`).get(),
      admin.db.doc(`subjects/${subjectUid}`).get(),
      admin.db.doc(`links/${subjectUid}_${identity.uid}_doctor`).get(),
      admin.db.doc(`users/${subjectUid}`).get(),
    ]);

    const isDemoOwner =
      subject.get('isSyntheticDemo') === true && subject.get('demoOwnerUid') === identity.uid;
    const isLinkedVerifiedDoctor =
      doctor.get('status') === 'verified' &&
      link.get('status') === 'active' &&
      link.get('type') === 'doctor' &&
      link.get('memberUid') === identity.uid &&
      link.get('subjectUid') === subjectUid;
    const hasAccess = subject.exists && (isDemoOwner || isLinkedVerifiedDoctor);

    if (!hasAccess) {
      return { ok: false, status: 403, error: 'You cannot access notes for this patient' };
    }

    return {
      ok: true,
      knownNames: [
        subject.get('displayName'),
        profile.get('displayName'),
        doctor.get('displayName'),
        identity.name,
      ],
    };
  }

  // 5. Enhance dictated or typed clinical care-team note (grammar, punctuation, sentence structure)
  app.post('/api/agent/enhance-note', async (req, res) => {
    try {
      const { subjectUid, text, language } = req.body ?? {};
      if (typeof subjectUid !== 'string' || !ID.test(subjectUid)) {
        return res.status(400).json({ error: 'Invalid patient record' });
      }
      if (typeof text !== 'string') {
        return res.status(400).json({ error: 'Note text is required' });
      }
      const trimmed = text.trim();
      if (trimmed.length < 3 || trimmed.length > 2000) {
        return res.status(400).json({ error: 'Note text must be between 3 and 2000 characters' });
      }

      const authCheck = await verifyDoctorForPatient(req, subjectUid);
      if (!authCheck.ok) {
        return res.status(authCheck.status).json({ error: authCheck.error });
      }
      if (!ai.available) {
        return res.status(503).json({ error: ai.unavailableReason || 'AI note enhancement unavailable' });
      }

      const mask = maskWithRestore(authCheck.knownNames)(trimmed);
      const langHint =
        language === 'ar'
          ? 'The note was dictated primarily in Arabic (possibly with English medication names). Output clean, formal, natural Modern Standard Arabic clinical phrasing while keeping English medication names and doses intact.'
          : language === 'en'
            ? 'The note was dictated primarily in English. Output clean, grammatical, concise professional clinical English.'
            : 'Preserve the original language of the note (Arabic, English, or natural mixed Arabic/English clinical phrasing). If Arabic, polish colloquial dictated speech into clear, professional Modern Standard Arabic clinical phrasing while keeping English medication names and doses intact.';

      const placeholderRule =
        mask.count > 0
          ? '\n- Keep every masked placeholder (such as __NAME_1__, __PHONE_1__, __EMAIL_1__) that appears in the input EXACTLY verbatim (same spelling and underscores).'
          : '\n- Do NOT invent or insert any placeholders such as __NAME_1__, __PHONE_1__, or __EMAIL_1__.';

      const systemInstruction = `You are a clinical documentation editor assisting a verified psychiatrist or therapist.
Your ONLY job is to fix grammar, spelling, punctuation, speech-to-text transcription mistakes, and sentence structure in a private care-team handover note.

STRICT SAFETY & ACCURACY RULES:
- ${langHint}
- Preserve 100% of the clinical meaning, facts, symptoms, dates, numbers, dosages, units, frequencies, and negations ("no", "did not", "لا", "لم").
- NEVER invent, assume, add, or remove any clinical fact, diagnosis, medication, recommendation, or risk assessment.
- NEVER add greetings, disclaimers, bullet headers not implied by the text, or commentary.${placeholderRule}
- Keep the enhanced note concise and at most 2000 characters.
- Combine fragmented dictated clauses into smooth, well-structured complete sentences with proper punctuation (Arabic "،" and "." for Arabic; "," and "." for English).`;

      const parsed = await ai.generateJson<{
        enhancedText?: unknown;
        language?: unknown;
      }>({
        system: systemInstruction,
        prompt: `Raw doctor note to edit for grammar and sentence structure:\n"""\n${mask.masked}\n"""`,
        effort: 'low',
        preferFast: true,
        timeoutMs: 25000,
        schema: {
          type: 'object',
          properties: {
            enhancedText: {
              type: 'string',
              description: 'The complete edited note with corrected grammar, punctuation, and sentence structure.',
            },
            language: {
              type: 'string',
              description: 'Detected language of the note: ar, en, or mixed.',
            },
          },
          required: ['enhancedText', 'language'],
        },
      });

      const rawEnhanced = typeof parsed?.enhancedText === 'string' ? parsed.enhancedText.trim() : '';
      if (!rawEnhanced) {
        return res.status(502).json({ error: 'Could not enhance note text' });
      }
      const restored = mask.restore(rawEnhanced).trim().slice(0, 2000);
      const detectedLang =
        parsed?.language === 'ar' || parsed?.language === 'en' || parsed?.language === 'mixed'
          ? parsed.language
          : /[\u0600-\u06FF]/.test(restored)
            ? 'ar'
            : 'en';

      return res.json({
        enhancedText: restored,
        language: detectedLang,
        changed: restored !== trimmed,
        modelVersion: ai.modelId,
      });
    } catch (err) {
      const timeout = err instanceof Error && err.message === LLM_TIMEOUT;
      const errMsg = err instanceof Error ? err.message : String(err);
      const statusCode = (err as { status?: number } | null)?.status;
      console.warn('[enhance-note] AI request failed:', statusCode ?? '', errMsg);
      if (timeout) {
        return res.status(504).json({ error: 'AI request timed out, please retry' });
      }
      if (statusCode === 429 || errMsg.includes('429') || errMsg.includes('RESOURCE_EXHAUSTED')) {
        return res.status(429).json({ error: 'AI rate limit reached. Please wait a few seconds and try again.' });
      }
      if (
        statusCode === 503 ||
        errMsg.includes('503') ||
        errMsg.includes('high demand') ||
        errMsg.includes('UNAVAILABLE')
      ) {
        return res.status(503).json({ error: 'AI service is temporarily busy. Please try again in a few seconds.' });
      }
      if (errMsg.includes('API_KEY_INVALID') || errMsg.includes('PERMISSION_DENIED')) {
        return res.status(503).json({ error: 'AI service credentials error on the server.' });
      }
      return res.status(500).json({ error: 'Could not enhance note right now. Please try again.' });
    }
  });

  // 6. Fallback speech-to-text transcription when browser SpeechRecognition is unavailable
  app.post('/api/agent/transcribe-note', async (req, res) => {
    try {
      const { subjectUid, audioBase64, mimeType, language } = req.body ?? {};
      if (typeof subjectUid !== 'string' || !ID.test(subjectUid)) {
        return res.status(400).json({ error: 'Invalid patient record' });
      }
      if (typeof audioBase64 !== 'string' || audioBase64.length < 100 || audioBase64.length > MAX_AUDIO_BASE64_LEN) {
        return res.status(400).json({ error: 'Invalid audio recording size' });
      }
      const cleanMime = typeof mimeType === 'string' ? mimeType.split(';')[0].trim().toLowerCase() : '';
      if (!ALLOWED_AUDIO_MIME.has(cleanMime)) {
        return res.status(400).json({ error: 'Unsupported audio format' });
      }

      const authCheck = await verifyDoctorForPatient(req, subjectUid);
      if (!authCheck.ok) {
        return res.status(authCheck.status).json({ error: authCheck.error });
      }
      if (!ai.available || typeof ai.transcribeAudio !== 'function') {
        return res.status(503).json({ error: ai.unavailableReason || 'Audio transcription unavailable' });
      }

      const result = await ai.transcribeAudio({
        base64Data: audioBase64,
        mimeType: cleanMime,
        languageHint: typeof language === 'string' ? language : undefined,
        timeoutMs: 30000,
      });

      return res.json({
        text: result.text.slice(0, 2000),
        modelVersion: result.modelVersion,
      });
    } catch (err) {
      const timeout = err instanceof Error && err.message === LLM_TIMEOUT;
      console.warn('[transcribe-note] Audio transcription failed');
      return res.status(timeout ? 504 : 500).json({ error: 'Could not transcribe audio right now' });
    }
  });
}
