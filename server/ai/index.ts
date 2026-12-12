import type { AIProvider } from './types.ts';
import { createGeminiProvider } from './gemini.ts';

export type { AIProvider, JsonSchema } from './types.ts';
export { LLM_TIMEOUT } from './types.ts';

// Current value kept as the default so behaviour doesn't change.
// Open issue 11: confirm this is the exact, non-preview model name.
const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';

/**
 * Picks the AI provider from env. To add a vendor: implement AIProvider in
 * server/ai/<vendor>.ts and add a case here. Route handlers don't change.
 *
 *   AI_PROVIDER   gemini (default)
 *   AI_MODEL      exact model ID (default: DEFAULT_GEMINI_MODEL)
 *   AI_PAID_TIER  "true" once the key is on a paid/billed tier
 */
export function createAIProvider(env: NodeJS.ProcessEnv = process.env): AIProvider {
  const providerName = (env.AI_PROVIDER || 'gemini').toLowerCase();
  const isProduction = env.NODE_ENV === 'production';
  const paidTierConfirmed = env.AI_PAID_TIER === 'true';

  let provider: AIProvider;
  switch (providerName) {
    case 'gemini':
      provider = createGeminiProvider({
        apiKey: env.GEMINI_API_KEY,
        modelId: env.AI_MODEL || DEFAULT_GEMINI_MODEL,
        paidTierConfirmed,
        enforcePaidTier: isProduction,
      });
      break;
    default:
      throw new Error(`Unknown AI_PROVIDER "${providerName}". Supported: gemini.`);
  }

  console.log(`[ai] provider=${provider.name} model=${provider.modelId} available=${provider.available}`);
  if (!provider.available) console.warn(`[ai] ${provider.unavailableReason}`);
  if (provider.available && !paidTierConfirmed) {
    console.warn(
      '[ai] WARNING: AI_PAID_TIER is not "true". Use a paid-tier key only; unpaid-tier content may be used by the vendor. Calls are blocked in production until it is set.'
    );
  }
  return provider;
}
