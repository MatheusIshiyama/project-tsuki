import { describe, expect, it, vi } from 'vitest';

import { SpeechQueue } from '@/surfaces/discord/voice/speech-queue';

import type { SynthesizedAudio, TTSProvider } from '@/providers/text-to-speech/types';

function fakeTts(): TTSProvider {
  return {
    name: 'fake',
    capabilities: { streaming: false, voiceCloning: false },
    health: async () => true,
    synthesize: async (options) => ({
      audio: Buffer.from(options.text),
      contentType: 'audio/wav',
      latencyMs: 1,
    }),
  };
}

async function settle(): Promise<void> {
  for (let index = 0; index < 20; index += 1) await Promise.resolve();
}

describe('SpeechQueue', () => {
  it('synthesizes the whole reply in one call', async () => {
    const played: string[] = [];
    const synthesized: string[] = [];
    const tts = fakeTts();
    const queue = new SpeechQueue({
      tts: {
        ...tts,
        synthesize: async (options): Promise<SynthesizedAudio> => {
          synthesized.push(options.text);

          return tts.synthesize(options);
        },
      },
      language: 'en',
      play: async (audio): Promise<void> => {
        played.push(audio.toString());
      },
      stopPlayback: (): void => undefined,
    });

    queue.speak('First sentence is here now. Second sentence follows it.');
    await settle();

    expect(synthesized).toEqual(['First sentence is here now. Second sentence follows it.']);
    expect(played).toEqual(['First sentence is here now. Second sentence follows it.']);
  });

  it('skips a reply whose synthesis fails and keeps the queue moving', async () => {
    const played: string[] = [];
    const tts = fakeTts();
    const queue = new SpeechQueue({
      tts: {
        ...tts,
        synthesize: async (options): Promise<SynthesizedAudio> => {
          if (options.text.includes('fails')) throw new Error('service down');

          return tts.synthesize(options);
        },
      },
      language: 'en',
      play: async (audio): Promise<void> => {
        played.push(audio.toString());
      },
      stopPlayback: (): void => undefined,
    });

    queue.speak('This reply fails to synthesize.');
    queue.speak('This reply still gets spoken.');
    await settle();

    expect(played).toEqual(['This reply still gets spoken.']);
  });

  it('ignores empty replies', async () => {
    const played: string[] = [];
    const queue = new SpeechQueue({
      tts: fakeTts(),
      language: 'en',
      play: async (audio): Promise<void> => {
        played.push(audio.toString());
      },
      stopPlayback: (): void => undefined,
    });

    queue.speak('   ');
    await settle();

    expect(played).toEqual([]);
  });

  it('splits only an extremely large reply, into large chunks in order', async () => {
    const played: string[] = [];
    const queue = new SpeechQueue({
      tts: fakeTts(),
      language: 'en',
      play: async (audio): Promise<void> => {
        played.push(audio.toString());
      },
      stopPlayback: (): void => undefined,
    });

    const sentence = 'This sentence is long enough to matter for the voice clone identity.';
    const reply = Array.from({ length: 12 }, () => sentence).join(' ');

    queue.speak(reply);
    await settle();

    expect(played.length).toBe(2);
    expect(played.join(' ')).toBe(reply);
  });

  it('queues replies one after another', async () => {
    const played: string[] = [];
    const queue = new SpeechQueue({
      tts: fakeTts(),
      language: 'en',
      play: async (audio): Promise<void> => {
        played.push(audio.toString());
      },
      stopPlayback: (): void => undefined,
    });

    queue.speak('Reply number one is spoken.');
    queue.speak('Reply number two comes after.');
    await settle();

    expect(played).toEqual(['Reply number one is spoken.', 'Reply number two comes after.']);
  });

  it('runs the LLM speech preparer on cleaned text before synthesis', async () => {
    const played: string[] = [];
    const queue = new SpeechQueue({
      tts: fakeTts(),
      language: 'ja',
      prepareSpeech: async (text): Promise<string> => text.replace('vc', 'prepared'),
      play: async (audio): Promise<void> => {
        played.push(audio.toString());
      },
      stopPlayback: (): void => undefined,
    });

    queue.speak('**vc** comes at 3pm 🎉');
    await settle();

    expect(played).toEqual(['prepared comes at 3pm.']);
  });

  it('stop drops pending speech', async () => {
    const played: string[] = [];
    let stopped = false;
    const queue = new SpeechQueue({
      tts: fakeTts(),
      language: 'en',
      play: async (audio): Promise<void> => {
        played.push(audio.toString());
      },
      stopPlayback: (): void => {
        stopped = true;
      },
    });

    queue.speak('This reply should never be heard at all.');
    queue.stop();
    await settle();

    expect(stopped).toBe(true);
    expect(played).toEqual([]);
  });

  it('interrupt during synthesis drops the reply before it plays', async () => {
    const played: string[] = [];
    let releaseSynthesis = (): void => undefined;
    const queue = new SpeechQueue({
      tts: {
        ...fakeTts(),
        synthesize: (options): Promise<SynthesizedAudio> =>
          new Promise((resolve) => {
            releaseSynthesis = (): void =>
              resolve({ audio: Buffer.from(options.text), contentType: 'audio/wav', latencyMs: 1 });
          }),
      },
      language: 'en',
      play: async (audio): Promise<void> => {
        played.push(audio.toString());
      },
      stopPlayback: (): void => undefined,
    });

    queue.speak('This reply is still being synthesized.');
    await settle();

    expect(queue.interrupt()).toEqual([{ state: 'synthesizing', heardRatio: 0 }]);

    releaseSynthesis();
    await settle();

    expect(played).toEqual([]);
  });

  it('interrupt during playback reports how much was heard', async () => {
    let now = 1_000_000;
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => now);
    let releasePlayback = (): void => undefined;
    let stopped = false;
    let done = false;
    const queue = new SpeechQueue({
      tts: fakeTts(),
      language: 'en',
      play: (): Promise<void> =>
        new Promise((resolve) => {
          releasePlayback = resolve;
        }),
      stopPlayback: (): void => {
        stopped = true;
      },
    });

    try {
      const text = 'First sentence is fully heard. Second sentence gets cut.';

      queue.speak(text, {
        onDone: (): void => {
          done = true;
        },
      });
      await settle();

      // ? Half the estimated duration of the whole reply.
      now += (text.length * 75) / 2;

      const interruptions = queue.interrupt();

      expect(stopped).toBe(true);
      expect(interruptions).toHaveLength(1);
      expect(interruptions[0]?.state).toBe('playing');
      expect(interruptions[0]?.heardRatio).toBeCloseTo(0.5, 1);

      releasePlayback();
      await settle();

      expect(done).toBe(true);
      expect(queue.interrupt()).toEqual([]);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('interrupt also drops replies still queued behind playback', async () => {
    let releasePlayback = (): void => undefined;
    const played: string[] = [];
    const queue = new SpeechQueue({
      tts: fakeTts(),
      language: 'en',
      play: (audio): Promise<void> => {
        played.push(audio.toString());

        return new Promise((resolve) => {
          releasePlayback = resolve;
        });
      },
      stopPlayback: (): void => undefined,
    });

    queue.speak('Reply number one is playing now.');
    queue.speak('Reply number two waits behind it.');
    await settle();

    const interruptions = queue.interrupt();

    expect(interruptions.map((interruption) => interruption.state)).toEqual(['playing', 'queued']);
    expect(interruptions[1]?.heardRatio).toBe(0);

    releasePlayback();
    await settle();

    expect(played).toEqual(['Reply number one is playing now.']);
  });

  it('resolves stage timings when playback starts', async () => {
    const queue = new SpeechQueue({
      tts: fakeTts(),
      language: 'en',
      play: async (): Promise<void> => undefined,
      stopPlayback: (): void => undefined,
    });

    const timing = await queue.speak('A short reply to time.');

    expect(timing?.synthesizeMs).toBe(1);
    expect(timing?.prepareMs).toBeGreaterThanOrEqual(0);
  });

  it('resolves null when synthesis fails', async () => {
    const tts = fakeTts();
    const queue = new SpeechQueue({
      tts: {
        ...tts,
        synthesize: async (): Promise<SynthesizedAudio> => {
          throw new Error('service down');
        },
      },
      language: 'en',
      play: async (): Promise<void> => undefined,
      stopPlayback: (): void => undefined,
    });

    await expect(queue.speak('This one fails to synthesize.')).resolves.toEqual({
      prepareMs: expect.any(Number),
      synthesizeMs: null,
    });
  });
});
