import { and, eq } from 'drizzle-orm';

import { workspaceChannels, workspaceThreads, workspaces } from '@/database/schema/workspaces';

import type {
  SetWorkspace,
  SetWorkspaceChannel,
  SetWorkspaceThread,
  TsukiDatabase,
  Workspace,
  WorkspaceChannel,
  WorkspaceThread,
} from '@/database/types';

export class WorkspaceRepository {
  private readonly db: TsukiDatabase;

  constructor(db: TsukiDatabase) {
    this.db = db;
  }

  // ? Startup has no guild yet, so it lists every registered workspace to
  // ? log where home is. Everything else works one guild at a time.
  list(surface: string): Workspace[] {
    return this.db.select().from(workspaces).where(eq(workspaces.surface, surface)).all();
  }

  get(surface: string, guildId: string): Workspace | undefined {
    return this.db
      .select()
      .from(workspaces)
      .where(and(eq(workspaces.surface, surface), eq(workspaces.guildId, guildId)))
      .get();
  }

  set(input: SetWorkspace): Workspace {
    const now = new Date().toISOString();

    const existing = this.get(input.surface, input.guildId);

    const topicsChannelId = input.topicsChannelId === undefined ? (existing?.topicsChannelId ?? null) : input.topicsChannelId;
    const auditChannelId = input.auditChannelId === undefined ? (existing?.auditChannelId ?? null) : input.auditChannelId;

    const rows = this.db
      .insert(workspaces)
      .values({
        surface: input.surface,
        guildId: input.guildId,
        mainChannelId: input.mainChannelId,
        topicsChannelId,
        auditChannelId,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [workspaces.surface, workspaces.guildId],
        set: { mainChannelId: input.mainChannelId, topicsChannelId, auditChannelId, updatedAt: now },
      })
      .returning()
      .all();

    const row = rows[0];

    if (!row) throw new Error('Failed to save workspace');

    return row;
  }

  // ? Unregisters the pointers only. Channel modes are not touched, so
  // ? removing a workspace never silently changes memory visibility.
  remove(surface: string, guildId: string): void {
    this.db
      .delete(workspaces)
      .where(and(eq(workspaces.surface, surface), eq(workspaces.guildId, guildId)))
      .run();
  }

  listChannels(surface: string, guildId: string): WorkspaceChannel[] {
    return this.db
      .select()
      .from(workspaceChannels)
      .where(and(eq(workspaceChannels.surface, surface), eq(workspaceChannels.guildId, guildId)))
      .all();
  }

  setChannel(input: SetWorkspaceChannel): WorkspaceChannel {
    const now = new Date().toISOString();

    const existing = this.db
      .select()
      .from(workspaceChannels)
      .where(and(eq(workspaceChannels.surface, input.surface), eq(workspaceChannels.channelId, input.channelId)))
      .get();

    const status = input.status ?? existing?.status ?? 'active';

    const rows = this.db
      .insert(workspaceChannels)
      .values({
        surface: input.surface,
        guildId: input.guildId,
        channelId: input.channelId,
        kind: input.kind,
        purpose: input.purpose,
        status,
        createdBy: input.createdBy,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [workspaceChannels.surface, workspaceChannels.channelId],
        set: {
          guildId: input.guildId,
          kind: input.kind,
          purpose: input.purpose,
          status,
          createdBy: input.createdBy,
          updatedAt: now,
        },
      })
      .returning()
      .all();

    const row = rows[0];

    if (!row) throw new Error('Failed to save workspace channel');

    return row;
  }

  archiveChannel(surface: string, channelId: string): WorkspaceChannel | undefined {
    const rows = this.db
      .update(workspaceChannels)
      .set({ status: 'archived', updatedAt: new Date().toISOString() })
      .where(and(eq(workspaceChannels.surface, surface), eq(workspaceChannels.channelId, channelId)))
      .returning()
      .all();

    return rows[0];
  }

  listThreads(surface: string, parentChannelId: string): WorkspaceThread[] {
    return this.db
      .select()
      .from(workspaceThreads)
      .where(and(eq(workspaceThreads.surface, surface), eq(workspaceThreads.parentChannelId, parentChannelId)))
      .all();
  }

  setThread(input: SetWorkspaceThread): WorkspaceThread {
    const now = new Date().toISOString();

    const existing = this.db
      .select()
      .from(workspaceThreads)
      .where(and(eq(workspaceThreads.surface, input.surface), eq(workspaceThreads.threadId, input.threadId)))
      .get();

    const status = input.status ?? existing?.status ?? 'active';
    const summary = input.summary === undefined ? (existing?.summary ?? null) : input.summary;

    const rows = this.db
      .insert(workspaceThreads)
      .values({
        surface: input.surface,
        threadId: input.threadId,
        parentChannelId: input.parentChannelId,
        purpose: input.purpose,
        status,
        summary,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [workspaceThreads.surface, workspaceThreads.threadId],
        set: { parentChannelId: input.parentChannelId, purpose: input.purpose, status, summary, updatedAt: now },
      })
      .returning()
      .all();

    const row = rows[0];

    if (!row) throw new Error('Failed to save workspace thread');

    return row;
  }

  // ? The summary is stored before archiving, so the thread decision
  // ? survives even if the Discord thread is deleted later.
  archiveThread(surface: string, threadId: string, summary: string | null): WorkspaceThread | undefined {
    const rows = this.db
      .update(workspaceThreads)
      .set({ status: 'archived', summary, updatedAt: new Date().toISOString() })
      .where(and(eq(workspaceThreads.surface, surface), eq(workspaceThreads.threadId, threadId)))
      .returning()
      .all();

    return rows[0];
  }
}
