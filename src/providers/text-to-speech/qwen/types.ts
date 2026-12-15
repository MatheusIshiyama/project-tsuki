export type QwenFetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface QwenTTSOptions {
  // ? Base URL of the local Qwen3-TTS service, for example http://127.0.0.1:8765.
  baseUrl: string;
  timeoutMs?: number;

  // ? Injectable for tests.
  fetchFn?: QwenFetch;
}
