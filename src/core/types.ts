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

  // ? Chat version, posted as written. Emoji and written laughter belong here.
  text: string | null;

  // ? Spoken version, clean for text-to-speech. Thought reaches neither field.
  speech: string | null;
  emotion: Emotion;
  intensity: number; // ? 0 to 1.
}

export interface PrepareSpeechTextOptions {
  // ? Only placeholders and percent/ampersand localize; words never change here.
  language?: string;
}

export interface CharacterVoice {
  voiceId: string;
}

// ? Optional voice.mp3 and voice.txt pair in the character folder; absent
// ? means the TTS provider default voice.
export interface CharacterVoiceReference {
  audioPath: string;
  transcript: string;
}

export interface VoiceReferenceResult {
  reference: CharacterVoiceReference | null;
  warning: string | null;
}

// ? Optional voice-model/ checkpoint in the character folder; absent means
// ? stock. The folder is gitignored, so weights never enter the repo.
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

  voiceReferenceWarning: string | null;

  voiceModelPath: string | null;

  voiceModelWarning: string | null;
  expressions: CharacterExpressions;
}
