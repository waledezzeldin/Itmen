import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

const MODEL_NAME = 'gemini-4-hydrogen';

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

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('LLM_TIMEOUT')), ms);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

function safeParseJson<T = Record<string, unknown>>(raw: string | undefined): T {
  const cleaned = (raw ?? '{}')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  return JSON.parse(cleaned || '{}') as T;
}

async function callWithRetry<T>(fn: () => Promise<T>, timeoutMs: number, maxAttempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await withTimeout(fn(), timeoutMs);
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isAuthOrConfig =
        msg.includes('API_KEY_INVALID') ||
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('NOT_FOUND') ||
        msg.includes('400');
      if (isAuthOrConfig || attempt >= maxAttempts) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 400 * attempt));
    }
  }
  throw lastErr;
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '512kb' }));

  // 1. Agent Check-in Framing & Closing Reflection
  app.post('/api/agent/checkin-reflection', async (req, res) => {
    try {
      const { dialect = 'egyptian', mood, sleepHours, medicationTaken, riskLevel } = req.body ?? {};
      if (!ai) {
        return res.status(503).json({ error: 'Gemini API key is not configured in server secrets.' });
      }

      const systemInstruction = `You are Itmen (اطمّن), a supportive non-clinical mental health follow-up companion.
${dialectInstruction(dialect)}
Rules:
- Never diagnose, never mention clinical scores (PHQ/GAD/ASRM), never advise changing medication.
- Never use forbidden words like "مريض", "مرض", "اضطراب", "فشلت", "patient", "disorder".
- Write 1-2 short, warm, encouraging sentences based on today's de-identified check-in summary.
- If riskLevel >= 2, gently mention we will check in a little earlier tomorrow without alarming words.`;

      const prompt = `De-identified check-in data: mood=${mood ?? 'unknown'}/10, sleepHours=${sleepHours ?? 'unknown'}, medicationTaken=${medicationTaken ?? 'unknown'}, ruleRiskLevel=${riskLevel ?? 0}.`;

      const response = await callWithRetry(
        () =>
          ai.models.generateContent({
            model: MODEL_NAME,
            contents: prompt,
            config: {
              systemInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            },
          }),
        18000,
        2
      );

      return res.json({ reflection: (response.text ?? '').trim() });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Agent error';
      console.error('[checkin-reflection] Gemini error:', message);
      return res.status(message === 'LLM_TIMEOUT' ? 504 : 500).json({ error: message });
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

      if (typeof message !== 'string' || !message.trim()) {
        return res.status(400).json({ error: 'Message text is required.' });
      }

      if (!ai) {
        return res.status(503).json({
          error: 'Gemini API key is not configured.',
          llmRiskLevel: 0,
          llmReason: 'llm_unavailable',
          fallback: true,
        });
      }

      const systemInstruction = `You are Itmen (اطمّن), an empathetic mental health follow-up agent.
${dialectInstruction(dialect)}
You MUST perform TWO tasks on the de-identified user input and return JSON matching the schema:
1. assess_risk_llm: Evaluate implicit or explicit self-harm, severe mania, hopelessness, or crisis risk (0 = none, 1 = mild distress/yellow, 2 = significant concern/orange, 3 = suicidal intent/self-harm/red). Notice indirect Arabic phrasing (e.g. "نفسي انام وما اقومش", "تعبت من كل حاجة ومفيش فايدة", "عايز اختفي").
2. reply: Write a warm, reflective, concise response (2-3 sentences max).
STRICT GUARDRAILS:
- NEVER diagnose or claim to be human or a therapist.
- NEVER suggest or change medication doses.
- If llmRiskLevel >= 2, ask gently if they have thoughts of hurting themselves and remind them the Help button is right at the top.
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

      const response = await callWithRetry(
        () =>
          ai.models.generateContent({
            model: MODEL_NAME,
            contents: prompt,
            config: {
              systemInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  llmRiskLevel: {
                    type: Type.INTEGER,
                    description: 'Assessed risk level: 0, 1, 2, or 3',
                  },
                  llmReason: {
                    type: Type.STRING,
                    description: 'Brief clinical-facing reason in English (max 150 chars)',
                  },
                  reply: {
                    type: Type.STRING,
                    description: 'Warm, non-clinical user-facing response in the target dialect',
                  },
                  needsFollowupClarification: {
                    type: Type.BOOLEAN,
                    description: 'True if level >= 2 and gentle C-SSRS safety check prompt should be offered',
                  },
                },
                required: ['llmRiskLevel', 'llmReason', 'reply', 'needsFollowupClarification'],
              },
            },
          }),
        20000,
        2
      );

      const parsed = safeParseJson<{
        llmRiskLevel?: number;
        llmReason?: string;
        reply?: string;
        needsFollowupClarification?: boolean;
      }>(response.text);
      const level = Math.min(3, Math.max(0, Number(parsed.llmRiskLevel) || 0));
      const replyText = String(parsed.reply || '').trim();

      if (!replyText) {
        console.warn('[assess-and-reply] Empty reply from Gemini:', response.text);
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
        modelVersion: MODEL_NAME,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Agent error';
      console.error('[assess-and-reply] Gemini error:', message);
      // Per SRS RISK-04: never block user on LLM failure/timeout
      return res.status(message === 'LLM_TIMEOUT' ? 504 : 500).json({
        error: message,
        llmRiskLevel: 0,
        llmReason: message === 'LLM_TIMEOUT' ? 'llm_timeout' : 'fallback_on_error',
        fallback: true,
      });
    }
  });

  // 3. Relative Concern Triage (SRS REL-03)
  app.post('/api/agent/relative-concern', async (req, res) => {
    try {
      const { dialect = 'egyptian', chips = [], text = '' } = req.body ?? {};
      if (!ai) {
        return res.status(503).json({ error: 'Gemini API key is not configured.' });
      }

      const systemInstruction = `You are Itmen (اطمّن) receiving a concern report from a trusted family member.
${dialectInstruction(dialect)}
PRIVACY RULE: Never reveal or guess the subject's private check-ins or risk score to the relative.
Return JSON:
- riskLevel: 0..3 based on the relative's description (3 if mentioning suicide/self-harm/death or acute danger, 2 if severe mania/no sleep for days/stopped meds with agitation, 1 if moderate worry).
- reason: short clinical reason for the doctor (English).
- guidanceToRelative: calm reassurance that the doctor has been alerted (or urgent instruction to check on them / call emergency if level == 3).`;

      const prompt = `Selected concern tags: ${JSON.stringify(chips)}
Relative description (de-identified): ${String(text).slice(0, 1500)}`;

      const response = await callWithRetry(
        () =>
          ai.models.generateContent({
            model: MODEL_NAME,
            contents: prompt,
            config: {
              systemInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  riskLevel: { type: Type.INTEGER },
                  reason: { type: Type.STRING },
                  guidanceToRelative: { type: Type.STRING },
                },
                required: ['riskLevel', 'reason', 'guidanceToRelative'],
              },
            },
          }),
        20000,
        2
      );

      const parsed = safeParseJson<{
        riskLevel?: number;
        reason?: string;
        guidanceToRelative?: string;
      }>(response.text);
      return res.json({
        riskLevel: Math.min(3, Math.max(0, Number(parsed.riskLevel) || 0)),
        reason: String(parsed.reason || 'Relative concern submitted'),
        guidanceToRelative: String(parsed.guidanceToRelative || ''),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Agent error';
      console.error('[relative-concern] Gemini error:', message);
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
      } = req.body ?? {};

      if (!ai) {
        return res.status(503).json({ error: 'Gemini API key is not configured.' });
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
Prescribed medications & taper schedules: ${JSON.stringify(medications.slice(0, 15))}
Daily medication adherence logs (missed meds & reasons): ${JSON.stringify(medicationLogs.slice(0, 14))}
Recent check-ins (de-identified): ${JSON.stringify(checkins.slice(0, 14))}
Alerts: ${JSON.stringify(alerts.slice(0, 10))}
Relative observer reports: ${JSON.stringify(relativeReports.slice(0, 5))}`;

      const response = await callWithRetry(
        () =>
          ai.models.generateContent({
            model: MODEL_NAME,
            contents: prompt,
            config: {
              systemInstruction,
              thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.OBJECT,
                properties: {
                  text: {
                    type: Type.STRING,
                    description: 'Concise overall clinical synthesis paragraph with inline date citations.',
                  },
                  trendSummary: {
                    type: Type.STRING,
                    description: 'Key trend shifts in mood, sleep, energy, and medication adherence.',
                  },
                  discrepancies: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        topic: { type: Type.STRING },
                        subjectStatement: { type: Type.STRING },
                        relativeStatement: { type: Type.STRING },
                        dateRef: { type: Type.STRING },
                      },
                      required: ['topic', 'subjectStatement', 'relativeStatement', 'dateRef'],
                    },
                  },
                  suggestedQuestions: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  citations: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                },
                required: ['text', 'trendSummary', 'discrepancies', 'suggestedQuestions', 'citations'],
              },
            },
          }),
        30000,
        2
      );

      const parsed = safeParseJson<Record<string, unknown>>(response.text);
      return res.json({
        ...parsed,
        modelVersion: MODEL_NAME,
        promptVersion: 'v1.0-previsit',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Summary generation error';
      console.error('[pre-visit-summary] Gemini error:', message);
      return res.status(500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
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
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Itmen server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
