export interface RerankerResult {
  scores: number[];
  latencyMs: number;
}

export interface RerankerProvider {
  name: string;

  score(query: string, passages: string[]): Promise<RerankerResult>;
}
