import type { AIProvider, JsonSchema } from '../ai/index.ts';
import type { AddressForm, RiskLevel } from '../../src/shared/types.ts';
import { CONCERN_CHIPS } from '../../src/shared/questionBank.ts';
import { serverRedactor } from '../ai/privacy.ts';

export function addressInstruction(form: AddressForm, dialect: string): string {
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

export function dialectInstruction(dialect: string): string {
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

export function modelRisk(value: unknown): RiskLevel {
  return value === 1 || value === 2 || value === 3 ? value : 0;
}

export async function assessMessage(
  ai: AIProvider,
  input: { dialect: string; addressForm: AddressForm; message: string; history: { role: string; text: string }[];
    ruleRiskLevel: RiskLevel; mode: 'chat' | 'checkin_open'; knownNames: readonly unknown[] },
) {
  const { dialect, addressForm, message, history, ruleRiskLevel, mode } = input;
  const redact = serverRedactor(input.knownNames);
  const systemInstruction = `You are Etamman (اطمّن), an empathetic mental health follow-up agent.
Etamman supports users between visits through daily check-ins, a Help button, and a care circle the user chooses, which may include their doctor and trusted contacts. The app handles safety checks and sends eligible alerts based on the user's permissions.
${dialectInstruction(dialect)}
${addressInstruction(addressForm, dialect)}
You MUST perform TWO tasks on the de-identified user input and return JSON matching the schema:
1. assess_risk_llm: Evaluate implicit or explicit self-harm, severe mania, hopelessness, or crisis risk using graded psychiatric severity levels (avoid false emergencies):
   - 0 = none / calm
   - 1 = mild distress, brief passive wish, OR mild/fleeting thoughts with NO urge, NO plan, and FULL control (never alarm relatives)
   - 2 = significant concern: repeated passive wishes, moderate thoughts with no plan/action, strong thoughts that feel hard to control, severe hopelessness, stopping meds, or prolonged insomnia (doctor notice only, never alarm relatives)
   - 3 = IMMINENT CRITICAL DANGER ONLY: explicit intent, plan, preparation, inability to control self-harm urges, or active crisis right now (Notice indirect Arabic phrasing like "نفسي انام وما اقومش" = level 1-2 unless paired with active intent/plan; "مش قادر امنع نفسي" / "هأذي نفسي دلوقتي" = level 3).
2. reply: Write a warm, reflective, concise response (2-3 sentences max). Acknowledge what the user shared without minimizing it or judging them. If a follow-up would help, ask at most one clear, relevant question. Let the app present its own safety-check questions.
STRICT GUARDRAILS:
- NEVER diagnose or claim to be human or a therapist.
- NEVER suggest or change medication doses.
- NEVER imply that a doctor or another person is monitoring the chat in real time. Do not promise that anyone will respond.
- Do not say that you contacted anyone, or that an alert was sent, delivered, read, or acknowledged. The app displays verified delivery status.
- If llmRiskLevel >= 2, set needsFollowupClarification = true so the app shows the graduated safety check, and remind them the Help button is right at the top.
- If mode === 'checkin_open', only assess risk and provide a brief 1-sentence acknowledgement.`;

  const recentContext = Array.isArray(history)
    ? history
        .slice(-6)
        .filter((turn) => turn.role === 'user' || turn.role === 'agent')
        .map((turn) => `${turn.role}: ${redact(turn.text, 300)}`)
        .join('\n')
    : '';

  const prompt = `Mode: ${mode}
Deterministic rule level already flagged: ${ruleRiskLevel}
Recent de-identified turns:
${recentContext || 'None'}

Current user message (de-identified):
${redact(message)}`;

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
  return {
    level: modelRisk(parsed.llmRiskLevel),
    reason: typeof parsed.llmReason === 'string' ? parsed.llmReason.slice(0, 150) : '',
    reply: typeof parsed.reply === 'string' ? parsed.reply.trim().slice(0, 2000) : '',
    clarify: parsed.needsFollowupClarification === true,
  };
}

export async function assessConcern(
  ai: AIProvider,
  input: { dialect: string; addressForm: AddressForm; chips: string[]; text: string; knownNames: readonly unknown[] },
) {
  const { dialect, addressForm, chips, text } = input;
  const redact = serverRedactor(input.knownNames);
  const tags = chips.filter((chip) => CONCERN_CHIPS.some(({ id }) => id === chip));
  const systemInstruction = `You are Etamman (اطمّن) receiving a concern report from a trusted family member.
${dialectInstruction(dialect)}
Addressing the family member (guidanceToRelative): ${addressInstruction(addressForm, dialect)}
Refer to the person they support without assuming that person's gender where possible.
PRIVACY RULE: Never reveal or guess the subject's private check-ins or risk score to the relative.
Return JSON:
- riskLevel: 0..3 based on the relative's description (3 if mentioning suicide/self-harm/death or acute danger, 2 if severe mania/no sleep for days/stopped meds with agitation, 1 if moderate worry).
- reason: short clinical reason for the doctor (English).
- guidanceToRelative: calm reassurance that the doctor has been alerted (or urgent instruction to check on them / call emergency if level == 3).`;

  const prompt = `Selected concern tags: ${JSON.stringify(tags)}
Relative description (de-identified): ${redact(text, 1500)}`;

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
  return {
    level: modelRisk(parsed.riskLevel),
    reason: typeof parsed.reason === 'string' ? parsed.reason.slice(0, 150) : '',
  };
}
