import type { Express } from 'express';
import { LLM_TIMEOUT, type AIProvider } from './index.ts';
import { loadSummaryData } from './summaryData.ts';
import { getAdmin } from '../notify/admin.ts';
import { addressInstruction, dialectInstruction, modelRisk } from '../risk/ai.ts';
import type { AddressForm } from '../../src/shared/types.ts';

const ID = /^[a-zA-Z0-9_-]{1,128}$/;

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
      const identity = await admin.auth.verifyIdToken(token, true).catch(() => null);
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
}
