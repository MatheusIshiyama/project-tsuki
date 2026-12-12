export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface CompleteOptions {
  model: string;
  temperature?: number;
  maxTokens?: number;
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
