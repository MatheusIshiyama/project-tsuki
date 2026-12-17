export interface OpenRouterOptions {
  apiKey: string;

  // ? Injectable for tests.
  fetchFn?: OpenRouterFetch;
}

export type OpenRouterFetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface OpenRouterChoice {
  message?: {
    content?: string;
  };
}

export interface OpenRouterResponse {
  choices?: OpenRouterChoice[];
}
