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

  // ? BCP-47 or plain language code, for example pt-BR or pt. Providers
  // ? normalize it to whatever their engine expects.
  language: string;

  // ? Character voice fields, passed through so a provider can pick a
  // ? voice or reference clip. Empty voiceId means provider default.
  voiceId?: string;
}

export interface SynthesizedAudio {
  audio: Buffer;
  contentType: string;
  latencyMs: number;
}

export type TTSVoiceMode = 'default' | 'clone';

// ? Reference clip from the character folder, when she has one.
// ? Null means the provider default voice.
export interface TTSVoiceReference {
  audioPath: string;
  transcript: string;
}

export interface TTSConfigureOptions {
  reference: TTSVoiceReference | null;

  // ? Absolute path of a fine-tuned voice model from the character
  // ? folder, replacing the stock clone model. Null or absent
  // ? means stock. Only applies with a reference; default voice
  // ? ignores it.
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

// ? One call synthesizes one text, normally the whole reply.
// ? Providers stay simple request and response, local or hosted;
// ? the surface queues replies and plays them in order.
export interface TTSProvider {
  name: string;
  capabilities: TTSCapabilities;

  synthesize(options: SynthesizeOptions): Promise<SynthesizedAudio>;

  // ? Optional startup configuration. Local services load their model
  // ? here, once the engine knows whether the character brings a
  // ? voice reference or uses the default voice, so the wrong model
  // ? never loads first. Throws TTSError when unreachable.
  configure?(options: TTSConfigureOptions): Promise<TTSConfigureResult>;

  // ? Cheap readiness probe for diagnostics and future surfaces.
  // ? False means the provider cannot synthesize right now.
  health(): Promise<boolean>;
}
