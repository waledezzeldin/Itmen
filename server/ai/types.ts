// Provider-neutral AI interface. Every LLM call in the app goes through this,
// so the vendor can be swapped (open issue 1: Gemini's terms do not allow
// health use with real users) without touching route handlers or prompts.

/** Minimal JSON-schema subset that every supported provider can express. */
export interface JsonSchema {
  type: 'object' | 'string' | 'integer' | 'number' | 'boolean' | 'array';
  description?: string;
  properties?: Record<string, JsonSchema>;
  items?: JsonSchema;
  required?: string[];
}

/** How much reasoning the call needs. Providers map this to their own knob. */
export type AIEffort = 'low' | 'medium';

export interface AIRequest {
  /** System / developer instruction. */
  system: string;
  /** User-turn content. Must already be de-identified. */
  prompt: string;
  effort: AIEffort;
  timeoutMs: number;
  /** Route directly to the low-latency model (e.g., grammar/punctuation polishing). */
  preferFast?: boolean;
}

export interface AIJsonRequest extends AIRequest {
  schema: JsonSchema;
}

export interface AIProvider {
  /** Short vendor name, e.g. "gemini". */
  readonly name: string;
  /** Exact model ID sent to the vendor; stored as modelVersion on outputs. */
  readonly modelId: string;
  /** False when the provider can't be used (missing key, terms guard, ...). */
  readonly available: boolean;
  /** Human-readable reason when `available` is false. Safe to return to clients. */
  readonly unavailableReason?: string;
  generateText(req: AIRequest): Promise<string>;
  /** Returns the parsed JSON object. Throws on invalid JSON. */
  generateJson<T>(req: AIJsonRequest): Promise<T>;
  /** Optional server-side speech-to-text fallback for browsers without live SpeechRecognition. */
  transcribeAudio?(params: {
    base64Data: string;
    mimeType: string;
    languageHint?: string;
    timeoutMs: number;
  }): Promise<{ text: string; modelVersion: string }>;
}

export const LLM_TIMEOUT = 'LLM_TIMEOUT';
