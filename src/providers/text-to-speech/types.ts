export type TTSErrorKind = 'network' | 'unavailable' | 'unknown';

export class TTSError extends Error {
  readonly kind: TTSErrorKind;

  constructor(kind: TTSErrorKind, message: string) {
    super(message);

    this.kind = kind;
  }
}

export interface SynthesizeOptions {
  text: string;

  // ? BCP-47 or plain code (pt-BR, pt); providers normalize it.
  language: string;

  // ? Empty voiceId means provider default.
  voiceId?: string;
}

export interface SynthesizedAudio {
  audio: Buffer;
  contentType: string;
  latencyMs: number;
}

export type TTSVoiceMode = 'default' | 'clone';

// ? Null reference means the provider default voice.
export interface TTSVoiceReference {
  audioPath: string;
  transcript: string;
}

export interface TTSConfigureOptions {
  reference: TTSVoiceReference | null;

  // ? Fine-tuned voice model replacing stock clone; null means stock.
  // ? Only applies with a reference, default voice ignores it.
  modelPath?: string | null;
}

export interface TTSConfigureResult {
  mode: TTSVoiceMode;
  model: string;
}

export interface TTSCapabilities {
  streaming: boolean;
  voiceCloning: boolean;
}

// ? One call synthesizes one text; the surface queues and orders playback.
export interface TTSProvider {
  name: string;
  capabilities: TTSCapabilities;

  synthesize(options: SynthesizeOptions): Promise<SynthesizedAudio>;

  // ? Load the model here, once the voice mode is known, so the wrong
  // ? model never loads first. Throws TTSError when unreachable.
  configure?(options: TTSConfigureOptions): Promise<TTSConfigureResult>;

  health(): Promise<boolean>;
}
