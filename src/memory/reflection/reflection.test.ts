import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { MemoryReflector } from '@/memory/reflection';
import { LLMRouter } from '@/providers/llm';

import type { LongTermMemory, MemoryListOptions, MemoryMatch, MemoryStore, MemoryUpdate, NewMemory } from '@/memory/types';
import type { ChatMessage, CompletionResult } from '@/providers/llm/types';

class FakeMemoryStore implements MemoryStore {
  memories: LongTermMemory[] = [];

  private counter = 0;

  async add(memory: NewMemory): Promise<LongTermMemory> {
    this.counter += 1;

    const stored: LongTermMemory = {
      id: `stored-${this.counter}`,
      ...memory,
      accessCount: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
      lastAccessedAt: null,
    };

    this.memories.push(stored);

    return stored;
  }

  async search(): Promise<MemoryMatch[]> {
    return [];
  }

  async list(options: MemoryListOptions = {}): Promise<LongTermMemory[]> {
    return this.memories.filter(
      (memory) =>
        (options.visibility === undefined || memory.visibility === options.visibility) &&
        (options.kind === undefined || memory.kind === options.kind),
    );
  }

  async markAccessed(): Promise<void> {}

  async update(id: string, update: MemoryUpdate): Promise<void> {
    const memory = this.memories.find((candidate) => candidate.id === id);

    if (memory) Object.assign(memory, update, { updatedAt: new Date() });
  }

  async remove(id: string): Promise<void> {
    this.memories = this.memories.filter((memory) => memory.id !== id);
  }
}

let memoryCounter = 0;

function memory(overrides: Partial<LongTermMemory> = {}): LongTermMemory {
  memoryCounter += 1;

  return {
    id: `memory-${memoryCounter}`,
    text: `Memory ${memoryCounter}`,
    kind: 'preference',
    visibility: 'personal',
    authorId: 'owner',
    importance: 0.5,
    confidence: 0.8,
    accessCount: 0,
    createdAt: new Date(Date.UTC(2026, 11, 1, 0, memoryCounter)),
    updatedAt: new Date(Date.UTC(2026, 11, 1, 0, memoryCounter)),
    lastAccessedAt: null,
    ...overrides,
  };
}

function addOperation(evidenceIds: string[], text = 'A pattern across the evidence.'): string {
  return JSON.stringify({
    operations: [{ action: 'add', text, evidenceIds, importance: 0.7, confidence: 0.6 }],
  });
}

