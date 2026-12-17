import { primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// ? Owner-registered auto-join allowlist. Registering grants no mode
// ? and changes no memory visibility; the text channel is the answer.
export const voiceChannels = sqliteTable(
  'voice_channels',
  {
    surface: text('surface').notNull(),
    guildId: text('guild_id').notNull(),
    voiceChannelId: text('voice_channel_id').notNull(),
    textChannelId: text('text_channel_id').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.surface, table.voiceChannelId] })],
);
