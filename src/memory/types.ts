import type { Mode } from '@/core/types';

// ? Short-term memory

export interface ConversationTurn {
  role: 'user' | 'assistant';
  authorName: string | null;

  // ? User turns only: the owner replays raw, anyone else replays
  // ? wrapped in a <from> tag, the convention the persona
  // ? examples teach. Absent on assistant and older turns.
  isOwner?: boolean;
  text: string;

  // ? Assistant turns only: the spoken version beside the posted
  // ? text, so history replay teaches both fields. The private
  // ? thought is never stored. Absent on user and older turns.
  speech?: string | null;
  at: Date;
}

export interface ShortTermMemoryOptions {
  filePath: string;
  maxTurns: number;
  ttlMs: number;
}

// ? Long-term memory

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
