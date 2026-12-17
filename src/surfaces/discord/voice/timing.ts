import type { VoiceTurnTiming } from '@/surfaces/discord/voice/types';

// ? Aggregation already includes the judge, shown inside it and never
// ? counted twice in the total.
export function formatVoiceTurnTiming(timing: VoiceTurnTiming): string {
  const stage = (label: string, ms: number | null): string => `${label} ${ms === null ? '-' : `${Math.round(ms)}ms`}`;

  return [
    `Voice turn: silence ~${Math.round(timing.sttSilenceMs)}ms`,
    stage('stt', timing.sttMs),
    `aggregation ${Math.round(timing.aggregationMs)}ms (judge ${Math.round(timing.judgeMs)}ms)`,
    stage('brain', timing.brainMs),
    stage('prepare', timing.prepareMs),
    stage('synthesis', timing.synthesizeMs),
    stage('total', timing.totalMs),
  ].join(', ');
}
