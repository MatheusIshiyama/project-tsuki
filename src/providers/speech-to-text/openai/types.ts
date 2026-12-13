export interface OpenAISTTOptions {
  apiKey: string;
  model?: string;

  // ? Injectable for tests. Production uses the ws package so the
  // ? Authorization header can be sent, which the built-in browser
  // ? style WebSocket cannot do.
  createSocket?: OpenAISocketFactory;
}

export type OpenAISocketFactory = (url: string, headers: Record<string, string>) => OpenAISocket;

// ? The slice of the ws WebSocket the provider uses, so tests can fake
// ? the transport without a network.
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