describe('MemoryReflector', () => {
  let directory: string;
  let store: FakeMemoryStore;
  let responses: string[];
  let prompts: string[];
  let reflector: MemoryReflector;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'tsuki-reflection-'));
    store = new FakeMemoryStore();
    responses = [];
    prompts = [];

    const llm = new LLMRouter([
      {
        name: 'fake',
        async complete(messages: ChatMessage[]): Promise<CompletionResult> {
          prompts.push(messages.map((message) => message.content).join('\n'));

          const text = responses.shift() ?? '{"operations":[]}';

          if (text === 'THROW') throw new Error('provider down');

          return { text, latencyMs: 0 };
        },
      },
    ]);

    reflector = new MemoryReflector({
      llm,
      store,
      model: 'fake-model',
      characterName: 'Maay',
      stateFilePath: join(directory, 'memory', 'reflection-state.json'),
    });
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('forced reflect with too little evidence reports zero and explains per bucket', async () => {
    store.memories = [memory(), memory()];

    const report = await reflector.reflectNow();

    expect(report.ran).toBe(false);
    expect(report.created).toBe(0);
    expect(report.updated).toBe(0);
    expect(report.buckets[0]).toMatchObject({
      visibility: 'personal',
      evidenceCount: 2,
      skippedReason: 'insufficient-evidence',
    });
    expect(prompts).toHaveLength(0);

    // ? No bucket reflected, so the trigger clock must not advance.
    await expect(readFile(join(directory, 'memory', 'reflection-state.json'), 'utf-8')).rejects.toThrow();
  });

  it('facts are read context, never evidence', async () => {
    store.memories = [memory(), memory(), memory({ kind: 'fact' }), memory({ kind: 'fact' }), memory({ kind: 'fact' })];

    const report = await reflector.reflectNow();

    expect(report.ran).toBe(false);
    expect(report.buckets[0]).toMatchObject({ evidenceCount: 2, factCount: 3 });
    expect(prompts).toHaveLength(0);
  });

  it('creates a reflection citing at least three evidence memories', async () => {
    const evidence = [memory(), memory(), memory({ kind: 'episode' })];

    store.memories = [...evidence, memory({ kind: 'fact', text: 'A fact for context' })];
    responses = [addOperation(evidence.map((item) => item.id))];

    const report = await reflector.reflectNow();

    expect(report.ran).toBe(true);
    expect(report.created).toBe(1);
    expect(prompts[0]).toContain('A fact for context');

    const reflections = store.memories.filter((item) => item.kind === 'reflection');

    expect(reflections).toHaveLength(1);
    expect(reflections[0]).toMatchObject({ visibility: 'personal', authorId: null, importance: 0.7, confidence: 0.6 });
  });

  it('rejects operations citing fewer than three unique evidence ids', async () => {
    const evidence = [memory(), memory(), memory()];

    store.memories = evidence;
    responses = [addOperation([evidence[0]?.id ?? '', evidence[1]?.id ?? '', evidence[1]?.id ?? ''])];

    const report = await reflector.reflectNow();

    expect(report.created).toBe(0);
    expect(report.buckets[0]?.rejected).toBe(1);
    expect(store.memories.filter((item) => item.kind === 'reflection')).toHaveLength(0);
  });

  it('rejects invalid evidence ids and cited facts', async () => {
    const evidence = [memory(), memory(), memory()];
    const fact = memory({ kind: 'fact' });

    store.memories = [...evidence, fact];
    responses = [
      JSON.stringify({
        operations: [
          {
            action: 'add',
            text: 'Cites a memory that does not exist.',
            evidenceIds: [evidence[0]?.id, evidence[1]?.id, 'nope'],
            importance: 0.5,
            confidence: 0.5,
          },
          {
            action: 'add',
            text: 'Cites a fact as evidence.',
            evidenceIds: [evidence[0]?.id, evidence[1]?.id, fact.id],
            importance: 0.5,
            confidence: 0.5,
          },
        ],
      }),
    ];

    const report = await reflector.reflectNow();

    expect(report.created).toBe(0);
    expect(report.buckets[0]?.rejected).toBe(2);
  });

  it('keeps visibility buckets separate, evidence included', async () => {
    const personal = [memory({ text: 'Personal secret preference' }), memory(), memory()];
    const publicMemories = [
      memory({ visibility: 'public', kind: 'episode', text: 'Public episode' }),
      memory({ visibility: 'public', kind: 'episode' }),
      memory({ visibility: 'public', kind: 'episode' }),
    ];

    store.memories = [...personal, ...publicMemories];

    // ? Personal bucket first: the model tries to cite public evidence.
    // ? Public bucket second: it cites its own evidence and succeeds.
    responses = [
      addOperation(
        publicMemories.map((item) => item.id),
        'Crossed the boundary.',
      ),
      addOperation(
        publicMemories.map((item) => item.id),
        'A public pattern.',
      ),
    ];

    const report = await reflector.reflectNow();

    expect(report.buckets[0]).toMatchObject({ visibility: 'personal', created: 0, rejected: 1 });
    expect(report.buckets[1]).toMatchObject({ visibility: 'live', skippedReason: 'insufficient-evidence' });
    expect(report.buckets[2]).toMatchObject({ visibility: 'public', created: 1, rejected: 0 });

    expect(prompts[0]).not.toContain('Public episode');
    expect(prompts[1]).not.toContain('Personal secret preference');

    const reflections = store.memories.filter((item) => item.kind === 'reflection');

    expect(reflections).toHaveLength(1);
    expect(reflections[0]?.visibility).toBe('public');
  });

  it('updates an existing reflection instead of adding a duplicate', async () => {
    const evidence = [memory(), memory(), memory()];
    const existing = memory({
      kind: 'reflection',
      text: 'He seems to prefer building things himself.',
      importance: 0.8,
      confidence: 0.8,
      authorId: null,
    });

    store.memories = [...evidence, existing];
    responses = [
      JSON.stringify({
        operations: [
          {
            action: 'update',
            id: existing.id,
            text: 'He seems to prefer building things himself, though recent evidence is mixed.',
            evidenceIds: evidence.map((item) => item.id),
            importance: 0.5,
            confidence: 0.4,
          },
          {
            action: 'update',
            id: 'not-a-reflection',
            text: 'Updates something that is not there.',
            evidenceIds: evidence.map((item) => item.id),
            importance: 0.5,
            confidence: 0.5,
          },
          {
            action: 'add',
            text: '  he seems to prefer BUILDING things himself. ',
            evidenceIds: evidence.map((item) => item.id),
            importance: 0.5,
            confidence: 0.5,
          },
        ],
      }),
    ];

    const report = await reflector.reflectNow();

    expect(report.created).toBe(0);
    expect(report.updated).toBe(1);
    expect(report.buckets[0]?.rejected).toBe(2);

    const reflections = store.memories.filter((item) => item.kind === 'reflection');

    expect(reflections).toHaveLength(1);
    expect(reflections[0]).toMatchObject({ id: existing.id, importance: 0.5, confidence: 0.4 });
  });

  it('automatic pass waits for the trigger threshold, then resets the count', async () => {
    store.memories = Array.from({ length: 9 }, () => memory());

    const early = await reflector.maybeReflect();

    expect(early).toMatchObject({ ran: false, pendingCount: 9 });
    expect(early?.buckets[0]?.skippedReason).toBe('below-threshold');
    expect(prompts).toHaveLength(0);

    const tenth = memory();

    store.memories.push(tenth);
    responses = [addOperation(store.memories.slice(0, 3).map((item) => item.id))];

    const report = await reflector.maybeReflect();

    expect(report).toMatchObject({ ran: true, pendingCount: 10, created: 1 });

    // ? The reflection just created does not count toward the next trigger.
    const after = await reflector.maybeReflect();

    expect(after).toMatchObject({ ran: false, pendingCount: 0 });
    expect(prompts).toHaveLength(1);
  });

  it('bucket failure is reported, does not block other buckets, and does not retry-loop', async () => {
    const personal = Array.from({ length: 10 }, () => memory());
    const publicMemories = [
      memory({ visibility: 'public', kind: 'episode' }),
      memory({ visibility: 'public', kind: 'episode' }),
      memory({ visibility: 'public', kind: 'episode' }),
    ];

    store.memories = [...personal, ...publicMemories];
    responses = [
      'THROW',
      addOperation(
        publicMemories.map((item) => item.id),
        'A public pattern.',
      ),
    ];

    const report = await reflector.maybeReflect();

    expect(report?.buckets[0]).toMatchObject({ visibility: 'personal', created: 0, error: 'provider down' });
    expect(report?.buckets[2]).toMatchObject({ visibility: 'public', created: 1, error: null });

    // ? State advanced despite the failure: evidence stays in the pool for
    // ? the next pass, instead of retrying on every single message.
    const after = await reflector.maybeReflect();

    expect(after).toMatchObject({ ran: false, pendingCount: 0 });
    expect(prompts).toHaveLength(2);

    responses = ['THROW', '{"operations":[]}'];

    const forced = await reflector.reflectNow();

    expect(forced.buckets[0]?.error).toBe('provider down');
  });

  it('retries once when the model answer does not parse', async () => {
    const evidence = [memory(), memory(), memory()];

    store.memories = evidence;
    responses = [
      ' For delete, use the id.',
      JSON.stringify({
        operations: [
          {
            action: 'add',
            text: 'Bravan seems to prefer building things himself.',
            evidenceIds: evidence.map((item) => item.id),
            importance: 0.7,
            confidence: 0.6,
          },
        ],
      }),
    ];

    const report = await reflector.reflectNow();

    expect(report.created).toBe(1);
    expect(prompts).toHaveLength(2);
  });
});
