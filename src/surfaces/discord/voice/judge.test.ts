import { describe, expect, it } from 'vitest';

import { createEndpointJudge } from '@/surfaces/discord/voice/judge';

import type { LLMProvider } from '@/providers/llm/types';

function fakeLlm(reply: string): LLMProvider {
  return {
    name: 'fake',
    complete: async () => ({ text: reply, latencyMs: 10 }),
  };
}

describe('createEndpointJudge', () => {
  it('parses a complete decision', async () => {
    const judge = createEndpointJudge({ llm: fakeLlm('{"complete": true}'), model: 'cheap', language: 'en' });

    await expect(judge('What time is it?')).resolves.toBe(true);
  });

  it('parses an incomplete decision wrapped in prose', async () => {
    const judge = createEndpointJudge({
      llm: fakeLlm('Decision: {"complete": false}'),
      model: 'cheap',
      language: 'en',
    });

    await expect(judge('The deploy failed because')).resolves.toBe(false);
  });

  it('throws on a reply without a decision, so the timer fallback runs', async () => {
    const judge = createEndpointJudge({ llm: fakeLlm('not sure'), model: 'cheap', language: 'en' });

    await expect(judge('Hello.')).rejects.toThrow();
  });
});
