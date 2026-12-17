import { describe, expect, it } from 'vitest';

import { MemoryExtractor } from '@/memory/extraction';
import { LLMRouter } from '@/providers/llm';

import type { IncomingMessage, Mode } from '@/core/types';
import type { LongTermMemory, MemoryMatch, MemorySearchOptions, MemoryStore, NewMemory } from '@/memory/types';
import type { LLMProvider } from '@/providers/llm/types';

const publicMemory: LongTermMemory = {
  id: 'public-1',
  text: 'Alex likes tea.',
  kind: 'preference',
  visibility: 'public',
  authorId: 'owner',
  importance: 0.5,
  confidence: 0.9,
  accessCount: 0,
  createdAt: new Date(),
  updatedAt: new Date(),
  lastAccessedAt: null,
};

interface Recorded {
  searches: MemorySearchOptions[];
  added: NewMemory[];
  updated: string[];
  removed: string[];
}

function buildExtractor(operations: string, recorded: Recorded): MemoryExtractor {
  const provider: LLMProvider = {
    name: 'fake',
    complete: async () => ({ text: operations, latencyMs: 1 }),
  };

  const store: MemoryStore = {
    add: async (memory) => {
      recorded.added.push(memory);

      return { ...publicMemory, ...memory, id: 'new-1' };
    },
    search: async (_query, options): Promise<MemoryMatch[]> => {
      recorded.searches.push(options);

      return [{ memory: publicMemory, similarity: 0.9, score: 0.9 }];
    },
    list: async () => [],
    markAccessed: async () => {},
    update: async (id) => {
      recorded.updated.push(id);
    },
    remove: async (id) => {
      recorded.removed.push(id);
    },
  };

  return new MemoryExtractor({ llm: new LLMRouter([provider]), store, model: 'fake', characterName: 'Sample' });
}

function message(mode: Mode): IncomingMessage {
  return {
    surface: 'discord',
    conversationId: '1',
    mode,
    author: { id: 'owner', displayName: 'Alex', isOwner: true },
    text: 'I like tea',
    priority: 10,
    receivedAt: new Date(),
  };
}

function recorded(): Recorded {
  return { searches: [], added: [], updated: [], removed: [] };
}

describe('MemoryExtractor visibility', () => {
  it('a memory is born with the visibility of the mode where it was learned', async () => {
    const operations = JSON.stringify({
      operations: [{ action: 'add', text: 'Alex likes tea.', kind: 'preference', importance: 0.5, confidence: 0.9 }],
    });

    for (const mode of ['personal', 'live', 'public'] as const) {
      const calls = recorded();

      await buildExtractor(operations, calls).extract({ message: message(mode), text: 'noted' });

      expect(calls.added).toHaveLength(1);
      expect(calls.added[0]?.visibility).toBe(mode);
    }
  });

  it('dedup search only sees memories visible in the current mode', async () => {
    const expected = {
      personal: ['personal', 'live', 'public'],
      live: ['live', 'public'],
      public: ['public'],
    } as const;

    for (const mode of ['personal', 'live', 'public'] as const) {
      const calls = recorded();

      await buildExtractor('{"operations":[]}', calls).extract({ message: message(mode), text: 'noted' });

      expect(calls.searches[0]?.visibleIn).toEqual(expected[mode]);
      expect(calls.searches[0]?.registerAccess).toBe(false);
    }
  });

  it('cannot update or remove a memory outside the visible set', async () => {
    const operations = JSON.stringify({
      operations: [
        { action: 'update', id: 'personal-1', text: 'Changed.', kind: 'fact', importance: 0.5, confidence: 0.9 },
        { action: 'remove', id: 'personal-1' },
        {
          action: 'update',
          id: 'public-1',
          text: 'Alex loves tea.',
          kind: 'preference',
          importance: 0.5,
          confidence: 0.9,
        },
      ],
    });
    const calls = recorded();

    await buildExtractor(operations, calls).extract({ message: message('public'), text: 'noted' });

    expect(calls.updated).toEqual(['public-1']);
    expect(calls.removed).toEqual([]);
  });
});
