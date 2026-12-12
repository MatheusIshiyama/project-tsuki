export interface OpenRouterOptions {
  apiKey: string;
}

export interface OpenRouterChoice {
  message?: {
    content?: string;
  };
}

export interface OpenRouterResponse {
  choices?: OpenRouterChoice[];
}
