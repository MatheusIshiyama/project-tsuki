import { APP_NAME, APP_GITHUB_URL } from '@/config/app';
import { LLMError } from '@/providers/llm/types';

import type { OpenRouterOptions, OpenRouterResponse } from '@/providers/llm/openrouter/types';
import type { ChatMessage, CompleteOptions, CompletionResult, LLMProvider } from '@/providers/llm/types';

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';

export class OpenRouterProvider implements LLMProvider {
  readonly name = 'openrouter';

  private readonly apiKey: string;

  constructor(options: OpenRouterOptions) {
    this.apiKey = options.apiKey;
  }

  async complete(messages: ChatMessage[], options: CompleteOptions): Promise<CompletionResult> {
    const startedAt = Date.now();

    let response: Response;

    try {
      response = await fetch(OPENROUTER_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': APP_GITHUB_URL,
          'X-OpenRouter-Title': APP_NAME,
        },
        body: JSON.stringify({
          model: options.model,
          messages,
          temperature: options.temperature,
          max_tokens: options.maxTokens,
          ...(options.reasoningEffort ? { reasoning: { effort: options.reasoningEffort } } : {}),
        }),
      });
    } catch (error) {
      throw new LLMError('network', `OpenRouter request failed: ${String(error)}`);
    }

    if (response.status === 429) throw new LLMError('rate_limited', 'OpenRouter rate limit reached');

    if (response.status === 401 || response.status === 403) throw new LLMError('auth', 'OpenRouter rejected the API key');

    if (!response.ok) throw new LLMError('unknown', `OpenRouter returned ${response.status}`);

    // TODO: validate the response with Zod instead of casting
    const data = (await response.json()) as OpenRouterResponse;

    const text = data.choices?.[0]?.message?.content ?? '';

    return {
      text,
      latencyMs: Date.now() - startedAt,
    };
  }
}
