export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

// ? A strict JSON schema the caller wants the reply to follow.
// ? It is a request, not a guarantee: support is per model and
// ? per endpoint, and a provider may reject or ignore it, so the
// ? caller keeps its own parser and fallback either way.
export interface ResponseFormat {
  name: string;
  schema: Record<string, unknown>;
}

export interface CompleteOptions {
  model: string;
  temperature?: number;

  // ? Sampling extras beyond temperature. The persona call sets
  // ? all three, because the penalties are what keep her phrasing
  // ? from settling into the same safe wording every turn. They
  // ? stay optional so the utility calls (judge, extraction,
  // ? reflection, speech preparation) send exactly what they sent
  // ? before. Support is per model and per endpoint, same as the
  // ? response format below, so the provider owns the downgrade
  // ? when an endpoint rejects them.
  topP?: number;
  frequencyPenalty?: number;
  presencePenalty?: number;

  maxTokens?: number;

  // ? Thinking models default to high effort, which is wrong for
  // ? latency-sensitive calls like the voice endpoint judge.
  reasoningEffort?: 'none' | 'low' | 'medium' | 'high';

  responseFormat?: ResponseFormat;
}

export interface CompletionResult {
  text: string;
  latencyMs: number;
}

export type LLMErrorKind = 'rate_limited' | 'auth' | 'network' | 'unknown';

export class LLMError extends Error {
  readonly kind: LLMErrorKind;

  constructor(kind: LLMErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

export interface LLMProvider {
  readonly name: string;

  complete(messages: ChatMessage[], options: CompleteOptions): Promise<CompletionResult>;
}
