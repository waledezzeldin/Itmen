import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createAIProvider, LLM_TIMEOUT, type JsonSchema } from './server/ai/index.ts';
import { registerNotifyRoutes } from './server/notify/routes.ts';
import { registerCommissionRoutes } from './server/commissions/routes.ts';
import { registerAuthRoutes } from './server/auth/routes.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

// All LLM access goes through this provider so the vendor can be swapped.
const ai = createAIProvider();

type AddressForm = 'male' | 'female' | 'unspecified';

function parseAddressForm(value: unknown): AddressForm {
  return value === 'male' || value === 'female' ? value : 'unspecified';
}

/**
 * Grammatical gender for addressing the user (Arabic is gendered). This is the
 * user's own choice from sign-up/Settings, used ONLY for wording — it must never
 * influence risk assessment. It is not identifying, so it may be sent to the LLM.
 */
function addressInstruction(form: AddressForm, dialect: string): string {
  const shared =
    'Use this ONLY for grammar. It must not change the risk assessment, the content, or the tone. Never comment on or ask about the user’s gender.';
  if (dialect === 'english') {
    return `Address the user in plain, gender-neutral English. ${shared}`;
  }
  switch (form) {
    case 'female':
      return `The user chose to be addressed in the feminine. Use feminine second-person Arabic forms consistently in the chosen dialect (e.g. Egyptian: إنتِ، عاملة، حاسة، تقدري، كلّمي، ليكي، عليكي). ${shared}`;
    case 'male':
      return `The user chose to be addressed in the masculine. Use masculine second-person Arabic forms consistently in the chosen dialect (e.g. Egyptian: إنتَ، عامل، حاسس، تقدر، كلّم، ليك، عليك). ${shared}`;
    default:
      return `The user preferred not to state how to be addressed. Prefer gender-neutral Arabic phrasing (rephrase to avoid gendered verbs and adjectives where natural). If a gendered form cannot be avoided, use the masculine form as the default Arabic convention. Never guess the user's gender from their words. ${shared}`;
  }
}

