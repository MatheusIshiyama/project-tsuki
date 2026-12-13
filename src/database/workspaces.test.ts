import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openDatabase } from '@/database';
import { WorkspaceRepository } from '@/database/workspaces';

import type { OpenDatabase } from '@/database/types';

describe('WorkspaceRepository', () => {
  let directory: string;
  let database: OpenDatabase;
  let repository: WorkspaceRepository;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'tsuki-db-'));

    database = openDatabase({
      filePath: join(directory, 'tsuki.db'),
      migrationsPath: join(process.cwd(), 'drizzle'),
    });

    repository = new WorkspaceRepository(database.db);
  });

  afterEach(async () => {
    database.close();

    await rm(directory, { recursive: true, force: true });
  });

  it('sets, updates and removes a workspace', () => {
    expect(repository.get('discord', '1')).toBeUndefined();

    const saved = repository.set({ surface: 'discord', guildId: '1', mainChannelId: '10' });

    expect(saved.mainChannelId).toBe('10');
    expect(saved.topicsChannelId).toBeNull();
    expect(saved.auditChannelId).toBeNull();

    repository.set({ surface: 'discord', guildId: '1', mainChannelId: '11' });

    expect(repository.list('discord')).toHaveLength(1);
    expect(repository.get('discord', '1')?.mainChannelId).toBe('11');

    repository.remove('discord', '1');

    expect(repository.get('discord', '1')).toBeUndefined();
    expect(repository.list('discord')).toEqual([]);
  });

  it('keeps topics and audit when a later update leaves them out', () => {
    repository.set({
      surface: 'discord',
      guildId: '1',
      mainChannelId: '10',
      topicsChannelId: '15',
      auditChannelId: '20',
    });

    const updated = repository.set({ surface: 'discord', guildId: '1', mainChannelId: '10' });

    expect(updated.topicsChannelId).toBe('15');
    expect(updated.auditChannelId).toBe('20');

    const filled = repository.set({ surface: 'discord', guildId: '1', mainChannelId: '10', topicsChannelId: '16', auditChannelId: '21' });

    expect(filled.topicsChannelId).toBe('16');
    expect(filled.auditChannelId).toBe('21');

    const cleared = repository.set({ surface: 'discord', guildId: '1', mainChannelId: '10', topicsChannelId: null, auditChannelId: null });

    expect(cleared.topicsChannelId).toBeNull();
    expect(cleared.auditChannelId).toBeNull();
  });

  it('sets, lists and archives workspace channels', () => {
    repository.setChannel({
      surface: 'discord',
      guildId: '1',
      channelId: '10',
      kind: 'project',
      purpose: 'Project Tsuki code',
      createdBy: 'owner',
    });
    repository.setChannel({
      surface: 'discord',
      guildId: '1',
      channelId: '11',
      kind: 'log',
      purpose: 'Audit log',
      createdBy: 'character',
    });
    repository.setChannel({
      surface: 'discord',
      guildId: '2',
      channelId: '12',
      kind: 'area',
      purpose: 'Other server',
      createdBy: 'owner',
    });

    const channels = repository.listChannels('discord', '1');

    expect(channels.map((channel) => channel.channelId).sort()).toEqual(['10', '11']);
    expect(channels.find((channel) => channel.channelId === '10')?.status).toBe('active');

    const archived = repository.archiveChannel('discord', '10');

    expect(archived?.status).toBe('archived');
    expect(repository.listChannels('discord', '1').find((channel) => channel.channelId === '10')?.status).toBe('archived');
    expect(repository.archiveChannel('discord', '99')).toBeUndefined();

    const updated = repository.setChannel({
      surface: 'discord',
      guildId: '1',
      channelId: '10',
      kind: 'project',
      purpose: 'Project Tsuki code and community',
      createdBy: 'owner',
    });

    expect(updated.purpose).toBe('Project Tsuki code and community');
    expect(updated.status).toBe('archived');
  });

  it('sets, lists and archives workspace threads with a summary', () => {
    repository.setThread({
      surface: 'discord',
      threadId: '100',
      parentChannelId: '10',
      purpose: 'Reranker decision',
    });
    repository.setThread({
      surface: 'discord',
      threadId: '101',
      parentChannelId: '10',
      purpose: 'Embedding swap',
    });
    repository.setThread({
      surface: 'discord',
      threadId: '102',
      parentChannelId: '11',
      purpose: 'Other parent',
    });

    expect(
      repository
        .listThreads('discord', '10')
        .map((thread) => thread.threadId)
        .sort(),
    ).toEqual(['100', '101']);

    const archived = repository.archiveThread('discord', '100', 'Chose the local reranker, calibrated after the beta.');

    expect(archived?.status).toBe('archived');
    expect(archived?.summary).toBe('Chose the local reranker, calibrated after the beta.');
    expect(repository.archiveThread('discord', '99', 'nothing')).toBeUndefined();

    const updated = repository.setThread({
      surface: 'discord',
      threadId: '100',
      parentChannelId: '10',
      purpose: 'Reranker decision, closed',
    });

    expect(updated.status).toBe('archived');
    expect(updated.summary).toBe('Chose the local reranker, calibrated after the beta.');
  });

  it('rejects invalid kind, status and created_by at the database level', () => {
    expect(() =>
      database.db.run(
        sql`INSERT INTO workspace_channels (surface, guild_id, channel_id, kind, purpose, status, created_by, created_at, updated_at) VALUES ('discord', '1', '10', 'random', 'x', 'active', 'owner', 'now', 'now')`,
      ),
    ).toThrow();

    expect(() =>
      database.db.run(
        sql`INSERT INTO workspace_channels (surface, guild_id, channel_id, kind, purpose, status, created_by, created_at, updated_at) VALUES ('discord', '1', '10', 'project', 'x', 'deleted', 'owner', 'now', 'now')`,
      ),
    ).toThrow();

    expect(() =>
      database.db.run(
        sql`INSERT INTO workspace_channels (surface, guild_id, channel_id, kind, purpose, status, created_by, created_at, updated_at) VALUES ('discord', '1', '10', 'project', 'x', 'active', 'stranger', 'now', 'now')`,
      ),
    ).toThrow();

    expect(() =>
      database.db.run(
        sql`INSERT INTO workspace_threads (surface, thread_id, parent_channel_id, purpose, status, summary, created_at, updated_at) VALUES ('discord', '100', '10', 'x', 'deleted', NULL, 'now', 'now')`,
      ),
    ).toThrow();
  });
});
