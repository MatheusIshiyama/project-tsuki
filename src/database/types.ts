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

export interface Workspace {
  surface: string;
  guildId: string;
  mainChannelId: string;
  topicsChannelId: string | null;
  auditChannelId: string | null;
  createdAt: string;
  updatedAt: string;
}

// ? Optional: omitting keeps the saved value, null clears it.
export interface SetWorkspace {
  surface: string;
  guildId: string;
  mainChannelId: string;
  topicsChannelId?: string | null;
  auditChannelId?: string | null;
}

export type WorkspaceChannelKind = 'project' | 'area' | 'log';

export type WorkspaceStatus = 'active' | 'archived';

export type WorkspaceCreatedBy = 'owner' | 'character';

export interface WorkspaceChannel {
  surface: string;
  guildId: string;
  channelId: string;
  kind: WorkspaceChannelKind;
  purpose: string;
  status: WorkspaceStatus;
  createdBy: WorkspaceCreatedBy;
  createdAt: string;
  updatedAt: string;
}

export interface SetWorkspaceChannel {
  surface: string;
  guildId: string;
  channelId: string;
  kind: WorkspaceChannelKind;
  purpose: string;
  status?: WorkspaceStatus;
  createdBy: WorkspaceCreatedBy;
}

export interface WorkspaceThread {
  surface: string;
  threadId: string;
  parentChannelId: string;
  purpose: string;
  status: WorkspaceStatus;
  summary: string | null;
  createdAt: string;
  updatedAt: string;
}

// ? Optional: omitting keeps the saved summary, null clears it.
export interface SetWorkspaceThread {
  surface: string;
  threadId: string;
  parentChannelId: string;
  purpose: string;
  status?: WorkspaceStatus;
  summary?: string | null;
}

export interface VoiceChannelRegistration {
  surface: string;
  guildId: string;
  voiceChannelId: string;
  textChannelId: string;
  createdAt: string;
  updatedAt: string;
}

export interface SetVoiceChannelRegistration {
  surface: string;
  guildId: string;
  voiceChannelId: string;
  textChannelId: string;
}
