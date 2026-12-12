import { GoogleGenAI, Type, ThinkingLevel, type Schema } from '@google/genai';
import type { AIEffort, AIJsonRequest, AIProvider, AIRequest, JsonSchema } from './types.ts';
import { callWithRetry, safeParseJson } from './util.ts';

const TYPE_MAP: Record<JsonSchema['type'], Type> = {
  object: Type.OBJECT,
  string: Type.STRING,
  integer: Type.INTEGER,
  number: Type.NUMBER,
  boolean: Type.BOOLEAN,
  array: Type.ARRAY,
};

function toGeminiSchema(s: JsonSchema): Schema {
  return {
    type: TYPE_MAP[s.type],
    ...(s.description ? { description: s.description } : {}),
    ...(s.properties
      ? {
          properties: Object.fromEntries(
            Object.entries(s.properties).map(([k, v]) => [k, toGeminiSchema(v)])
          ),
        }
      : {}),
    ...(s.items ? { items: toGeminiSchema(s.items) } : {}),
    ...(s.required ? { required: s.required } : {}),
  };
}

function thinkingLevel(effort: AIEffort): ThinkingLevel {
  return effort === 'medium' ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW;
}

function isFatal(msg: string): boolean {
  return (
    msg.includes('API_KEY_INVALID') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('NOT_FOUND') ||
    msg.includes('400')
  );
}

export interface GeminiOptions {
  apiKey: string | undefined;
  modelId: string;
  /**
   * Operator confirms the key is on a paid (billed) Gemini API tier.
   * Unpaid-tier prompts and responses may be used by Google to improve its
   * products, which is unacceptable even for synthetic demo health data.
   */
  paidTierConfirmed: boolean;
  /** Block calls when the paid tier isn't confirmed (true in production). */
  enforcePaidTier: boolean;
}

export function createGeminiProvider(opts: GeminiOptions): AIProvider {
  let unavailableReason: string | undefined;
  if (!opts.apiKey) {
    unavailableReason = 'AI provider key is not configured on the server.';
  } else if (opts.enforcePaidTier && !opts.paidTierConfirmed) {
    unavailableReason =
      'AI is disabled: set AI_PAID_TIER=true once the Gemini key is on a paid (billed) tier.';
  }

  const client = opts.apiKey
    ? new GoogleGenAI({
        apiKey: opts.apiKey,
        // Kept from the AI Studio template.
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      })
    : null;

  async function generate(req: AIRequest, schema?: JsonSchema): Promise<string | undefined> {
    if (!client || unavailableReason) throw new Error(unavailableReason ?? 'AI unavailable');
    const response = await callWithRetry(
      () =>
        client.models.generateContent({
          model: opts.modelId,
          contents: req.prompt,
          config: {
            systemInstruction: req.system,
            thinkingConfig: { thinkingLevel: thinkingLevel(req.effort) },
            ...(schema
              ? { responseMimeType: 'application/json', responseSchema: toGeminiSchema(schema) }
              : {}),
          },
        }),
      req.timeoutMs,
      isFatal
    );
    return response.text;
  }

  return {
    name: 'gemini',
    modelId: opts.modelId,
    available: !unavailableReason,
    unavailableReason,
    async generateText(req) {
      return ((await generate(req)) ?? '').trim();
    },
    async generateJson<T>(req: AIJsonRequest) {
      return safeParseJson<T>(await generate(req, req.schema));
    },
  };
}
