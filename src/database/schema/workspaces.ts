import { sql } from 'drizzle-orm';
import { check, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// ? channel_configs owns mode, the security boundary. These tables own
// ? meaning: where the private workspace is and what its channels and
// ? threads are for. A bookkeeping bug here can never change memory
// ? visibility, because nothing here is read for mode.

export const workspaces = sqliteTable(
  'workspaces',
  {
    surface: text('surface').notNull(),
    guildId: text('guild_id').notNull(),
    mainChannelId: text('main_channel_id').notNull(),
    topicsChannelId: text('topics_channel_id'),
    auditChannelId: text('audit_channel_id'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.surface, table.guildId] })],
);

export const workspaceChannels = sqliteTable(
  'workspace_channels',
  {
    surface: text('surface').notNull(),
    guildId: text('guild_id').notNull(),
    channelId: text('channel_id').notNull(),
    kind: text('kind', { enum: ['project', 'area', 'log'] }).notNull(),
    purpose: text('purpose').notNull(),
    status: text('status', { enum: ['active', 'archived'] }).notNull(),
    createdBy: text('created_by', { enum: ['owner', 'character'] }).notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.surface, table.channelId] }),
    check('workspace_channels_kind_check', sql`${table.kind} IN ('project', 'area', 'log')`),
    check('workspace_channels_status_check', sql`${table.status} IN ('active', 'archived')`),
    check('workspace_channels_created_by_check', sql`${table.createdBy} IN ('owner', 'character')`),
  ],
);

export const workspaceThreads = sqliteTable(
  'workspace_threads',
  {
    surface: text('surface').notNull(),
    threadId: text('thread_id').notNull(),
    parentChannelId: text('parent_channel_id').notNull(),
    purpose: text('purpose').notNull(),
    status: text('status', { enum: ['active', 'archived'] }).notNull(),
    summary: text('summary'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.surface, table.threadId] }),
    check('workspace_threads_status_check', sql`${table.status} IN ('active', 'archived')`),
  ],
);
