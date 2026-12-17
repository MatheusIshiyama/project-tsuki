import type { Mode } from '@/core/types';

export interface ConversationTurn {
  role: 'user' | 'assistant';
  authorName: string | null;

  // ? User turns only; absent on assistant and older turns.
  isOwner?: boolean;
  text: string;

  // ? Assistant turns only. The private thought is never stored.
  speech?: string | null;

  // ? Assistant turns cut off by barge-in; text and speech then hold
  // ? only what was heard, never the full intended reply.
  interrupted?: boolean;
  at: Date;
}

export interface ShortTermMemoryOptions {
  filePath: string;
  maxTurns: number;
  ttlMs: number;
}

export type MemoryKind = 'fact' | 'episode' | 'preference' | 'reflection';

export interface LongTermMemory {
  id: string;

  text: string;
  kind: MemoryKind;
  visibility: Mode;
  authorId: string | null;
  importance: number;
  confidence: number;
  accessCount: number;

  createdAt: Date;
  updatedAt: Date;
  lastAccessedAt: Date | null;
}

export interface NewMemory {
  text: string;
  kind: MemoryKind;
  visibility: Mode;
  authorId: string | null;
  importance: number;
  confidence: number;
}

export interface MemoryUpdate {
  text?: string;
  kind?: MemoryKind;
  importance?: number;
  confidence?: number;
}

export interface MemorySearchOptions {
  limit: number;
  visibleIn: Mode[];
  minSimilarity?: number;
  registerAccess?: boolean;
}

export interface MemoryListOptions {
  visibility?: Mode;
  kind?: MemoryKind;
  limit?: number;
}

export interface MemoryMatch {
  memory: LongTermMemory;
  similarity: number;
  score: number;
}

export interface MemoryStore {
  add(memory: NewMemory): Promise<LongTermMemory>;
  search(query: string, options: MemorySearchOptions): Promise<MemoryMatch[]>;
  list(options?: MemoryListOptions): Promise<LongTermMemory[]>;
  markAccessed(ids: string[]): Promise<void>;
  update(id: string, update: MemoryUpdate): Promise<void>;
  remove(id: string): Promise<void>;
}

// ? Identifies the stored assistant turn an interrupt landed on, by the
// ? exact reply the surface received.
export interface InterruptedTurnMatch {
  text: string | null;
  speech: string | null;
}

export interface InterruptedTurnHeard {
  text: string;
  speech: string | null;
}
