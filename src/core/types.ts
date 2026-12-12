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
  speech: string | null;
  emotion: Emotion;
  intensity: number; // ? 0 to 1. Drives how strong the avatar expression should be.
}

export interface CharacterVoice {
  provider: string;
  voiceId: string;
  speed: number;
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
  expressions: CharacterExpressions;
}
