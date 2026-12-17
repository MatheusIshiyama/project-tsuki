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

  // ? Models that already rejected response_format once. Structured
  // ? output support is per endpoint, so a cloner model without it
  // ? should pay the failed request once per process, not per turn.
  private readonly formatUnsupportedModels = new Set<string>();

  // ? Same memory for the sampling extras (top_p and the penalties).
  // ? The two sets stay separate because the failures are separate:
  // ? a model can reject the format and accept the penalties, or
  // ? the other way around, and each downgrade should only drop
  // ? the part that actually failed.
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

    // ? require_parameters makes every parameter in the request
    // ? mandatory, so an unsupported format fails loudly (404 when
    // ? no endpoint supports it, 400 when the endpoint rejects the
    // ? schema) instead of being silently ignored, and an endpoint
    // ? without top_p or a penalty fails the same way. A 400 or 404
    // ? on a request carrying both does not say which part was
    // ? rejected, so the downgrade drops one part at a time, format
    // ? first, and only remembers a part as unsupported once a
    // ? request without it proves the rest works. She answers on
    // ? whichever shape survives, and later turns go straight to
    // ? that shape instead of paying the failed requests again.
    if (format && (response.status === 400 || response.status === 404)) {
      logger.warn(
        `Model ${options.model} rejected response_format (${response.status}), retrying without structured outputs`,
        { tag: 'llm' },
      );

      response = await this.request(messages, options, undefined, sampling);

      // ? Still failing with sampling extras aboard means the format
      // ? may be innocent and the extras the problem, so the format
      // ? is only remembered once this retry gets through, or when
      // ? there were no extras to blame. Either way the next turn
      // ? tries the format again without the extras before giving
      // ? up on structured outputs for this model.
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
          // ? Only when the caller set them and the model has not
          // ? rejected them, so every other call sends exactly the
          // ? body it sent before. Checked against undefined, not
          // ? truthiness, so an explicit 0 still goes out.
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