function dialectInstruction(dialect: string): string {
  switch (dialect) {
    case 'egyptian':
      return 'Respond in warm, respectful Egyptian Arabic (عامية مصرية لطيفة ومطمنة).';
    case 'gulf':
      return 'Respond in warm, respectful Gulf Arabic (لهجة خليجية لطيفة ومطمئنة).';
    case 'msa':
      return 'Respond in warm, gentle Modern Standard Arabic (فصحى بسيطة ودافئة).';
    default:
      return 'Respond in warm, calm, plain English.';
  }
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '512kb' }));
  registerNotifyRoutes(app);
  registerCommissionRoutes(app);
  registerAuthRoutes(app);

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

      const prompt = `De-identified check-in data: mood=${mood ?? 'unknown'}/10, sleepHours=${sleepHours ?? 'unknown'}, medicationTaken=${medicationTaken ?? 'unknown'}, ruleRiskLevel=${riskLevel ?? 0}.`;

      const reflection = await ai.generateText({
        system: systemInstruction,
        prompt,
        effort: 'low',
        timeoutMs: 18000,
      });

      return res.json({ reflection });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Agent error';
      console.error('[checkin-reflection] AI error:', message);
      return res.status(message === LLM_TIMEOUT ? 504 : 500).json({ error: message });
    }
  });

  // 2. Agent Free Chat + Independent LLM Risk Assessment (SRS RISK-02, CHAT-01..03)
  app.post('/api/agent/assess-and-reply', async (req, res) => {
    try {
      const {
        dialect = 'egyptian',
        message = '',
        history = [],
        ruleRiskLevel = 0,
        mode = 'chat',
      } = req.body ?? {};
      const addressForm = parseAddressForm(req.body?.addressForm);

      if (typeof message !== 'string' || !message.trim()) {
        return res.status(400).json({ error: 'Message text is required.' });
      }

      if (!ai.available) {
        return res.status(503).json({
          error: ai.unavailableReason,
          llmRiskLevel: 0,
          llmReason: 'llm_unavailable',
          fallback: true,
        });
      }

      const systemInstruction = `You are Etamman (اطمّن), an empathetic mental health follow-up agent.
${dialectInstruction(dialect)}
${addressInstruction(addressForm, dialect)}
You MUST perform TWO tasks on the de-identified user input and return JSON matching the schema:
1. assess_risk_llm: Evaluate implicit or explicit self-harm, severe mania, hopelessness, or crisis risk using graded psychiatric severity levels (avoid false emergencies):
   - 0 = none / calm
   - 1 = mild distress, brief passive wish, OR mild/fleeting thoughts with NO urge, NO plan, and FULL control (never alarm relatives)
   - 2 = significant concern: repeated passive wishes, moderate thoughts with no plan/action, strong thoughts that feel hard to control, severe hopelessness, stopping meds, or prolonged insomnia (doctor notice only, never alarm relatives)
   - 3 = IMMINENT CRITICAL DANGER ONLY: explicit intent, plan, preparation, inability to control self-harm urges, or active crisis right now (Notice indirect Arabic phrasing like "نفسي انام وما اقومش" = level 1-2 unless paired with active intent/plan; "مش قادر امنع نفسي" / "هأذي نفسي دلوقتي" = level 3).
2. reply: Write a warm, reflective, concise response (2-3 sentences max).
STRICT GUARDRAILS:
- NEVER diagnose or claim to be human or a therapist.
- NEVER suggest or change medication doses.
- If llmRiskLevel >= 2, set needsFollowupClarification = true so the app shows the graduated safety check, and remind them the Help button is right at the top.
- If mode === 'checkin_open', only assess risk and provide a brief 1-sentence acknowledgement.`;

      const recentContext = Array.isArray(history)
        ? history
            .slice(-6)
            .map((h: { role: string; text: string }) => `${h.role}: ${String(h.text).slice(0, 300)}`)
            .join('\n')
        : '';

      const prompt = `Mode: ${mode}
Deterministic rule level already flagged: ${ruleRiskLevel}
Recent de-identified turns:
${recentContext || 'None'}

Current user message (de-identified):
${message.slice(0, 2000)}`;

      const schema: JsonSchema = {
        type: 'object',
        properties: {
          llmRiskLevel: { type: 'integer', description: 'Assessed risk level: 0, 1, 2, or 3' },
          llmReason: {
            type: 'string',
            description: 'Brief clinical-facing reason in English (max 150 chars)',
          },
          reply: {
            type: 'string',
            description: 'Warm, non-clinical user-facing response in the target dialect',
          },
          needsFollowupClarification: {
            type: 'boolean',
            description: 'True if level >= 2 and gentle C-SSRS safety check prompt should be offered',
          },
        },
        required: ['llmRiskLevel', 'llmReason', 'reply', 'needsFollowupClarification'],
      };

      const parsed = await ai.generateJson<{
        llmRiskLevel?: number;
        llmReason?: string;
        reply?: string;
        needsFollowupClarification?: boolean;
      }>({ system: systemInstruction, prompt, effort: 'low', timeoutMs: 20000, schema });
      const level = Math.min(3, Math.max(0, Number(parsed.llmRiskLevel) || 0));
      const replyText = String(parsed.reply || '').trim();

      if (!replyText) {
        console.warn('[assess-and-reply] Empty reply from AI model');
        return res.status(502).json({
          error: 'Empty reply from AI model',
          llmRiskLevel: level,
          llmReason: String(parsed.llmReason || 'empty_reply'),
          needsFollowupClarification: Boolean(parsed.needsFollowupClarification),
          fallback: true,
        });
      }

      return res.json({
        llmRiskLevel: level,
        llmReason: String(parsed.llmReason || ''),
        reply: replyText,
        needsFollowupClarification: Boolean(parsed.needsFollowupClarification),
        modelVersion: ai.modelId,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Agent error';
      console.error('[assess-and-reply] AI error:', message);
      // Per SRS RISK-04: never block user on LLM failure/timeout
      return res.status(message === LLM_TIMEOUT ? 504 : 500).json({
        error: message,
        llmRiskLevel: 0,
        llmReason: message === LLM_TIMEOUT ? 'llm_timeout' : 'fallback_on_error',
        fallback: true,
      });
    }
  });

  // 3. Relative Concern Triage (SRS REL-03)
  app.post('/api/agent/relative-concern', async (req, res) => {
    try {
      const { dialect = 'egyptian', chips = [], text = '' } = req.body ?? {};
      const addressForm = parseAddressForm(req.body?.addressForm);
      if (!ai.available) {
        return res.status(503).json({ error: ai.unavailableReason });
      }

      const systemInstruction = `You are Etamman (اطمّن) receiving a concern report from a trusted family member.
${dialectInstruction(dialect)}
Addressing the family member (guidanceToRelative): ${addressInstruction(addressForm, dialect)}
Refer to the person they support without assuming that person's gender where possible.
PRIVACY RULE: Never reveal or guess the subject's private check-ins or risk score to the relative.
Return JSON:
- riskLevel: 0..3 based on the relative's description (3 if mentioning suicide/self-harm/death or acute danger, 2 if severe mania/no sleep for days/stopped meds with agitation, 1 if moderate worry).
- reason: short clinical reason for the doctor (English).
- guidanceToRelative: calm reassurance that the doctor has been alerted (or urgent instruction to check on them / call emergency if level == 3).`;

      const prompt = `Selected concern tags: ${JSON.stringify(chips)}
Relative description (de-identified): ${String(text).slice(0, 1500)}`;

      const parsed = await ai.generateJson<{
        riskLevel?: number;
        reason?: string;
        guidanceToRelative?: string;
      }>({
        system: systemInstruction,
        prompt,
        effort: 'low',
        timeoutMs: 20000,
        schema: {
          type: 'object',
          properties: {
            riskLevel: { type: 'integer' },
            reason: { type: 'string' },
            guidanceToRelative: { type: 'string' },
          },
          required: ['riskLevel', 'reason', 'guidanceToRelative'],
        },
      });
      return res.json({
        riskLevel: Math.min(3, Math.max(0, Number(parsed.riskLevel) || 0)),
        reason: String(parsed.reason || 'Relative concern submitted'),
        guidanceToRelative: String(parsed.guidanceToRelative || ''),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Agent error';
      console.error('[relative-concern] AI error:', message);
      return res.status(500).json({ error: message });
    }
  });

  // 4. Pre-Visit Clinical Summary with Discrepancy Detection & Citations (SRS SUM-01, SUM-02)
  app.post('/api/agent/pre-visit-summary', async (req, res) => {
    try {
      const {
        locale = 'ar',
        checkins = [],
        relativeReports = [],
        alerts = [],
        protocolIds = [],
        medications = [],
        medicationLogs = [],
        questionnaires = [],
      } = req.body ?? {};

      if (!ai.available) {
        return res.status(503).json({ error: ai.unavailableReason });
      }

      const langNote =
        locale === 'ar'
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

      const prompt = `Active protocol modules: ${JSON.stringify(protocolIds)}
Doctor's medication plan & taper schedules (as recorded by the doctor): ${JSON.stringify(medications.slice(0, 15))}
Daily medication adherence logs (missed meds & reasons): ${JSON.stringify(medicationLogs.slice(0, 14))}
Recent check-ins (de-identified): ${JSON.stringify(checkins.slice(0, 14))}
Alerts: ${JSON.stringify(alerts.slice(0, 10))}
Relative observer reports: ${JSON.stringify(relativeReports.slice(0, 5))}
Periodic questionnaires (full PHQ-9 / GAD-7, standard bands): ${JSON.stringify(Array.isArray(questionnaires) ? questionnaires.slice(0, 6) : [])}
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
        modelVersion: ai.modelId,
        promptVersion: 'v1.0-previsit',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Summary generation error';
      console.error('[pre-visit-summary] AI error:', message);
      return res.status(500).json({ error: message });
    }
  });

  const distCandidates = [
    path.resolve(__dirname, 'dist'),
    path.resolve(__dirname, '..', 'dist'),
    path.resolve(process.cwd(), 'dist'),
  ];
  const distPath =
    distCandidates.find((dir) => fs.existsSync(path.join(dir, 'index.html'))) ??
    path.resolve(process.cwd(), 'dist');
  const distIndexPath = path.join(distPath, 'index.html');
  const isDevMode =
    process.env.NODE_ENV === 'development' ||
    (process.env.NODE_ENV !== 'production' && !fs.existsSync(distIndexPath));

  if (isDevMode) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: false,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // Digital Asset Links for the Android app (com.etamman.app). express.static
    // skips dot-folders by default, so serve /.well-known explicitly.
    app.use('/.well-known', express.static(path.join(distPath, '.well-known')));
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      if (!fs.existsSync(distIndexPath)) {
        return res.status(503).send('Application bundle is not built.');
      }
      return res.sendFile(distIndexPath);
    });
  }

  httpServer.on('error', (err) => {
    console.error('[server] HTTP server error:', err);
    process.exit(1);
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Etamman server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[server] Failed to start server:', err);
  process.exit(1);
});
