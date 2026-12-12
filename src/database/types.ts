import type { Mode } from '@/core/types';
import type * as schema from '@/database/schema';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';

export type TsukiDatabase = BetterSQLite3Database<typeof schema>;

export interface DatabaseOptions {
  filePath: string;
  migrationsPath: string;
}

export interface OpenDatabase {
  db: TsukiDatabase;

  close: () => void;
}

export interface ChannelConfig {
  surface: string;
  guildId: string;
  channelId: string;
  mode: Mode;
  createdAt: string;
  updatedAt: string;
}

export interface SetChannelConfig {
  surface: string;
  guildId: string;
  channelId: string;
  mode: Mode;
}
