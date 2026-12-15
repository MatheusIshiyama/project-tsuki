import { describe, expect, it } from 'vitest';

import { createLlmSpeechPreparer } from '@/surfaces/discord/voice/speech-preparer';

import type { ChatMessage, CompleteOptions, CompletionResult, LLMProvider } from '@/providers/llm/types';

function fakeLlm(reply: string, calls: { messages: ChatMessage[]; options: CompleteOptions }[] = []): Pick<LLMProvider, 'complete'> {
  return {
    complete: async (messages: ChatMessage[], options: CompleteOptions): Promise<CompletionResult> => {
      calls.push({ messages, options });

      return { text: reply, latencyMs: 12 };
    },
  };
}

describe('createLlmSpeechPreparer', () => {
  it('prepares text in the character language with a strict prompt', async () => {
    const calls: { messages: ChatMessage[]; options: CompleteOptions }[] = [];
    const prepare = createLlmSpeechPreparer({ llm: fakeLlm('Prepared spoken text.', calls), model: 'cheap-model', language: 'ja' });

    await expect(prepare('raw vc text at 3pm.')).resolves.toBe('Prepared spoken text.');
    expect(calls[0]?.messages[0]?.content).toContain('in ja');
    expect(calls[0]?.messages[0]?.content).toContain('Output only the prepared text');
    expect(calls[0]?.messages[1]?.content).toBe('raw vc text at 3pm.');
    expect(calls[0]?.options).toMatchObject({ model: 'cheap-model', temperature: 0, reasoningEffort: 'none' });
  });

  it('falls back to the cleaned text when the LLM fails', async () => {
    const prepare = createLlmSpeechPreparer({
      llm: {
        complete: async (): Promise<CompletionResult> => {
          throw new Error('provider down');
        },
      },
      model: 'cheap-model',
      language: 'pt-BR',
    });

    await expect(prepare('se vc tá medindo.')).resolves.toBe('se vc tá medindo.');
  });

  it('falls back when preparation times out', async () => {
    const prepare = createLlmSpeechPreparer({
      llm: {
        complete: (): Promise<CompletionResult> => new Promise(() => undefined),
      },
      model: 'cheap-model',
      language: 'en',
      timeoutMs: 5,
    });

    await expect(prepare('btw u there.')).resolves.toBe('btw u there.');
  });

  it('falls back on empty or suspiciously rewritten output', async () => {
    const empty = createLlmSpeechPreparer({ llm: fakeLlm('   '), model: 'cheap-model', language: 'en' });
    const rewritten = createLlmSpeechPreparer({
      llm: fakeLlm('A completely different and much longer answer that adds information nobody wrote in the original reply at all.'),
      model: 'cheap-model',
      language: 'en',
    });

    await expect(empty('hello there.')).resolves.toBe('hello there.');
    await expect(rewritten('hello.')).resolves.toBe('hello.');
  });

  it('cleans artifacts the model reintroduces', async () => {
    const prepare = createLlmSpeechPreparer({ llm: fakeLlm('**Prepared** text 🎉'), model: 'cheap-model', language: 'en' });

    await expect(prepare('raw text.')).resolves.toBe('Prepared text.');
  });
});
