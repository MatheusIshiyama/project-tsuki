import { and, eq } from 'drizzle-orm';

import { channelConfigs } from '@/database/schema/channel-configs';

import type { ChannelConfig, SetChannelConfig, TsukiDatabase } from '@/database/types';

export class ChannelConfigRepository {
  private readonly db: TsukiDatabase;

  constructor(db: TsukiDatabase) {
    this.db = db;
  }

  list(surface: string): ChannelConfig[] {
    return this.db.select().from(channelConfigs).where(eq(channelConfigs.surface, surface)).all();
  }

  set(input: SetChannelConfig): ChannelConfig {
    const now = new Date().toISOString();

    const rows = this.db
      .insert(channelConfigs)
      .values({ ...input, createdAt: now, updatedAt: now })
      .onConflictDoUpdate({
        target: [channelConfigs.surface, channelConfigs.channelId],
        set: { guildId: input.guildId, mode: input.mode, updatedAt: now },
      })
      .returning()
      .all();

    const row = rows[0];

    if (!row) throw new Error('Failed to save channel config');

    return row;
  }

  remove(surface: string, channelId: string): void {
    this.db
      .delete(channelConfigs)
      .where(and(eq(channelConfigs.surface, surface), eq(channelConfigs.channelId, channelId)))
      .run();
  }

  removeGuild(surface: string, guildId: string): void {
    this.db
      .delete(channelConfigs)
      .where(and(eq(channelConfigs.surface, surface), eq(channelConfigs.guildId, guildId)))
      .run();
  }
}
