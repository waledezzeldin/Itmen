import { GoogleGenAI } from '@google/genai';
import {
  LLM_TIMEOUT,
  type AIEffort,
  type AIJsonRequest,
  type AIProvider,
  type AIRequest,
  type JsonSchema,
} from './types.ts';
import { safeParseJson } from './util.ts';

const FALLBACK_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const SECONDARY_FAST_MODEL = 'gemini-helium';

function thinkingLevelFor(modelId: string, effort: AIEffort): 'minimal' | 'low' | 'medium' {
  if (modelId === 'gemini-3.5-flash-lite') {
    return 'low';
  }
  return effort === 'medium' ? 'medium' : 'low';
}

function isFatal(msg: string): boolean {
  return (
    msg.includes('API_KEY_INVALID') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('NOT_FOUND') ||
    msg.includes('INVALID_ARGUMENT') ||
    msg.includes('400')
  );
}

function isFallbackWorthy(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const status = (err as { status?: number } | null)?.status;
  return (
    status === 429 ||
    status === 503 ||
    status === 504 ||
    msg.includes(LLM_TIMEOUT) ||
    msg.includes('DEADLINE_EXCEEDED') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('Rate limit') ||
    msg.includes('RateLimit') ||
    msg.includes('timed out') ||
    msg.includes('Timeout') ||
    msg.includes('429') ||
    msg.includes('503') ||
    msg.includes('504')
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

  // Audio transcription requires v1beta (@google/genai >= 3.0 defaults to v1).
  const audioClient = opts.apiKey
    ? new GoogleGenAI({
        apiKey: opts.apiKey,
        apiVersion: 'v1beta',
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      })
    : null;

  async function callModel(
    modelId: string,
    req: AIRequest,
    timeoutMs: number,
    schema?: JsonSchema
  ): Promise<string | undefined> {
    if (!client || unavailableReason) throw new Error(unavailableReason ?? 'AI unavailable');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error(LLM_TIMEOUT)), timeoutMs);
    try {
      const interaction = await client.interactions.create(
        {
          model: modelId,
          input: req.prompt,
          system_instruction: req.system,
          generation_config: { thinking_level: thinkingLevelFor(modelId, req.effort) },
          ...(schema
            ? {
                response_format: {
                  type: 'text' as const,
                  mime_type: 'application/json' as const,
                  schema: schema as unknown as Record<string, unknown>,
                },
              }
            : {}),
          store: false,
        },
        { timeout: timeoutMs, maxRetries: 0, signal: controller.signal }
      );
      return interaction.output_text;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (controller.signal.aborted || msg.includes(LLM_TIMEOUT)) {
        throw new Error(LLM_TIMEOUT);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  const PRIMARY_COOLDOWN_MS = 5 * 60 * 1000;
  let primaryCooldownUntil = 0;

  async function callFallbackWithRetry(
    req: AIRequest,
    startedAt: number,
    schema?: JsonSchema
  ): Promise<string | undefined> {
    const backoffMs = [0, 450, 900, 1500];
    let lastErr: unknown;

    for (let attempt = 0; attempt < backoffMs.length; attempt++) {
      const waitMs = backoffMs[attempt];
      const elapsed = Date.now() - startedAt;
      const budgetLeft = req.timeoutMs - elapsed;
      if (attempt > 0 && budgetLeft < waitMs + 3000) break;
      if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));

      const attemptTimeout = Math.max(4000, Math.min(8000, req.timeoutMs - (Date.now() - startedAt)));
      try {
        return await callModel(FALLBACK_GEMINI_MODEL, req, attemptTimeout, schema);
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message : String(err);
        const status = (err as { status?: number } | null)?.status;
        const retryable =
          !isFatal(msg) &&
          (isFallbackWorthy(err) || status === 500 || msg.includes('500') || msg.includes('high demand'));
        if (!retryable) throw err;
      }
    }

    const leftForSecondary = req.timeoutMs - (Date.now() - startedAt);
    if (leftForSecondary >= 6000 && opts.modelId !== SECONDARY_FAST_MODEL) {
      try {
        return await callModel(SECONDARY_FAST_MODEL, req, leftForSecondary, schema);
      } catch (secondaryErr) {
        lastErr = secondaryErr;
      }
    }

    throw lastErr;
  }

  async function generate(req: AIRequest, schema?: JsonSchema): Promise<string | undefined> {
    if (!client || unavailableReason) throw new Error(unavailableReason ?? 'AI unavailable');

    const hasFallback = opts.modelId !== FALLBACK_GEMINI_MODEL;
    const startedAt = Date.now();

    if (req.preferFast && hasFallback) {
      return await callFallbackWithRetry(req, startedAt, schema);
    }

    if (hasFallback && startedAt < primaryCooldownUntil) {
      return await callFallbackWithRetry(req, startedAt, schema);
    }

    const primaryTimeoutMs = hasFallback
      ? Math.min(Math.max(4000, Math.floor(req.timeoutMs * 0.45)), 8000)
      : req.timeoutMs;

    try {
      const output = await callModel(opts.modelId, req, primaryTimeoutMs, schema);
      primaryCooldownUntil = 0;
      return output;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (isFatal(msg) || !hasFallback || !isFallbackWorthy(err)) {
        throw err;
      }
      primaryCooldownUntil = Date.now() + PRIMARY_COOLDOWN_MS;
      console.log(
        `[ai] ${opts.modelId} temporarily unavailable; routing requests to ${FALLBACK_GEMINI_MODEL} for 5m`
      );
      return await callFallbackWithRetry(req, startedAt, schema);
    }
  }

  async function transcribeAudio(params: {
    base64Data: string;
    mimeType: string;
    languageHint?: string;
    timeoutMs: number;
  }): Promise<{ text: string; modelVersion: string }> {
    if (!audioClient || unavailableReason) throw new Error(unavailableReason ?? 'AI unavailable');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error(LLM_TIMEOUT)), params.timeoutMs);
    const hint = params.languageHint?.startsWith('ar')
      ? 'Transcribe this spoken clinical note verbatim in Arabic (keep any English medication names or clinical terms as spoken). Return only the transcript text.'
      : params.languageHint?.startsWith('en')
        ? 'Transcribe this spoken clinical note verbatim in English (keep any Arabic words if spoken). Return only the transcript text.'
        : 'Transcribe this spoken clinical note verbatim in the spoken language (Arabic, English, or mixed). Return only the transcript text.';
    try {
      const interaction = await audioClient.interactions.create(
        {
          model: 'gemini-3.5-transcribe',
          input: [
            {
              type: 'audio',
              data: params.base64Data,
              mime_type: params.mimeType,
            },
            {
              type: 'text',
              text: hint,
            },
          ],
          store: false,
        },
        { timeout: params.timeoutMs, maxRetries: 0, signal: controller.signal }
      );
      return {
        text: (interaction.output_text ?? '').trim(),
        modelVersion: 'gemini-3.5-transcribe',
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (controller.signal.aborted || msg.includes(LLM_TIMEOUT)) {
        throw new Error(LLM_TIMEOUT);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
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
    transcribeAudio,
  };
}
