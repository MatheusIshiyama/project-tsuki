import { describe, expect, it } from 'vitest';

import { resampleDiscordToMono24k } from '@/providers/speech-to-text/audio';

function stereoPcm(samples: [number, number][]): Buffer {
  const buffer = Buffer.alloc(samples.length * 4);

  samples.forEach(([left, right], index) => {
    buffer.writeInt16LE(left, index * 4);
    buffer.writeInt16LE(right, index * 4 + 2);
  });

  return buffer;
}

describe('resampleDiscordToMono24k', () => {
  it('downmixes and decimates 48 kHz stereo to 24 kHz mono', () => {
    const mono = resampleDiscordToMono24k(
      stereoPcm([
        [100, 300],
        [200, 400],
        [-1000, 1000],
        [0, 0],
      ]),
    );

    expect(mono.length).toBe(4);
    expect(mono.readInt16LE(0)).toBe(250);
    expect(mono.readInt16LE(2)).toBe(0);
  });

  it('drops a trailing partial frame instead of corrupting samples', () => {
    const mono = resampleDiscordToMono24k(
      Buffer.concat([
        stereoPcm([
          [10, 10],
          [20, 20],
        ]),
        Buffer.from([1, 2, 3]),
      ]),
    );

    expect(mono.length).toBe(2);
    expect(mono.readInt16LE(0)).toBe(15);
  });

  it('returns empty audio for empty input', () => {
    expect(resampleDiscordToMono24k(Buffer.alloc(0)).length).toBe(0);
  });
});
