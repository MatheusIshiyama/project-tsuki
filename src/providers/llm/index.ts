import { logger } from '@/core/logger';
import { LLMError } from '@/providers/llm/types';

import type { ChatMessage, CompleteOptions, CompletionResult, LLMProvider } from '@/providers/llm/types';

export class LLMRouter {
  private readonly providers: LLMProvider[];

  constructor(providers: LLMProvider[]) {
    this.providers = providers;
  }

  async complete(messages: ChatMessage[], options: CompleteOptions): Promise<CompletionResult> {
    let lastError: unknown;

    for (const provider of this.providers) {
      try {
        const result = await provider.complete(messages, options);

        logger.debug(`${provider.name} answered in ${result.latencyMs}ms`, { tag: 'llm' });

        return result;
      } catch (error) {
        lastError = error;

        if (error instanceof LLMError && error.kind === 'auth') throw error;

        logger.warn(`${provider.name} failed, trying next provider`, {
          tag: 'llm',
          data: error,
        });
      }
    }

    throw lastError;
  }
}
