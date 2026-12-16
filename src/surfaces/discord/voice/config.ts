// ? Multi-message aggregation with an endpoint judge. One thought
// ? spoken across several sentences arrives as several utterances,
// ? because STT closes a turn after a silence. Buffer them. Text
// ? the gate reads as a clearly complete short thought flushes
// ? after the fast quiet window with no judge call. Ambiguous text
// ? waits the full quiet window, then a cheap LLM judge decides
// ? whether the thought is complete. Complete answers at once,
// ? incomplete waits one more window for the rest. No cap on
// ? parts, ever. The caps that exist are time and judge calls, so
// ? a monologue is answered within maxWaitMs no matter what.
export const VOICE_AGGREGATION = {
  quietWindowMs: 900,
  fastQuietWindowMs: 500,
  incompleteWaitMs: 1_800,
  maxWaitMs: 30_000,
  maxJudgeCalls: 3,
} as const;
