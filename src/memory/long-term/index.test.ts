import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { LanceMemoryStore } from '@/memory/long-term';

import type { Mode } from '@/core/types';
import type { EmbeddingProvider } from '@/providers/embedding/types';

// ? Same vector for everything: similarity cannot hide a visibility leak,
// ? only the store filter can keep a memory out of the results.
const embedding: EmbeddingProvider = {
  name: 'fake',
  dimensions: 4,
  embedPassage: async () => ({ vector: [1, 0, 0, 0], latencyMs: 0 }),
  embedQuery: async () => ({ vector: [1, 0, 0, 0], latencyMs: 0 }),
};

describe('LanceMemoryStore visibility', () => {
  let directory: string;
  let store: LanceMemoryStore;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'tsuki-leak-'));
    store = new LanceMemoryStore({ directoryPath: directory, embedding });

    for (const visibility of ['personal', 'live', 'public'] as Mode[]) {
      await store.add({
        text: `A ${visibility} memory.`,
        kind: 'fact',
        visibility,
        authorId: 'owner',
        importance: 0.5,
        confidence: 0.9,
      });
    }
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('public search never returns personal or live memories', async () => {
    const matches = await store.search('memory', { limit: 10, visibleIn: ['public'], registerAccess: false });

    expect(matches.map((match) => match.memory.visibility)).toEqual(['public']);
  });

  it('live search returns live and public, never personal', async () => {
    const matches = await store.search('memory', { limit: 10, visibleIn: ['live', 'public'], registerAccess: false });

    expect(matches.map((match) => match.memory.visibility).sort()).toEqual(['live', 'public']);
  });

  it('personal search sees every visibility', async () => {
    const matches = await store.search('memory', {
      limit: 10,
      visibleIn: ['personal', 'live', 'public'],
      registerAccess: false,
    });

    expect(matches.map((match) => match.memory.visibility).sort()).toEqual(['live', 'personal', 'public']);
  });
});
