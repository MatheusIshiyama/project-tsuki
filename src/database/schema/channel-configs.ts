import { sql } from 'drizzle-orm';
import { check, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const channelConfigs = sqliteTable(
  'channel_configs',
  {
    surface: text('surface').notNull(),
    guildId: text('guild_id').notNull(),
    channelId: text('channel_id').notNull(),
    mode: text('mode', { enum: ['personal', 'live', 'public'] }).notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.surface, table.channelId] }),
    check('channel_configs_mode_check', sql`${table.mode} IN ('personal', 'live', 'public')`),
  ],
);
