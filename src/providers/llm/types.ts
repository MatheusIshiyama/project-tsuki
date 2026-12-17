export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

// ? A request, not a guarantee: support is per model and endpoint, so the
// ? caller keeps its own parser and fallback either way.
export interface ResponseFormat {
  name: string;
  schema: Record<string, unknown>;
}

export interface CompleteOptions {
  model: string;
  temperature?: number;

  // ? Optional so utility calls send no extras. Support is per endpoint; the
  // ? provider downgrades when one rejects them.
  topP?: number;
  frequencyPenalty?: number;
  presencePenalty?: number;

  maxTokens?: number;

  // ? Thinking models default to high effort, wrong for latency-sensitive calls.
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
