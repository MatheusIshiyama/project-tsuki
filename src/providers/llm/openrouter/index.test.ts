import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { OpenRouterProvider } from '@/providers/llm/openrouter';

import type { OpenRouterFetch } from '@/providers/llm/openrouter/types';
import type { ResponseFormat } from '@/providers/llm/types';

const requestBodySchema = z.object({
  model: z.string(),
  temperature: z.number().optional(),
  top_p: z.number().optional(),
  frequency_penalty: z.number().optional(),
  presence_penalty: z.number().optional(),
  max_tokens: z.number().optional(),
  reasoning: z.object({ effort: z.string() }).optional(),
  response_format: z
    .object({
      type: z.string(),
      json_schema: z.object({
        name: z.string(),
        strict: z.boolean(),
        schema: z.record(z.string(), z.unknown()),
      }),
    })
    .optional(),
  provider: z.object({ require_parameters: z.boolean() }).optional(),
});

const speechFormat: ResponseFormat = {
  name: 'speech_reply',
  schema: {
    type: 'object',
    properties: { speech: { type: 'string' } },
    required: ['speech'],
    additionalProperties: false,
  },
};

function okResponse(): Response {
  return Response.json({ choices: [{ message: { content: '{"speech":"hello"}' } }] });
}

describe('OpenRouterProvider response format', () => {
  it('sends a strict json_schema with require_parameters when asked', async () => {
    const bodies: string[] = [];

    const fetchFn: OpenRouterFetch = async (_url, init) => {
      bodies.push(String(init?.body ?? ''));

      return okResponse();
    };

    const provider = new OpenRouterProvider({ apiKey: 'test-key', fetchFn });
    const result = await provider.complete([{ role: 'user', content: 'Hi there.' }], {
      model: 'acme/persona-1',
      responseFormat: speechFormat,
    });

    expect(result.text).toBe('{"speech":"hello"}');
    expect(bodies).toHaveLength(1);

    const body = requestBodySchema.parse(JSON.parse(bodies[0] ?? '{}'));

    expect(body.model).toBe('acme/persona-1');
    expect(body.response_format).toEqual({
      type: 'json_schema',
      json_schema: { name: 'speech_reply', strict: true, schema: speechFormat.schema },
    });
    expect(body.provider).toEqual({ require_parameters: true });
  });

  it('omits response_format and provider when not asked', async () => {
    const bodies: string[] = [];

    const fetchFn: OpenRouterFetch = async (_url, init) => {
      bodies.push(String(init?.body ?? ''));

      return okResponse();
    };

    const provider = new OpenRouterProvider({ apiKey: 'test-key', fetchFn });

    await provider.complete([{ role: 'user', content: 'Hi there.' }], { model: 'acme/persona-1' });

    const body = requestBodySchema.parse(JSON.parse(bodies[0] ?? '{}'));

    expect(body.response_format).toBeUndefined();
    expect(body.provider).toBeUndefined();
  });

  it('retries without the format on 404 and skips it for that model afterwards', async () => {
    const bodies: string[] = [];

    const fetchFn: OpenRouterFetch = async (_url, init) => {
      bodies.push(String(init?.body ?? ''));

      if (bodies.length === 1) return Response.json({ error: 'no endpoint supports it' }, { status: 404 });

      return okResponse();
    };

    const provider = new OpenRouterProvider({ apiKey: 'test-key', fetchFn });
    const options = { model: 'acme/persona-1', responseFormat: speechFormat };

    const first = await provider.complete([{ role: 'user', content: 'Hi there.' }], options);
    const second = await provider.complete([{ role: 'user', content: 'Still there?' }], options);

    expect(first.text).toBe('{"speech":"hello"}');
    expect(second.text).toBe('{"speech":"hello"}');
    expect(bodies).toHaveLength(3);

    const rejected = requestBodySchema.parse(JSON.parse(bodies[0] ?? '{}'));
    const retried = requestBodySchema.parse(JSON.parse(bodies[1] ?? '{}'));
    const later = requestBodySchema.parse(JSON.parse(bodies[2] ?? '{}'));

    expect(rejected.response_format).toBeDefined();
    expect(retried.response_format).toBeUndefined();
    expect(retried.provider).toBeUndefined();
    expect(later.response_format).toBeUndefined();
    expect(later.provider).toBeUndefined();
  });

  it('does not retry a 429 and throws rate_limited', async () => {
    const bodies: string[] = [];

    const fetchFn: OpenRouterFetch = async (_url, init) => {
      bodies.push(String(init?.body ?? ''));

      return Response.json({ error: 'slow down' }, { status: 429 });
    };

    const provider = new OpenRouterProvider({ apiKey: 'test-key', fetchFn });

    await expect(
      provider.complete([{ role: 'user', content: 'Hi there.' }], {
        model: 'acme/persona-1',
        responseFormat: speechFormat,
      }),
    ).rejects.toMatchObject({ kind: 'rate_limited' });

    expect(bodies).toHaveLength(1);
  });
});

