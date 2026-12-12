export type Mode = 'personal' | 'live' | 'public';

export type Emotion = 'neutral' | 'happy' | 'excited' | 'sad' | 'angry' | 'surprised' | 'sleepy' | 'teasing' | 'soft';

export interface Author {
  id: string;

  displayName: string;
  isOwner: boolean;
}

export interface IncomingMessage {
  surface: string;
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

export interface CharacterConfig {
  name: string;
}

export interface Character {
  name: string;
  soul: string;
}
