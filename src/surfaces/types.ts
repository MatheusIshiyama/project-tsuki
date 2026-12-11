import type { CharacterResponse, IncomingMessage, Mode } from '@/core/types';

export interface SurfaceCapabilities {
  voiceIn: boolean;
  voiceOut: boolean;
  textIn: boolean;
  textOut: boolean;
}

export type MessageHandler = (message: IncomingMessage) => Promise<CharacterResponse>;

export interface Surface {
  readonly name: string;
  readonly mode: Mode;
  readonly capabilities: SurfaceCapabilities;

  start(handler: MessageHandler): Promise<void>;
  stop(): Promise<void>;
}
