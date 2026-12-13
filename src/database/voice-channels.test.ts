import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase } from '@/database';
import { VoiceChannelRepository } from '@/database/voice-channels';

import type { OpenDatabase } from '@/database/types';

describe('VoiceChannelRepository', () => {
  let directory: string;
  let database: OpenDatabase;
  let repository: VoiceChannelRepository;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'tsuki-db-'));

    database = openDatabase({
      filePath: join(directory, 'tsuki.db'),
      migrationsPath: join(process.cwd(), 'drizzle'),
    });

    repository = new VoiceChannelRepository(database.db);
  });

  afterEach(async () => {
    database.close();

    await rm(directory, { recursive: true, force: true });
  });

  it('registers, reads back and lists by guild', () => {
    repository.set({ surface: 'discord', guildId: '1', voiceChannelId: '10', textChannelId: '11' });
    repository.set({ surface: 'discord', guildId: '2', voiceChannelId: '20', textChannelId: '21' });

    expect(repository.get('discord', '10')?.textChannelId).toBe('11');
    expect(repository.list('discord', '1').map((row) => row.voiceChannelId)).toEqual(['10']);
    expect(repository.list('discord', '2').map((row) => row.voiceChannelId)).toEqual(['20']);
  });

  it('registering again moves the answer channel instead of duplicating', () => {
    repository.set({ surface: 'discord', guildId: '1', voiceChannelId: '10', textChannelId: '11' });
    repository.set({ surface: 'discord', guildId: '1', voiceChannelId: '10', textChannelId: '12' });

    const rows = repository.list('discord', '1');

    expect(rows).toHaveLength(1);
    expect(rows[0]?.textChannelId).toBe('12');
  });

  it('removes one registration and reports whether it existed', () => {
    repository.set({ surface: 'discord', guildId: '1', voiceChannelId: '10', textChannelId: '11' });

    expect(repository.remove('discord', '10')).toBe(true);
    expect(repository.remove('discord', '10')).toBe(false);
    expect(repository.get('discord', '10')).toBeUndefined();
  });

  it('prunes only the removed guild', () => {
    repository.set({ surface: 'discord', guildId: '1', voiceChannelId: '10', textChannelId: '11' });
    repository.set({ surface: 'discord', guildId: '2', voiceChannelId: '20', textChannelId: '21' });

    repository.removeGuild('discord', '1');

    expect(repository.list('discord', '1')).toEqual([]);
    expect(repository.list('discord', '2')).toHaveLength(1);
  });

  it('rejects a duplicate voice channel at the database level', () => {
    repository.set({ surface: 'discord', guildId: '1', voiceChannelId: '10', textChannelId: '11' });

    expect(() =>
      database.db.run(
        sql`INSERT INTO voice_channels (surface, guild_id, voice_channel_id, text_channel_id, created_at, updated_at) VALUES ('discord', '1', '10', '12', 'now', 'now')`,
      ),
    ).toThrow();
  });
});
