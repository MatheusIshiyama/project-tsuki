import { access, rename } from 'node:fs/promises';
import { join } from 'node:path';

import * as lancedb from '@lancedb/lancedb';

import { logger } from '@/core/logger';
import {
  MEMORIES_BACKUP_TABLE,
  MEMORIES_NEXT_TABLE,
  MEMORIES_TABLE,
  MEMORY_COLUMNS,
  memoryRowSchema,
  tableVectorDimensions,
} from '@/memory/long-term/table';

import type { ReembedMemoriesOptions, ReembedReport } from '@/memory/long-term/types';
import type { Connection } from '@lancedb/lancedb';

// ? Re-embeds every stored memory from its text with the current embedding
// ? model and swaps the table. Text is the source of truth, vectors are
// ? model specific, so this is the only safe way across a model change.
//
// ? The old table is never touched until the new one is built and verified
// ? beside it, and it survives the swap as memories_backup. LanceDB
// ? embedded has no renameTable, so the swap renames the table directories
// ? with the connection closed. Every interruption point is recoverable by
// ? running this again: a leftover memories_next beside a live memories is
// ? discarded and rebuilt, and a missing memories beside memories_next and
// ? memories_backup means the swap was interrupted halfway and is finished.
//
// ? Run it with the bot stopped. Two processes writing the same LanceDB
// ? directory is outside what this guards against.
export async function reembedMemories(options: ReembedMemoriesOptions): Promise<ReembedReport> {
  const { directoryPath, embedding } = options;

  const toDimensions = embedding.dimensions;

  let connection = await lancedb.connect(directoryPath);

  try {
    const tables = await connection.tableNames();

    const hasMemories = tables.includes(MEMORIES_TABLE);
    const hasNext = tables.includes(MEMORIES_NEXT_TABLE);
    const hasBackup = tables.includes(MEMORIES_BACKUP_TABLE);

    if (!hasMemories && hasNext && hasBackup) {
      connection.close();

      await rename(tableDirectory(directoryPath, MEMORIES_NEXT_TABLE), tableDirectory(directoryPath, MEMORIES_TABLE));

      connection = await lancedb.connect(directoryPath);

      const recovered = await verifyTable(connection, MEMORIES_TABLE, toDimensions);

      logger.warn('Finished an interrupted memory table swap', { tag: 'memory' });

      return {
        status: 'recovered-swap',
        memories: recovered,
        fromDimensions: null,
        toDimensions,
        backupTable: MEMORIES_BACKUP_TABLE,
      };
    }

    if (!hasMemories) {
      return { status: 'no-table', memories: 0, fromDimensions: null, toDimensions, backupTable: null };
    }

    const table = await connection.openTable(MEMORIES_TABLE);

    const fromDimensions = await tableVectorDimensions(table);

    if (fromDimensions === toDimensions && !options.force) {
      if (hasNext) await connection.dropTable(MEMORIES_NEXT_TABLE);

      return {
        status: 'already-current',
        memories: await table.countRows(),
        fromDimensions,
        toDimensions,
        backupTable: hasBackup ? MEMORIES_BACKUP_TABLE : null,
      };
    }

    if (hasBackup) {
      throw new Error(
        `Table ${MEMORIES_BACKUP_TABLE} already exists, so a previous migration backup was never cleaned up. ` +
          'Inspect it, then delete or move it before re-embedding again. Nothing was changed.',
      );
    }

    if (hasNext) await connection.dropTable(MEMORIES_NEXT_TABLE);

    const count = await table.countRows();

    if (count === 0) {
      await connection.dropTable(MEMORIES_TABLE);

      return { status: 'empty-table-removed', memories: 0, fromDimensions, toDimensions, backupTable: null };
    }

    const rows = (await table.query().select(MEMORY_COLUMNS).limit(count).toArray()).map((row) => memoryRowSchema.parse(row));

    if (rows.length !== count) {
      throw new Error(`Expected ${count} memories, read ${rows.length}. Nothing was changed.`);
    }

    const ids = new Set(rows.map((row) => row.id));

    if (ids.size !== rows.length) {
      throw new Error('Memories table has duplicate ids. Refusing to migrate until that is understood. Nothing was changed.');
    }

    logger.info(`Re-embedding ${count} memories from ${fromDimensions} to ${toDimensions} dimensions`, { tag: 'memory' });

    const migrated = [];

    for (const row of rows) {
      const { vector } = await embedding.embedPassage(row.text);

      if (vector.length !== toDimensions || vector.some((value) => !Number.isFinite(value))) {
        throw new Error(`Embedding for memory ${row.id} is not a valid ${toDimensions} dimension vector. Nothing was changed.`);
      }

      migrated.push({ ...row, vector });
    }

    const next = await connection.createTable(MEMORIES_NEXT_TABLE, migrated);

    const nextCount = await next.countRows();
    const nextDimensions = await tableVectorDimensions(next);
    const nextIds = new Set(
      (await next.query().select(['id']).limit(count).toArray()).map((row) => memoryRowSchema.pick({ id: true }).parse(row).id),
    );

    const verified =
      nextCount === count && nextDimensions === toDimensions && nextIds.size === ids.size && [...ids].every((id) => nextIds.has(id));

    if (!verified) {
      await connection.dropTable(MEMORIES_NEXT_TABLE);

      throw new Error('New memories table failed verification and was discarded. The old table was not touched.');
    }

    // ? Check the on-disk layout before touching anything. If a future
    // ? LanceDB changes it, this stops here with the old table still live.
    await access(tableDirectory(directoryPath, MEMORIES_TABLE));
    await access(tableDirectory(directoryPath, MEMORIES_NEXT_TABLE));

    connection.close();

    await rename(tableDirectory(directoryPath, MEMORIES_TABLE), tableDirectory(directoryPath, MEMORIES_BACKUP_TABLE));

    try {
      await rename(tableDirectory(directoryPath, MEMORIES_NEXT_TABLE), tableDirectory(directoryPath, MEMORIES_TABLE));
    } catch (error) {
      // ! Put the old table back so the bot keeps working, then fail loudly.
      await rename(tableDirectory(directoryPath, MEMORIES_BACKUP_TABLE), tableDirectory(directoryPath, MEMORIES_TABLE)).catch(
        () => undefined,
      );

      throw error;
    }

    connection = await lancedb.connect(directoryPath);

    const swapped = await verifyTable(connection, MEMORIES_TABLE, toDimensions);

    if (swapped !== count) {
      throw new Error(
        `Swapped memories table has ${swapped} rows, expected ${count}. ` + `The old table is preserved as ${MEMORIES_BACKUP_TABLE}.`,
      );
    }

    logger.success(`Memories re-embedded: ${count} rows, old table kept as ${MEMORIES_BACKUP_TABLE}`, { tag: 'memory' });

    return { status: 'migrated', memories: count, fromDimensions, toDimensions, backupTable: MEMORIES_BACKUP_TABLE };
  } finally {
    connection.close();
  }
}

function tableDirectory(directoryPath: string, tableName: string): string {
  return join(directoryPath, `${tableName}.lance`);
}

async function verifyTable(connection: Connection, tableName: string, dimensions: number): Promise<number> {
  const table = await connection.openTable(tableName);

  const actual = await tableVectorDimensions(table);

  if (actual !== dimensions) {
    throw new Error(`Table ${tableName} has ${actual} dimension vectors, expected ${dimensions}.`);
  }

  return table.countRows();
}
