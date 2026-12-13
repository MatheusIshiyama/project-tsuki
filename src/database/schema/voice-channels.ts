import { primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// ? Voice channels the owner explicitly registered for auto-join, in any
// ? guild. This is an allowlist he controls with /config voice, separate
// ? from channel_configs: registering a voice channel grants no mode and
// ? changes no memory visibility. The text channel stored beside it is
// ? where she answers when she follows him into that voice channel.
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
