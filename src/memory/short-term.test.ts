import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ShortTermMemory } from '@/memory/short-term';

describe('ShortTermMemory', () => {
  let directory: string;
  let memory: ShortTermMemory;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'tsuki-stm-'));

    memory = new ShortTermMemory({
      filePath: join(directory, 'short-term.json'),
      maxTurns: 20,
      ttlMs: 60_000,
    });
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('clearByPrefix removes a channel and its threads, nothing else', () => {
    const turn = { role: 'user' as const, authorName: 'Bravan', text: 'hello', at: new Date() };

    memory.remember('discord:111:personal', turn);
    memory.remember('discord:111/222:personal', turn);
    memory.remember('discord:1111:personal', turn);
    memory.remember('discord:999:public', turn);

    memory.clearByPrefix('discord:111:');
    memory.clearByPrefix('discord:111/');

    expect(memory.history('discord:111:personal')).toEqual([]);
    expect(memory.history('discord:111/222:personal')).toEqual([]);
    expect(memory.history('discord:1111:personal')).toHaveLength(1);
    expect(memory.history('discord:999:public')).toHaveLength(1);
  });

  it('truncateAssistantTurn rewrites only the matching reply to what was heard', () => {
    memory.remember('discord:111:personal', {
      role: 'assistant',
      authorName: null,
      text: 'Earlier reply stays whole.',
      speech: 'Earlier reply stays whole.',
      at: new Date(),
    });
    memory.remember('discord:111:personal', {
      role: 'assistant',
      authorName: null,
      text: 'First sentence heard. Second sentence cut.',
      speech: 'First sentence heard. Second sentence cut.',
      at: new Date(),
    });

    const truncated = memory.truncateAssistantTurn(
      'discord:111:personal',
      { text: 'First sentence heard. Second sentence cut.', speech: 'First sentence heard. Second sentence cut.' },
      { text: 'First sentence heard.', speech: 'First sentence heard.' },
    );

    expect(truncated).toBe(true);

    const history = memory.history('discord:111:personal');

    expect(history[0]?.interrupted).toBeUndefined();
    expect(history[1]).toMatchObject({ text: 'First sentence heard.', speech: 'First sentence heard.', interrupted: true });

    // ? A second interrupt for the same reply finds nothing left to cut.
    expect(
      memory.truncateAssistantTurn(
        'discord:111:personal',
        { text: 'First sentence heard. Second sentence cut.', speech: null },
        { text: '', speech: '' },
      ),
    ).toBe(false);
  });

  it('expires turns past the ttl', () => {
    memory.remember('discord:111:personal', {
      role: 'user',
      authorName: 'Bravan',
      text: 'hello',
      at: new Date(Date.now() - 120_000),
    });

    expect(memory.history('discord:111:personal')).toEqual([]);
  });
});
