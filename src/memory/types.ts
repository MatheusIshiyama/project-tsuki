import type { Mode } from '@/core/types';

// ? Short-term memory

export interface ConversationTurn {
  role: 'user' | 'assistant';
  authorName: string | null;
  text: string;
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

export interface MemorySearchOptions {
  limit: number;
  visibleIn: Mode[];
}

export interface MemoryMatch {
  memory: LongTermMemory;
  score: number;
}

export interface MemoryStore {
  add(memory: NewMemory): Promise<LongTermMemory>;
  search(query: string, options: MemorySearchOptions): Promise<MemoryMatch[]>;
}
