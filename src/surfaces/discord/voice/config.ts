// ? Aggregation caps are time and judge calls, never part count, so a
// ? monologue is still answered within maxWaitMs.
export const VOICE_AGGREGATION = {
  quietWindowMs: 900,
  fastQuietWindowMs: 500,
  incompleteWaitMs: 1_800,
  maxWaitMs: 30_000,
  maxJudgeCalls: 3,
} as const;
