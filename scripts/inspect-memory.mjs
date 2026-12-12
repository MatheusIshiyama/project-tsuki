import * as lancedb from '@lancedb/lancedb';

const db = await lancedb.connect('runtime/memory/long-term');
const table = await db.openTable('memories');

const rows = await table
  .query()
  .select([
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
  ])
  .limit(100)
  .toArray();

console.log(JSON.stringify(rows, null, 2));
