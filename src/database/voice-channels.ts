import { and, eq } from 'drizzle-orm';

import { voiceChannels } from '@/database/schema/voice-channels';

import type { SetVoiceChannelRegistration, TsukiDatabase, VoiceChannelRegistration } from '@/database/types';

export class VoiceChannelRepository {
  private readonly db: TsukiDatabase;

  constructor(db: TsukiDatabase) {
    this.db = db;
  }

  list(surface: string, guildId: string): VoiceChannelRegistration[] {
    return this.db
      .select()
      .from(voiceChannels)
      .where(and(eq(voiceChannels.surface, surface), eq(voiceChannels.guildId, guildId)))
      .all();
  }

  get(surface: string, voiceChannelId: string): VoiceChannelRegistration | undefined {
    return this.db
      .select()
      .from(voiceChannels)
      .where(and(eq(voiceChannels.surface, surface), eq(voiceChannels.voiceChannelId, voiceChannelId)))
      .get();
  }

  // ? Registering the same voice channel again moves the answer channel
  // ? to wherever the command ran this time. One row per voice channel,
  // ? enforced by the primary key.
  set(input: SetVoiceChannelRegistration): VoiceChannelRegistration {
    const now = new Date().toISOString();

    const rows = this.db
      .insert(voiceChannels)
      .values({ ...input, createdAt: now, updatedAt: now })
      .onConflictDoUpdate({
        target: [voiceChannels.surface, voiceChannels.voiceChannelId],
        set: { guildId: input.guildId, textChannelId: input.textChannelId, updatedAt: now },
      })
      .returning()
      .all();

    const row = rows[0];

    if (!row) throw new Error('Failed to save voice channel registration');

    return row;
  }

  remove(surface: string, voiceChannelId: string): boolean {
    const rows = this.db
      .delete(voiceChannels)
      .where(and(eq(voiceChannels.surface, surface), eq(voiceChannels.voiceChannelId, voiceChannelId)))
      .returning()
      .all();

    return rows.length > 0;
  }

  removeGuild(surface: string, guildId: string): void {
    this.db
      .delete(voiceChannels)
      .where(and(eq(voiceChannels.surface, surface), eq(voiceChannels.guildId, guildId)))
      .run();
  }
}