describe('OpenRouterProvider sampling parameters', () => {
  const samplingOptions = {
    model: 'acme/persona-1',
    temperature: 0.85,
    topP: 0.95,
    frequencyPenalty: 0.3,
    presencePenalty: 0.2,
  };

  function bodyAt(bodies: string[], index: number): ReturnType<typeof requestBodySchema.parse> {
    return requestBodySchema.parse(JSON.parse(bodies[index] ?? '{}'));
  }

  it('maps topP and the penalties to their wire names when asked', async () => {
    const bodies: string[] = [];

    const fetchFn: OpenRouterFetch = async (_url, init) => {
      bodies.push(String(init?.body ?? ''));

      return okResponse();
    };

    const provider = new OpenRouterProvider({ apiKey: 'test-key', fetchFn });

    await provider.complete([{ role: 'user', content: 'Hi there.' }], samplingOptions);

    const body = bodyAt(bodies, 0);

    expect(body.temperature).toBe(0.85);
    expect(body.top_p).toBe(0.95);
    expect(body.frequency_penalty).toBe(0.3);
    expect(body.presence_penalty).toBe(0.2);
  });

  it('omits them when undefined and keeps an explicit zero', async () => {
    const bodies: string[] = [];

    const fetchFn: OpenRouterFetch = async (_url, init) => {
      bodies.push(String(init?.body ?? ''));

      return okResponse();
    };

    const provider = new OpenRouterProvider({ apiKey: 'test-key', fetchFn });

    await provider.complete([{ role: 'user', content: 'Hi there.' }], { model: 'acme/persona-1', temperature: 0.2 });
    await provider.complete([{ role: 'user', content: 'Hi there.' }], {
      model: 'acme/persona-1',
      frequencyPenalty: 0,
    });

    const plain = bodyAt(bodies, 0);
    const zeroed = bodyAt(bodies, 1);

    expect(plain.top_p).toBeUndefined();
    expect(plain.frequency_penalty).toBeUndefined();
    expect(plain.presence_penalty).toBeUndefined();
    expect(zeroed.frequency_penalty).toBe(0);
    expect(zeroed.top_p).toBeUndefined();
    expect(zeroed.presence_penalty).toBeUndefined();
  });

  it('keeps the penalties when only the format is rejected, and remembers the format', async () => {
    const bodies: string[] = [];

    const fetchFn: OpenRouterFetch = async (_url, init) => {
      const raw = String(init?.body ?? '');

      bodies.push(raw);

      if (raw.includes('response_format')) {
        return Response.json({ error: 'no endpoint supports it' }, { status: 404 });
      }

      return okResponse();
    };

    const provider = new OpenRouterProvider({ apiKey: 'test-key', fetchFn });
    const options = { ...samplingOptions, responseFormat: speechFormat };

    const first = await provider.complete([{ role: 'user', content: 'Hi there.' }], options);
    const second = await provider.complete([{ role: 'user', content: 'Still there?' }], options);

    expect(first.text).toBe('{"speech":"hello"}');
    expect(second.text).toBe('{"speech":"hello"}');
    expect(bodies).toHaveLength(3);

    const retried = bodyAt(bodies, 1);
    const later = bodyAt(bodies, 2);

    expect(retried.response_format).toBeUndefined();
    expect(retried.top_p).toBe(0.95);
    expect(retried.frequency_penalty).toBe(0.3);
    expect(retried.presence_penalty).toBe(0.2);
    expect(later.response_format).toBeUndefined();
    expect(later.frequency_penalty).toBe(0.3);
    expect(later.presence_penalty).toBe(0.2);
  });

  it('falls back plain when the penalties are rejected, then retries the format without them', async () => {
    const bodies: string[] = [];

    const fetchFn: OpenRouterFetch = async (_url, init) => {
      const raw = String(init?.body ?? '');

      bodies.push(raw);

      if (raw.includes('frequency_penalty')) {
        return Response.json({ error: 'unsupported parameter' }, { status: 400 });
      }

      return okResponse();
    };

    const provider = new OpenRouterProvider({ apiKey: 'test-key', fetchFn });
    const options = {
      ...samplingOptions,
      maxTokens: 500,
      reasoningEffort: 'low' as const,
      responseFormat: speechFormat,
    };

    const first = await provider.complete([{ role: 'user', content: 'Hi there.' }], options);
    const second = await provider.complete([{ role: 'user', content: 'Still there?' }], options);

    expect(first.text).toBe('{"speech":"hello"}');
    expect(second.text).toBe('{"speech":"hello"}');
    expect(bodies).toHaveLength(4);

    const plain = bodyAt(bodies, 2);
    const later = bodyAt(bodies, 3);

    // ? The plain fallback drops only the extras and the format.
    // ? Temperature, the token cap and reasoning survive it.
    expect(plain.response_format).toBeUndefined();
    expect(plain.top_p).toBeUndefined();
    expect(plain.frequency_penalty).toBeUndefined();
    expect(plain.presence_penalty).toBeUndefined();
    expect(plain.temperature).toBe(0.85);
    expect(plain.max_tokens).toBe(500);
    expect(plain.reasoning).toEqual({ effort: 'low' });

    // ? The format was never proven guilty, so the next turn asks
    // ? for it again, minus the remembered penalties, in one go.
    expect(later.response_format).toBeDefined();
    expect(later.frequency_penalty).toBeUndefined();
    expect(later.presence_penalty).toBeUndefined();
  });

  it('drops rejected sampling extras even without a format, and remembers them', async () => {
    const bodies: string[] = [];

    const fetchFn: OpenRouterFetch = async (_url, init) => {
      const raw = String(init?.body ?? '');

      bodies.push(raw);

      if (raw.includes('presence_penalty')) {
        return Response.json({ error: 'unsupported parameter' }, { status: 400 });
      }

      return okResponse();
    };

    const provider = new OpenRouterProvider({ apiKey: 'test-key', fetchFn });

    const first = await provider.complete([{ role: 'user', content: 'Hi there.' }], samplingOptions);
    const second = await provider.complete([{ role: 'user', content: 'Still there?' }], samplingOptions);

    expect(first.text).toBe('{"speech":"hello"}');
    expect(second.text).toBe('{"speech":"hello"}');
    expect(bodies).toHaveLength(3);

    const retried = bodyAt(bodies, 1);
    const later = bodyAt(bodies, 2);

    expect(retried.top_p).toBeUndefined();
    expect(retried.frequency_penalty).toBeUndefined();
    expect(retried.presence_penalty).toBeUndefined();
    expect(later.presence_penalty).toBeUndefined();
    expect(later.temperature).toBe(0.85);
  });
});
