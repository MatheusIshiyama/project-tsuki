export interface EmbeddingResult {
  vector: number[];
  latencyMs: number;
}

export interface EmbeddingProvider {
  name: string;
  dimensions: number;

  embedPassage(text: string): Promise<EmbeddingResult>;
  embedQuery(text: string): Promise<EmbeddingResult>;
}
