export interface OpenAISTTOptions {
  apiKey: string;
  model?: string;

  // ? Injectable for tests; production needs ws for the Authorization
  // ? header, which the built-in WebSocket cannot send.
  createSocket?: OpenAISocketFactory;
}

export type OpenAISocketFactory = (url: string, headers: Record<string, string>) => OpenAISocket;

export interface OpenAISocket {
  readyState: number;

  send(data: string): void;

  close(): void;

  ping(): void;

  on(event: 'open', listener: () => void): void;

  on(event: 'message', listener: (data: Buffer) => void): void;

  on(event: 'close', listener: (code: number) => void): void;

  on(event: 'error', listener: (error: Error) => void): void;
}
