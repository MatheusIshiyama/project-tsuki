export interface ConversationTurn {
  role: 'user' | 'assistant';
  authorName: string | null;
  text: string;
  at: Date;
}

export interface ShortTermMemoryOptions {
  maxTurns: number;
  ttlMs: number;
}
