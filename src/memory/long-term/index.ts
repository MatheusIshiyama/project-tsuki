import { randomUUID } from 'node:crypto';

import * as lancedb from '@lancedb/lancedb';

import { logger } from '@/core/logger';
import { MEMORIES_TABLE, MEMORY_COLUMNS, memoryRowSchema, searchMemoryRowSchema, tableVectorDimensions } from '@/memory/long-term/table';

import type { LanceMemoryStoreOptions, MemoryRow, SearchMemoryRow } from '@/memory/long-term/types';
import type {
  LongTermMemory,
  MemoryListOptions,
  MemoryMatch,
  MemorySearchOptions,
  MemoryStore,
  MemoryUpdate,
  NewMemory,
} from '@/memory/types';
import type { EmbeddingProvider } from '@/providers/embedding/types';
import type { Connection, Table } from '@lancedb/lancedb';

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
      this.table = await (await this.connect()).createTable(MEMORIES_TABLE, [row]);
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
      .map((row) => searchMemoryRowSchema.parse(row))
      .map((row) => ({ memory: this.toMemory(row), similarity: 1 - row._distance, score: this.score(row) }))
      .filter((match) => options.minSimilarity === undefined || match.similarity >= options.minSimilarity)
      .sort((a, b) => b.score - a.score)
      .slice(0, options.limit);

    if (options.registerAccess !== false) {
      await this.markAccessed(matches.map((match) => match.memory.id));
    }

    return matches;
  }

  async list(options: MemoryListOptions = {}): Promise<LongTermMemory[]> {
    const table = await this.openTable();

    if (!table) return [];

    const conditions: string[] = [];

    if (options.visibility) conditions.push(`visibility = '${options.visibility}'`);
    if (options.kind) conditions.push(`kind = '${options.kind}'`);

    let query = table
      .query()
      .select(MEMORY_COLUMNS)
      .limit(options.limit ?? 10_000);

    if (conditions.length) query = query.where(conditions.join(' AND '));

    const rows = await query.toArray();

    return rows.map((row) => this.toMemory(memoryRowSchema.parse(row))).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  async markAccessed(ids: string[]): Promise<void> {
    if (!ids.length) return;

    const table = await this.openTable();

    if (!table) return;

    const now = new Date().toISOString();

    for (const id of ids) {
      await table.update({
        where: `id = '${id}'`,
        valuesSql: {
          accessCount: 'accessCount + 1',
          lastAccessedAt: `'${now}'`,
        },
      });
    }
  }

  async update(id: string, update: MemoryUpdate): Promise<void> {
    const table = await this.openTable();

    if (!table) return;

    const values: Record<string, string | number | number[]> = {
      updatedAt: new Date().toISOString(),
    };

    if (update.text !== undefined) {
      values.text = update.text;
      values.vector = (await this.embedding.embedPassage(update.text)).vector;
    }

    if (update.kind !== undefined) values.kind = update.kind;
    if (update.importance !== undefined) values.importance = update.importance;
    if (update.confidence !== undefined) values.confidence = update.confidence;

    await table.update({ where: `id = '${id}'`, values });

    logger.debug(`Memory updated: ${id}`, { tag: 'memory' });
  }

  async remove(id: string): Promise<void> {
    const table = await this.openTable();

    if (!table) return;

    await table.delete(`id = '${id}'`);

    logger.debug(`Memory removed: ${id}`, { tag: 'memory' });
  }

  private score(row: SearchMemoryRow): number {
    const similarity = 1 - row._distance;

    const recency = this.recency(row.updatedAt);
    const reinforcement = Math.min(row.accessCount, 20) / 20;

    return similarity + row.importance * 0.03 + row.confidence * 0.015 + recency * 0.015 + reinforcement * 0.015;
  }

  private recency(isoDate: string): number {
    const ageDays = (Date.now() - new Date(isoDate).getTime()) / 86_400_000;

    return Math.exp(-ageDays / 30);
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
      if (name === MEMORIES_TABLE) {
        const table = await connection.openTable(MEMORIES_TABLE);

        // ! Fail loud on a dimension mismatch, before any read or write.
        // ! Searching would error per message, and adding would silently
        // ! truncate the new vector to the old size and corrupt the memory.
        const dimensions = await tableVectorDimensions(table);

        if (dimensions !== this.embedding.dimensions) {
          throw new Error(
            `Memories table holds ${dimensions} dimension vectors, but the embedding model produces ` +
              `${this.embedding.dimensions}. Stop the bot and run pnpm memory:reembed to re-embed memories from their text.`,
          );
        }

        this.table = table;

        return this.table;
      }
    }

    return null;
  }
}
