import type { ConversationTurn, ShortTermMemoryOptions } from '@/memory/types';

export class ShortTermMemory {
  private readonly conversations = new Map<string, ConversationTurn[]>();
  private readonly maxTurns: number;
  private readonly ttlMs: number;

  constructor(options: ShortTermMemoryOptions) {
    this.maxTurns = options.maxTurns;
    this.ttlMs = options.ttlMs;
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
  }

  clear(key: string): void {
    this.conversations.delete(key);
  }
}
