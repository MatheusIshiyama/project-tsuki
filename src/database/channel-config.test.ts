import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase } from '@/database';
import { ChannelConfigRepository } from '@/database/channel-configs';

import type { OpenDatabase } from '@/database/types';

describe('ChannelConfigRepository', () => {
  let directory: string;
  let database: OpenDatabase;
  let repository: ChannelConfigRepository;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'tsuki-db-'));

    database = openDatabase({
      filePath: join(directory, 'tsuki.db'),
      migrationsPath: join(process.cwd(), 'drizzle'),
    });

    repository = new ChannelConfigRepository(database.db);
  });

  afterEach(async () => {
    database.close();

    await rm(directory, { recursive: true, force: true });
  });

  it('sets, updates and removes channel modes', () => {
    repository.set({ surface: 'discord', guildId: '1', channelId: '10', mode: 'personal' });
    repository.set({ surface: 'discord', guildId: '1', channelId: '10', mode: 'public' });

    const configs = repository.list('discord');

    expect(configs).toHaveLength(1);
    expect(configs[0]?.mode).toBe('public');

    repository.remove('discord', '10');

    expect(repository.list('discord')).toEqual([]);
  });

  it('prunes only the removed guild', () => {
    repository.set({ surface: 'discord', guildId: '1', channelId: '10', mode: 'personal' });
    repository.set({ surface: 'discord', guildId: '2', channelId: '20', mode: 'public' });

    repository.removeGuild('discord', '1');

    expect(repository.list('discord').map((config) => config.channelId)).toEqual(['20']);
  });

  it('rejects invalid modes at the database level', () => {
    expect(() =>
      database.db.run(
        sql`INSERT INTO channel_configs (surface, guild_id, channel_id, mode, created_at, updated_at) VALUES ('discord', '1', '10', 'admin', 'now', 'now')`,
      ),
    ).toThrow();
  });
});
