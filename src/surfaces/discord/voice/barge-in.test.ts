import { describe, expect, it } from 'vitest';

import { createSustainedSpeechTrigger, truncateToHeardSentences, wavDurationMs } from '@/surfaces/discord/voice/barge-in';

function fakeSchedule(): { schedule: (callback: () => void, delayMs: number) => () => void; fire: () => void; delays: number[] } {
  let pending: (() => void) | null = null;
  const delays: number[] = [];

  return {
    delays,
    schedule: (callback, delayMs): (() => void) => {
      pending = callback;
      delays.push(delayMs);

      return (): void => {
        if (pending === callback) pending = null;
      };
    },
    fire: (): void => {
      const callback = pending;

      pending = null;
      callback?.();
    },
  };
}

function wavBuffer(byteRate: number, dataBytes: number): Buffer {
  const audio = Buffer.alloc(44 + dataBytes);

  audio.write('RIFF', 0, 'ascii');
  audio.writeUInt32LE(36 + dataBytes, 4);
  audio.write('WAVE', 8, 'ascii');
  audio.write('fmt ', 12, 'ascii');
  audio.writeUInt32LE(16, 16);
  audio.writeUInt16LE(1, 20);
  audio.writeUInt16LE(1, 22);
  audio.writeUInt32LE(byteRate / 2, 24);
  audio.writeUInt32LE(byteRate, 28);
  audio.write('data', 36, 'ascii');
  audio.writeUInt32LE(dataBytes, 40);

  return audio;
}

describe('createSustainedSpeechTrigger', () => {
  it('triggers only after speech stays up for the whole window', () => {
    const fake = fakeSchedule();
    let triggered = 0;
    const trigger = createSustainedSpeechTrigger({
      delayMs: 300,
      onTrigger: (): void => {
        triggered += 1;
      },
      schedule: fake.schedule,
    });

    trigger.speechStarted();
    trigger.speechStarted();

    expect(fake.delays).toEqual([300]);

    fake.fire();

    expect(triggered).toBe(1);
  });

  it('a short noise that stops inside the window never triggers', () => {
    const fake = fakeSchedule();
    let triggered = 0;
    const trigger = createSustainedSpeechTrigger({
      delayMs: 300,
      onTrigger: (): void => {
        triggered += 1;
      },
      schedule: fake.schedule,
    });

    trigger.speechStarted();
    trigger.speechStopped();
    fake.fire();

    expect(triggered).toBe(0);
  });
});

describe('truncateToHeardSentences', () => {
  const text = 'First sentence is fully heard. Second sentence gets cut halfway. Third never plays.';

  it('keeps only whole sentences inside the heard ratio', () => {
    expect(truncateToHeardSentences(text, 0.4)).toBe('First sentence is fully heard.');
    expect(truncateToHeardSentences(text, 0.8)).toBe('First sentence is fully heard. Second sentence gets cut halfway.');
  });

  it('heard nothing keeps nothing, heard everything keeps everything', () => {
    expect(truncateToHeardSentences(text, 0)).toBe('');
    expect(truncateToHeardSentences(text, 1)).toBe(text);
  });
});

describe('wavDurationMs', () => {
  it('reads duration from the WAV header', () => {
    expect(wavDurationMs(wavBuffer(48_000, 96_000))).toBe(2_000);
  });

  it('returns null for audio without a WAV header', () => {
    expect(wavDurationMs(Buffer.from('not audio at all, just text pretending'))).toBeNull();
  });
});
