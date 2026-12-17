import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { z } from 'zod';

import { logger } from '@/core/logger';

import type { ConversationTurn, InterruptedTurnHeard, InterruptedTurnMatch, ShortTermMemoryOptions } from '@/memory/types';

const storedTurnSchema = z.object({
  role: z.enum(['user', 'assistant']),
  authorName: z.string().nullable(),
  isOwner: z.boolean().optional(),
  text: z.string(),
  speech: z.string().nullable().optional(),
  interrupted: z.boolean().optional(),
  at: z.string(),
});

const storedMemorySchema = z.record(z.string(), z.array(storedTurnSchema));

export class ShortTermMemory {
  private readonly conversations = new Map<string, ConversationTurn[]>();
  private readonly filePath: string;
  private readonly maxTurns: number;
  private readonly ttlMs: number;

  private saveTimer: NodeJS.Timeout | null = null;

  constructor(options: ShortTermMemoryOptions) {
    this.filePath = options.filePath;
    this.maxTurns = options.maxTurns;
    this.ttlMs = options.ttlMs;
  }

  async load(): Promise<void> {
    try {
      const raw = await readFile(this.filePath, 'utf-8');

      const stored = storedMemorySchema.parse(JSON.parse(raw));

      for (const [key, turns] of Object.entries(stored)) {
        const revived = turns.map((turn) => ({ ...turn, at: new Date(turn.at) }));

        const fresh = revived.filter((turn) => Date.now() - turn.at.getTime() < this.ttlMs);

        if (fresh.length > 0) this.conversations.set(key, fresh.slice(-this.maxTurns));
      }

      logger.info(`Short-term memory loaded from ${this.filePath}`, { tag: 'memory' });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;

      if (code !== 'ENOENT') {
        logger.warn('Could not load short-term memory, starting empty', {
          tag: 'memory',
          data: error,
        });
      }
    }
  }

  history(key: string): ConversationTurn[] {
    const turns = this.conversations.get(key) ?? [];

    const fresh = turns.filter((turn) => Date.now() - turn.at.getTime() < this.ttlMs);

    if (fresh.length !== turns.length) this.conversations.set(key, fresh);

    return fresh;
  }

  remember(key: string, turn: ConversationTurn): void {
    const turns = [...this.history(key), turn].slice(-this.maxTurns);

    this.conversations.set(key, turns);

    this.scheduleSave();
  }

  // ? Barge-in landed after the brain already stored the full reply.
  // ? Rewrite that one turn to what was heard and mark the cut, so
  // ? history never claims she said the rest.
  truncateAssistantTurn(key: string, match: InterruptedTurnMatch, heard: InterruptedTurnHeard): boolean {
    const turns = this.history(key);

    for (let index = turns.length - 1; index >= 0; index -= 1) {
      const turn = turns[index];

      if (!turn || turn.role !== 'assistant' || turn.interrupted) continue;
      if (match.text !== null && turn.text !== match.text) continue;
      if (match.speech !== null && turn.speech !== match.speech) continue;

      turns[index] = { ...turn, text: heard.text, speech: heard.speech, interrupted: true };

      this.conversations.set(key, turns);
      this.scheduleSave();

      return true;
    }

    return false;
  }

  clear(key: string): void {
    this.conversations.delete(key);

    this.scheduleSave();
  }

  clearByPrefix(prefix: string): void {
    for (const key of this.conversations.keys()) {
      if (key.startsWith(prefix)) this.conversations.delete(key);
    }

    this.scheduleSave();
  }

  private scheduleSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);

    this.saveTimer = setTimeout(() => {
      void this.save();
    }, 1000);
  }

  private async save(): Promise<void> {
    try {
      const stored: Record<string, unknown> = {};

      for (const [key] of this.conversations) {
        const fresh = this.history(key);

        if (fresh.length > 0) {
          stored[key] = fresh.map((turn) => ({ ...turn, at: turn.at.toISOString() }));
        }
      }

      await mkdir(dirname(this.filePath), { recursive: true });

      const temporaryPath = `${this.filePath}.tmp`;

      await writeFile(temporaryPath, JSON.stringify(stored, null, 2), 'utf-8');

      await rename(temporaryPath, this.filePath);
    } catch (error) {
      logger.error('Could not save short-term memory', { tag: 'memory', data: error });
    }
  }
}
