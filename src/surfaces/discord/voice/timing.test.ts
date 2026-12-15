import { describe, expect, it } from 'vitest';

import { formatVoiceTurnTiming } from '@/surfaces/discord/voice/timing';

describe('formatVoiceTurnTiming', () => {
  it('shows every stage on one line', () => {
    const line = formatVoiceTurnTiming({
      sttSilenceMs: 1_500,
      sttMs: 554,
      aggregationMs: 1_367,
      judgeMs: 467,
      brainMs: 1_230,
      prepareMs: 1_233,
      synthesizeMs: 6_062,
      totalMs: 11_946,
    });

    expect(line).toBe(
      'Voice turn: silence ~1500ms, stt 554ms, aggregation 1367ms (judge 467ms), brain 1230ms, prepare 1233ms, synthesis 6062ms, total 11946ms',
    );
  });

  it('marks stages that did not run', () => {
    const line = formatVoiceTurnTiming({
      sttSilenceMs: 1_500,
      sttMs: null,
      aggregationMs: 900,
      judgeMs: 0,
      brainMs: 800,
      prepareMs: null,
      synthesizeMs: null,
      totalMs: 3_200,
    });

    expect(line).toContain('stt -');
    expect(line).toContain('prepare -');
    expect(line).toContain('synthesis -');
  });
});
