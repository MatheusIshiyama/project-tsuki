// ? Multi-message aggregation with an endpoint judge. STT closes turns
// ? fast (700ms of silence), so one thought spoken across several
// ? sentences arrives as several utterances. Buffer them; after a
// ? short quiet window a cheap LLM judge decides whether the thought
// ? is complete. Complete answers at once, incomplete waits one more
// ? window for the rest. No cap on parts, ever. The caps that exist
// ? are time and judge calls, so a monologue is answered within
// ? maxWaitMs no matter what.
export const VOICE_AGGREGATION = {
  quietWindowMs: 900,
  incompleteWaitMs: 1_800,
  maxWaitMs: 30_000,
  maxJudgeCalls: 3,
} as const;
