import { describe, expect, it } from 'vitest';

import { chunkSpeech } from '@/surfaces/discord/voice/chunker';

describe('chunkSpeech', () => {
  it('keeps a normal multi-sentence reply whole', () => {
    const reply = 'First sentence is here now. Second sentence follows it. Third one too?';

    expect(chunkSpeech(reply)).toEqual([reply]);
  });

  it('keeps a reply at the threshold whole', () => {
    const reply = 'word '.repeat(120).trim();

    expect(reply.length).toBeLessThanOrEqual(600);
    expect(chunkSpeech(reply)).toEqual([reply]);
  });

  it('splits an extremely large reply into balanced large chunks', () => {
    const sentence = 'This sentence is long enough to matter for the voice clone identity.';
    const reply = Array.from({ length: 12 }, () => sentence).join(' ');
    const chunks = chunkSpeech(reply);

    expect(reply.length).toBeGreaterThan(600);
    expect(chunks.length).toBe(2);
    expect(chunks.join(' ')).toBe(reply);

    for (const chunk of chunks) {
      expect(chunk.length).toBeGreaterThan(300);
      expect(chunk.length).toBeLessThanOrEqual(600);
    }
  });

  it('splits one giant unpunctuated reply without tiny pieces', () => {
    const reply = 'word '.repeat(300).trim();
    const chunks = chunkSpeech(reply);

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join(' ')).toBe(reply);

    for (const chunk of chunks) {
      expect(chunk.length).toBeGreaterThan(300);
    }
  });

  it('returns nothing for empty text', () => {
    expect(chunkSpeech('   ')).toEqual([]);
  });
});
