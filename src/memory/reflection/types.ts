import type { Mode } from '@/core/types';
import type { LongTermMemory, MemoryStore } from '@/memory/types';
import type { LLMRouter } from '@/providers/llm';

export interface MemoryReflectorOptions {
  llm: LLMRouter;
  store: MemoryStore;
  model: string;
  characterName: string;
  stateFilePath: string;
}

export type ReflectionSkipReason = 'insufficient-evidence' | 'below-threshold';

export interface ReflectionBucketReport {
  visibility: Mode;
  evidenceCount: number;
  factCount: number;
  existingReflectionCount: number;
  created: number;
  updated: number;
  rejected: number;
  skippedReason: ReflectionSkipReason | null;
  error: string | null;
}

export interface ReflectionReport {
  ran: boolean;
  forced: boolean;
  pendingCount: number;
  created: number;
  updated: number;
  buckets: ReflectionBucketReport[];
}

// ? One visibility bucket: evidence, facts and existing reflections that all
// ? share the same visibility, so nothing crosses a mode boundary.
export interface ReflectionBucket {
  visibility: Mode;
  evidence: LongTermMemory[];
  facts: LongTermMemory[];
  existing: LongTermMemory[];
}

export interface ReflectionState {
  lastReflectionAt: string | null;
}
