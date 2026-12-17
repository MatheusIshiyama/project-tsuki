export type Mode = 'personal' | 'live' | 'public';

export type Emotion = 'neutral' | 'happy' | 'excited' | 'sad' | 'angry' | 'surprised' | 'sleepy' | 'teasing' | 'soft';

export interface Author {
  id: string;

  displayName: string;
  isOwner: boolean;
}

export interface IncomingMessage {
  surface: string;
  conversationId: string;
  mode: Mode;
  author: Author;
  text: string;
  priority: number; // ? Higher wins. Owner voice > owner DM > live chat > public.
  receivedAt: Date;
}

export interface CharacterResponse {
  thought: string | null;

  // ? Chat version of the reply, posted as written. Emoji, written
  // ? laughter and chat shorthand belong here, never in speech.
  text: string | null;

  // ? Spoken version of the same reply, clean for text-to-speech:
  // ? no emoji, no written laughter in any language, no symbols,
  // ? natural spoken form. Thought is private and reaches neither.
  speech: string | null;
  emotion: Emotion;
  intensity: number; // ? 0 to 1. Drives how strong the avatar expression should be.
}

export interface PrepareSpeechTextOptions {
  // ? Character language code, for example pt-BR. Only the code and
  // ? link placeholders and percent/ampersand localize in this
  // ? generic pass; words themselves never change here.
  language?: string;
}

export interface CharacterVoice {
  voiceId: string;
}

// ? Optional voice reference living in the character folder, beside
// ? soul.md and character.json: voice.mp3 plus voice.txt with the
// ? exact transcript. Both present means clone this voice; neither
// ? means the TTS provider default voice.
export interface CharacterVoiceReference {
  audioPath: string;
  transcript: string;
}

export interface VoiceReferenceResult {
  reference: CharacterVoiceReference | null;
  warning: string | null;
}

// ? Optional fine-tuned voice model living in the character folder
// ? as voice-model/, beside voice.mp3 and voice.txt: a merged
// ? Base-format checkpoint the clone runs on instead of the stock
// ? Base model. Absent means stock. The folder is gitignored, so
// ? weights never enter the repo.
export interface VoiceModelResult {
  modelPath: string | null;
  warning: string | null;
}

export type CharacterExpressions = Record<Emotion, string>;

export interface CharacterConfig {
  name: string;
  language: string;
  voice: CharacterVoice;
  expressions: CharacterExpressions;
}

export interface Character {
  name: string;
  language: string;
  soul: string;
  voice: CharacterVoice;
  voiceReference: CharacterVoiceReference | null;

  // ? Set when only half of the voice.mp3 and voice.txt pair exists,
  // ? or the transcript is empty. Bootstrap logs it and she speaks
  // ? with the default voice instead of crashing over an optional file.
  voiceReferenceWarning: string | null;

  // ? Absolute path of the character voice-model/ checkpoint, or
  // ? null when she has none and the stock Base model clones her.
  voiceModelPath: string | null;

  // ? Set when voice-model/ exists but is incomplete, or when a
  // ? model is present without the voice.mp3 and voice.txt pair it
  // ? clones from. Bootstrap logs it; she still speaks.
  voiceModelWarning: string | null;
  expressions: CharacterExpressions;
}
