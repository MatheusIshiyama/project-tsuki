import type { EmbeddingProvider } from '@/providers/embedding/types';

export interface LanceMemoryStoreOptions {
  directoryPath: string;
  embedding: EmbeddingProvider;
}

export interface MemoryRow {
  id: string;
  text: string;
  kind: 'fact' | 'episode' | 'preference' | 'reflection';
  visibility: 'personal' | 'live' | 'public';
  authorId: string;
  importance: number;
  confidence: number;
  accessCount: number;
  createdAt: string;
  updatedAt: string;
  lastAccessedAt: string;
}

export interface SearchMemoryRow extends MemoryRow {
  _distance: number;
}

export interface ReembedMemoriesOptions {
  directoryPath: string;
  embedding: EmbeddingProvider;

  // ? Re-embed even when dimensions already match. Needed after a model
  // ? or dtype change that keeps the vector size, which the dimension
  // ? guard cannot see.
  force?: boolean;
}

export type ReembedStatus = 'migrated' | 'already-current' | 'no-table' | 'empty-table-removed' | 'recovered-swap';

export interface ReembedReport {
  status: ReembedStatus;
  memories: number;
  fromDimensions: number | null;
  toDimensions: number;
  backupTable: string | null;
}
