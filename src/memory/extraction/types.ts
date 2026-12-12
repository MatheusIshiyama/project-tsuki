import type { IncomingMessage } from '@/core/types';
import type { MemoryStore } from '@/memory/types';
import type { LLMRouter } from '@/providers/llm';

export interface MemoryExtractorOptions {
  llm: LLMRouter;
  store: MemoryStore;
  model: string;
  characterName: string;
}

export interface ExtractionInput {
  message: IncomingMessage;
  speech: string;
}
