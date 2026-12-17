export type STTErrorKind = 'rate_limited' | 'auth' | 'network' | 'empty_audio' | 'unknown';

export class STTError extends Error {
  readonly kind: STTErrorKind;

  constructor(kind: STTErrorKind, message: string) {
    super(message);

    this.kind = kind;
  }
}

// ? Providers always receive Discord native 48 kHz stereo s16le PCM and
// ? convert internally, so surfaces stay agnostic to streaming vs batch.
export interface STTAudioFormat {
  sampleRate: number;
  channels: number;
}

export interface STTUtterance {
  text: string;

  latencyMs?: number;

  usageSeconds?: number;
}

export type STTUtteranceHandler = (utterance: STTUtterance) => void;

export type STTPartialHandler = (text: string) => void;

// ? Voice activity edges from the provider VAD, owner audio only here
// ? because the surface feeds nothing else into the session.
export type STTSpeechActivityHandler = () => void;

export type STTErrorHandler = (error: STTError) => void;

export interface STTSessionOptions {
  // ? BCP-47 or plain code (pt-BR, pt); providers normalize it.
  language: string;

  // ? Context hint, usually the character name, so proper nouns survive.
  prompt?: string;

  onUtterance: STTUtteranceHandler;
  onPartial?: STTPartialHandler;
  onSpeechStarted?: STTSpeechActivityHandler;
  onSpeechStopped?: STTSpeechActivityHandler;
  onError?: STTErrorHandler;
}

// ? Audio goes in continuously; utterances come out in speaking order.
// ? Turn detection belongs to the provider, not the surface.
export interface STTSession {
  sendAudio(chunk: Buffer): void;

  close(): Promise<void>;
}

export interface STTCapabilities {
  streaming: boolean;
  partials: boolean;
}

export interface STTProvider {
  name: string;
  capabilities: STTCapabilities;

  openSession(options: STTSessionOptions): Promise<STTSession>;
}
