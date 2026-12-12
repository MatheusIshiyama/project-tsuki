import { randomUUID } from 'node:crypto';

import * as lancedb from '@lancedb/lancedb';
import { z } from 'zod';

import { logger } from '@/core/logger';

import type { LanceMemoryStoreOptions } from '@/memory/long-term/types';
import type { LongTermMemory, MemoryMatch, MemorySearchOptions, MemoryStore, NewMemory } from '@/memory/types';
import type { EmbeddingProvider } from '@/providers/embedding/types';
import type { Connection, Table } from '@lancedb/lancedb';

const TABLE_NAME = 'memories';

const rowSchema = z.object({
  id: z.string(),
  text: z.string(),
  kind: z.enum(['fact', 'episode', 'preference', 'reflection']),
  visibility: z.enum(['personal', 'live', 'public']),
  authorId: z.string(),
  importance: z.number(),
  confidence: z.number(),
  accessCount: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
  lastAccessedAt: z.string(),
  _distance: z.number(),
});

type MemoryRow = z.infer<typeof rowSchema>;

export class LanceMemoryStore implements MemoryStore {
  private directoryPath: string;
  private embedding: EmbeddingProvider;
  private connection: Connection | null = null;
  private table: Table | null = null;

  constructor(options: LanceMemoryStoreOptions) {
    this.directoryPath = options.directoryPath;
    this.embedding = options.embedding;
  }

  async add(memory: NewMemory): Promise<LongTermMemory> {
    const now = new Date();

    const { vector } = await this.embedding.embedPassage(memory.text);

    const stored: LongTermMemory = {
      id: randomUUID(),
      ...memory,
      accessCount: 0,
      createdAt: now,
      updatedAt: now,
      lastAccessedAt: null,
    };

    const row = {
      id: stored.id,
      text: stored.text,
      kind: stored.kind,
      visibility: stored.visibility,
      authorId: stored.authorId ?? '',
      importance: stored.importance,
      confidence: stored.confidence,
      accessCount: stored.accessCount,
      createdAt: stored.createdAt.toISOString(),
      updatedAt: stored.updatedAt.toISOString(),
      lastAccessedAt: '',
      vector,
    };

    const table = await this.openTable();

    if (table) {
      await table.add([row]);
    } else {
      this.table = await (await this.connect()).createTable(TABLE_NAME, [row]);
    }

    logger.debug(`Memory stored: ${stored.text}`, { tag: 'memory' });

    return stored;
  }

  async search(query: string, options: MemorySearchOptions): Promise<MemoryMatch[]> {
    const table = await this.openTable();

    if (!table) return [];

    const { vector } = await this.embedding.embedQuery(query);

    const visible = options.visibleIn.map((mode) => `'${mode}'`).join(', ');

    const rows = await table
      .vectorSearch(vector)
      .distanceType('cosine')
      .where(`visibility IN (${visible})`)
      .limit(options.limit * 4)
      .toArray();

    const matches = rows
      .map((row) => rowSchema.parse(row))
      .map((row) => ({ memory: this.toMemory(row), score: this.score(row) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, options.limit);

    await this.registerAccess(table, matches);

    return matches;
  }

  private score(row: MemoryRow): number {
    const similarity = 1 - row._distance;

    const recency = this.recency(row.lastAccessedAt || row.createdAt);

    return similarity + row.importance * 0.2 + row.confidence * 0.1 + recency * 0.1;
  }

  private recency(isoDate: string): number {
    const ageDays = (Date.now() - new Date(isoDate).getTime()) / 86_400_000;

    return Math.exp(-ageDays / 30);
  }

  private async registerAccess(table: Table, matches: MemoryMatch[]): Promise<void> {
    const now = new Date().toISOString();

    for (const match of matches) {
      await table.update({
        where: `id = '${match.memory.id}'`,
        valuesSql: {
          accessCount: 'accessCount + 1',
          lastAccessedAt: `'${now}'`,
        },
      });
    }
  }

  private toMemory(row: MemoryRow): LongTermMemory {
    return {
      id: row.id,
      text: row.text,
      kind: row.kind,
      visibility: row.visibility,
      authorId: row.authorId || null,
      importance: row.importance,
      confidence: row.confidence,
      accessCount: row.accessCount,
      createdAt: new Date(row.createdAt),
      updatedAt: new Date(row.updatedAt),
      lastAccessedAt: row.lastAccessedAt ? new Date(row.lastAccessedAt) : null,
    };
  }

  private async connect(): Promise<Connection> {
    if (!this.connection) this.connection = await lancedb.connect(this.directoryPath);

    return this.connection;
  }

  private async openTable(): Promise<Table | null> {
    if (this.table) return this.table;

    const connection = await this.connect();

    for await (const name of connection.listTables()) {
      if (name === TABLE_NAME) {
        this.table = await connection.openTable(TABLE_NAME);

        return this.table;
      }
    }

    return null;
  }
}
