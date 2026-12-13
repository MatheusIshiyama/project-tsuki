import { z } from 'zod';

import type { Table } from '@lancedb/lancedb';

export const MEMORIES_TABLE = 'memories';

// ? Migration staging and the pre-migration table kept after a swap. The
// ? backup stays until the owner deletes it on purpose, never automatically.
export const MEMORIES_NEXT_TABLE = 'memories_next';
export const MEMORIES_BACKUP_TABLE = 'memories_backup';

export const MEMORY_COLUMNS = [
  'id',
  'text',
  'kind',
  'visibility',
  'authorId',
  'importance',
  'confidence',
  'accessCount',
  'createdAt',
  'updatedAt',
  'lastAccessedAt',
];

export const memoryRowSchema = z.object({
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
});

// ? Vector search rows carry the distance; plain list rows do not.
export const searchMemoryRowSchema = memoryRowSchema.extend({
  _distance: z.number(),
});

// ? The vector column is a fixed size list in the Arrow schema. Read its
// ? size structurally, so apache-arrow stays a transitive dependency of
// ? LanceDB instead of becoming a direct one just for this check.
export async function tableVectorDimensions(table: Table): Promise<number> {
  const schema = await table.schema();

  const field = schema.fields.find((candidate) => candidate.name === 'vector');

  if (!field) throw new Error('Memories table has no vector column. Refusing to guess its embedding dimensions.');

  const type: unknown = field.type;

  if (typeof type === 'object' && type !== null && 'listSize' in type && typeof type.listSize === 'number') {
    return type.listSize;
  }

  throw new Error('Memories table vector column is not a fixed size list. Refusing to guess its embedding dimensions.');
}
