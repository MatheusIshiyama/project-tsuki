import type { EmbeddingProvider } from '@/providers/embedding/types';

export interface LanceMemoryStoreOptions {
  directoryPath: string;
  embedding: EmbeddingProvider;
}
