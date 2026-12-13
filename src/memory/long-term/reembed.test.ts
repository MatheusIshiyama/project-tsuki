import { mkdtemp, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import * as lancedb from '@lancedb/lancedb';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { LanceMemoryStore } from '@/memory/long-term';
import { reembedMemories } from '@/memory/long-term/reembed';
import {
  MEMORIES_BACKUP_TABLE,
  MEMORIES_NEXT_TABLE,
  MEMORIES_TABLE,
  MEMORY_COLUMNS,
  memoryRowSchema,
  tableVectorDimensions,
} from '@/memory/long-term/table';

import type { MemoryRow } from '@/memory/long-term/types';
import type { EmbeddingProvider, EmbeddingResult } from '@/providers/embedding/types';

class FakeEmbeddingProvider implements EmbeddingProvider {
  name = 'fake';
  dimensions: number;

  constructor(dimensions: number) {
    this.dimensions = dimensions;
  }

  async embedPassage(text: string): Promise<EmbeddingResult> {
    return { vector: this.vector(text), latencyMs: 0 };
  }

  async embedQuery(text: string): Promise<EmbeddingResult> {
    return { vector: this.vector(text), latencyMs: 0 };
  }

  private vector(text: string): number[] {
    return Array.from({ length: this.dimensions }, (_, index) => ((text.length + index) % 7) / 7);
  }
}

// ? A type alias, not an interface: LanceDB createTable wants an index
// ? signature, and only object type aliases get one implicitly.
type SeedRow = {
  id: string;
  text: string;
  kind: MemoryRow['kind'];
  visibility: MemoryRow['visibility'];
  authorId: string;
  importance: number;
  confidence: number;
  accessCount: number;
  createdAt: string;
  updatedAt: string;
  lastAccessedAt: string;
  vector: number[];
};

function seedRows(dimensions: number): SeedRow[] {
  const base = {
    authorId: 'owner-1',
    importance: 0.8,
    confidence: 0.9,
    accessCount: 3,
    createdAt: '2026-12-12T00:00:00.000Z',
    updatedAt: '2026-12-13T00:00:00.000Z',
    lastAccessedAt: '2026-12-13T01:00:00.000Z',
    vector: Array.from({ length: dimensions }, () => 0.5),
  };

  return [
    { ...base, id: 'a', text: 'Bravan prefers working at night.', kind: 'preference', visibility: 'personal' },
    {
      ...base,
      id: 'b',
      text: 'Bravan lives in Brazil.',
      kind: 'fact',
      visibility: 'personal',
      authorId: '',
      accessCount: 0,
      lastAccessedAt: '',
    },
    { ...base, id: 'c', text: 'A reflection about memory.', kind: 'reflection', visibility: 'live' },
  ];
}

describe('reembedMemories', () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'tsuki-reembed-'));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  async function seed(dimensions: number): Promise<void> {
    const connection = await lancedb.connect(directory);

    await connection.createTable(MEMORIES_TABLE, seedRows(dimensions));

    connection.close();
  }

  async function readRows(tableName: string): Promise<MemoryRow[]> {
    const connection = await lancedb.connect(directory);

    const table = await connection.openTable(tableName);

    const rows = (await table.query().select(MEMORY_COLUMNS).limit(100).toArray()).map((row) => memoryRowSchema.parse(row));

    connection.close();

    return rows.sort((a, b) => a.id.localeCompare(b.id));
  }

  it('migrates every field, keeps the old table as backup and is idempotent', async () => {
    await seed(4);

    const embedding = new FakeEmbeddingProvider(6);

    const report = await reembedMemories({ directoryPath: directory, embedding });

    expect(report).toEqual({ status: 'migrated', memories: 3, fromDimensions: 4, toDimensions: 6, backupTable: MEMORIES_BACKUP_TABLE });

    const expected = seedRows(4).map(({ vector: _vector, ...row }) => row);

    expect(await readRows(MEMORIES_TABLE)).toEqual(expected);
    expect(await readRows(MEMORIES_BACKUP_TABLE)).toEqual(expected);

    const connection = await lancedb.connect(directory);

    expect(await tableVectorDimensions(await connection.openTable(MEMORIES_TABLE))).toBe(6);
    expect(await tableVectorDimensions(await connection.openTable(MEMORIES_BACKUP_TABLE))).toBe(4);
    expect(await connection.tableNames()).not.toContain(MEMORIES_NEXT_TABLE);

    connection.close();

    const again = await reembedMemories({ directoryPath: directory, embedding });

    expect(again.status).toBe('already-current');
    expect(again.memories).toBe(3);
    expect(await readRows(MEMORIES_TABLE)).toEqual(expected);
  });

  it('re-embeds at the same size only when forced', async () => {
    await seed(6);

    const embedding = new FakeEmbeddingProvider(6);

    const skipped = await reembedMemories({ directoryPath: directory, embedding });

    expect(skipped.status).toBe('already-current');

    const forced = await reembedMemories({ directoryPath: directory, embedding, force: true });

    expect(forced.status).toBe('migrated');
    expect(forced.fromDimensions).toBe(6);
    expect(await readRows(MEMORIES_TABLE)).toHaveLength(3);
    expect(await readRows(MEMORIES_BACKUP_TABLE)).toHaveLength(3);
  });

  it('does nothing on a fresh install without a table', async () => {
    const report = await reembedMemories({ directoryPath: directory, embedding: new FakeEmbeddingProvider(6) });

    expect(report.status).toBe('no-table');
    expect(report.memories).toBe(0);
  });

  it('removes an empty old table so the store recreates it at the new size', async () => {
    const connection = await lancedb.connect(directory);

    const table = await connection.createTable(MEMORIES_TABLE, seedRows(4));

    await table.delete('true');

    connection.close();

    const report = await reembedMemories({ directoryPath: directory, embedding: new FakeEmbeddingProvider(6) });

    expect(report.status).toBe('empty-table-removed');

    const store = new LanceMemoryStore({ directoryPath: directory, embedding: new FakeEmbeddingProvider(6) });

    await store.add({ text: 'New memory.', kind: 'fact', visibility: 'personal', authorId: null, importance: 0.5, confidence: 0.5 });

    expect(await store.list()).toHaveLength(1);
  });

  it('refuses when a previous backup still exists and changes nothing', async () => {
    await seed(4);

    const connection = await lancedb.connect(directory);

    await connection.createTable(MEMORIES_BACKUP_TABLE, seedRows(4));

    connection.close();

    await expect(reembedMemories({ directoryPath: directory, embedding: new FakeEmbeddingProvider(6) })).rejects.toThrow(
      MEMORIES_BACKUP_TABLE,
    );

    expect(await readRows(MEMORIES_TABLE)).toHaveLength(3);
  });

  it('discards a leftover staging table from an interrupted run', async () => {
    await seed(4);

    const connection = await lancedb.connect(directory);

    await connection.createTable(MEMORIES_NEXT_TABLE, seedRows(6).slice(0, 1));

    connection.close();

    const report = await reembedMemories({ directoryPath: directory, embedding: new FakeEmbeddingProvider(6) });

    expect(report.status).toBe('migrated');
    expect(await readRows(MEMORIES_TABLE)).toHaveLength(3);
  });

  it('finishes a swap interrupted between the two renames', async () => {
    await seed(4);

    const connection = await lancedb.connect(directory);

    await connection.createTable(MEMORIES_NEXT_TABLE, seedRows(6));

    connection.close();

    await rename(join(directory, `${MEMORIES_TABLE}.lance`), join(directory, `${MEMORIES_BACKUP_TABLE}.lance`));

    const report = await reembedMemories({ directoryPath: directory, embedding: new FakeEmbeddingProvider(6) });

    expect(report.status).toBe('recovered-swap');
    expect(report.memories).toBe(3);
    expect(await readRows(MEMORIES_TABLE)).toHaveLength(3);
    expect(await readRows(MEMORIES_BACKUP_TABLE)).toHaveLength(3);
  });

  it('leaves the old table live when embedding fails halfway', async () => {
    await seed(4);

    const failing: EmbeddingProvider = {
      name: 'failing',
      dimensions: 6,
      embedPassage: async (text: string) => {
        if (text.includes('lives')) throw new Error('model exploded');

        return { vector: Array.from({ length: 6 }, () => 0.1), latencyMs: 0 };
      },
      embedQuery: async () => ({ vector: Array.from({ length: 6 }, () => 0.1), latencyMs: 0 }),
    };

    await expect(reembedMemories({ directoryPath: directory, embedding: failing })).rejects.toThrow('model exploded');

    expect(await readRows(MEMORIES_TABLE)).toHaveLength(3);

    const connection = await lancedb.connect(directory);

    expect(await connection.tableNames()).toEqual([MEMORIES_TABLE]);

    connection.close();
  });
});

describe('LanceMemoryStore dimension guard', () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'tsuki-guard-'));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('fails loud instead of searching or truncating across a model change', async () => {
    const connection = await lancedb.connect(directory);

    await connection.createTable(MEMORIES_TABLE, seedRows(4));

    connection.close();

    const store = new LanceMemoryStore({ directoryPath: directory, embedding: new FakeEmbeddingProvider(6) });

    await expect(store.search('where do I live?', { limit: 5, visibleIn: ['personal'] })).rejects.toThrow('pnpm memory:reembed');
    await expect(
      store.add({ text: 'New memory.', kind: 'fact', visibility: 'personal', authorId: null, importance: 0.5, confidence: 0.5 }),
    ).rejects.toThrow('pnpm memory:reembed');
    await expect(store.list()).rejects.toThrow('pnpm memory:reembed');
  });
});
