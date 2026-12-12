import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

import * as schema from '@/database/schema';

import type { DatabaseOptions, OpenDatabase } from '@/database/types';

export function openDatabase(options: DatabaseOptions): OpenDatabase {
  mkdirSync(dirname(options.filePath), { recursive: true });

  const sqlite = new Database(options.filePath);

  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  sqlite.pragma('synchronous = NORMAL');

  const db = drizzle(sqlite, { schema });

  migrate(db, { migrationsFolder: options.migrationsPath });

  return {
    db,
    close: () => sqlite.close(),
  };
}
