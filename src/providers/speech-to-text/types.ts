export type STTErrorKind = 'rate_limited' | 'auth' | 'network' | 'empty_audio' | 'unknown';

export class STTError extends Error {
  readonly kind: STTErrorKind;

  constructor(kind: STTErrorKind, message: string) {
    super(message);

    this.kind = kind;
  }
}

// ? The surface feeds every provider the same audio: Discord native
// ? 48 kHz stereo signed 16-bit little-endian PCM, in chunks as they
// ? arrive. Providers convert internally to whatever they need, so the
// ? surface never knows if the other side is streaming or batch.
export interface STTAudioFormat {
  sampleRate: number;
  channels: number;
}

export interface STTUtterance {
  text: string;

  // ? Milliseconds from end of speech to final transcript, when the
  // ? provider can measure it.
  latencyMs?: number;

  // ? Billed audio duration in seconds, when the provider reports usage.
  usageSeconds?: number;
}

export type STTUtteranceHandler = (utterance: STTUtterance) => void;

export type STTPartialHandler = (text: string) => void;

export type STTErrorHandler = (error: STTError) => void;

export interface STTSessionOptions {
  // ? BCP-47 or plain language code, for example pt-BR or pt. Providers
  // ? normalize it to whatever their API expects.
  language: string;

  // ? Context hint, usually the character name, so proper nouns survive.
  prompt?: string;

  onUtterance: STTUtteranceHandler;
  onPartial?: STTPartialHandler;
  onError?: STTErrorHandler;
}

// ? One listening session. Audio goes in continuously; finished
// ? utterances come out through onUtterance, in speaking order. Turn
// ? detection belongs to the provider: server VAD for streaming APIs,
// ? silence cutting inside a batch adapter, local VAD later.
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
