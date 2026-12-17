import { APP_NAME, APP_GITHUB_URL } from '@/config/app';
import { logger } from '@/core/logger';
import { LLMError } from '@/providers/llm/types';

import type { OpenRouterFetch, OpenRouterOptions, OpenRouterResponse } from '@/providers/llm/openrouter/types';
import type { ChatMessage, CompleteOptions, CompletionResult, LLMProvider, ResponseFormat } from '@/providers/llm/types';

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';

export class OpenRouterProvider implements LLMProvider {
  readonly name = 'openrouter';

  private readonly apiKey: string;
  private readonly fetchFn: OpenRouterFetch;

  // ? Remember rejections so an unsupported model pays the failed request once.
  private readonly formatUnsupportedModels = new Set<string>();

  // ? Separate set: format and sampling failures are independent.
  private readonly samplingUnsupportedModels = new Set<string>();

  constructor(options: OpenRouterOptions) {
    this.apiKey = options.apiKey;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  async complete(messages: ChatMessage[], options: CompleteOptions): Promise<CompletionResult> {
    const startedAt = Date.now();

    const format =
      options.responseFormat && !this.formatUnsupportedModels.has(options.model) ? options.responseFormat : undefined;

    const samplingRequested =
      options.topP !== undefined || options.frequencyPenalty !== undefined || options.presencePenalty !== undefined;

    const sampling = samplingRequested && !this.samplingUnsupportedModels.has(options.model);

    let response = await this.request(messages, options, format, sampling);

    // ? require_parameters makes unsupported parameters fail loudly instead of
    // ? being ignored. A 400/404 does not say which part failed, so drop one at a time.
    if (format && (response.status === 400 || response.status === 404)) {
      logger.warn(
        `Model ${options.model} rejected response_format (${response.status}), retrying without structured outputs`,
        { tag: 'llm' },
      );

      response = await this.request(messages, options, undefined, sampling);

      // ? Only remember the format as unsupported once this retry succeeds, or
      // ? when there was no sampling aboard to blame instead.
      if (!sampling || (response.status !== 400 && response.status !== 404)) {
        this.formatUnsupportedModels.add(options.model);
      }
    }

    if (sampling && (response.status === 400 || response.status === 404)) {
      logger.warn(
        `Model ${options.model} rejected the sampling parameters (${response.status}), retrying without top_p and penalties`,
        { tag: 'llm' },
      );

      this.samplingUnsupportedModels.add(options.model);

      response = await this.request(messages, options, undefined, false);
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

  private async request(
    messages: ChatMessage[],
    options: CompleteOptions,
    format: ResponseFormat | undefined,
    sampling: boolean,
  ): Promise<Response> {
    try {
      return await this.fetchFn(OPENROUTER_URL, {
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
          // ? Checked against undefined, not truthiness, so an explicit 0 goes out.
          ...(sampling && options.topP !== undefined ? { top_p: options.topP } : {}),
          ...(sampling && options.frequencyPenalty !== undefined
            ? { frequency_penalty: options.frequencyPenalty }
            : {}),
          ...(sampling && options.presencePenalty !== undefined ? { presence_penalty: options.presencePenalty } : {}),
          max_tokens: options.maxTokens,
          ...(options.reasoningEffort ? { reasoning: { effort: options.reasoningEffort } } : {}),
          ...(format
            ? {
                response_format: {
                  type: 'json_schema',
                  json_schema: { name: format.name, strict: true, schema: format.schema },
                },
                provider: { require_parameters: true },
              }
            : {}),
        }),
      });
    } catch (error) {
      throw new LLMError('network', `OpenRouter request failed: ${String(error)}`);
    }
  }
}
