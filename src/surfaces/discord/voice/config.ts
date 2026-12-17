// ? Aggregation caps are time and judge calls, never part count, so a
// ? monologue is still answered within maxWaitMs.
export const VOICE_AGGREGATION = {
  quietWindowMs: 900,
  fastQuietWindowMs: 500,
  incompleteWaitMs: 1_800,
  maxWaitMs: 30_000,
  maxJudgeCalls: 3,
} as const;

// ? Owner speech must stay up this long before it cuts her off, so a
// ? cough, a laugh, or her own voice echoing back does not.
export const VOICE_BARGE_IN = {
  sustainedSpeechMs: 300,
} as const;
