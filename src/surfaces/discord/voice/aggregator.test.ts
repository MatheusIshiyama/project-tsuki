import { describe, expect, it } from 'vitest';

import { VoiceUtteranceAggregator } from '@/surfaces/discord/voice/aggregator';

import type { AggregatedUtterance, EndpointJudge } from '@/surfaces/discord/voice/types';

// ? Manual clock and timers: advance() fires due callbacks in order,
// ? settle() lets the async judge decision land.
interface Harness {
  aggregator: VoiceUtteranceAggregator;
  flushed: AggregatedUtterance[];
  advance: (ms: number) => void;
  settle: () => Promise<void>;
}

function harness(judge?: EndpointJudge): Harness {
  const flushed: AggregatedUtterance[] = [];
  let now = 0;
  let timers: { at: number; callback: () => void; cancelled: boolean }[] = [];

  const aggregator = new VoiceUtteranceAggregator({
    quietWindowMs: 900,
    fastQuietWindowMs: 500,
    incompleteWaitMs: 1_800,
    maxWaitMs: 30_000,
    maxJudgeCalls: 3,
    judge: judge ?? null,
    onFlush: (aggregated): void => {
      flushed.push(aggregated);
    },
    now: (): number => now,
    schedule: (callback, delayMs) => {
      const timer = { at: now + delayMs, callback, cancelled: false };

      timers.push(timer);

      return (): void => {
        timer.cancelled = true;
      };
    },
  });

  function advance(ms: number): void {
    now += ms;

    const due = timers.filter((timer) => !timer.cancelled && timer.at <= now);

    timers = timers.filter((timer) => timer.cancelled || timer.at > now);

    for (const timer of due) timer.callback();
  }

  async function settle(): Promise<void> {
    await Promise.resolve();
    await Promise.resolve();
  }

  return { aggregator, flushed, advance, settle };
}

describe('VoiceUtteranceAggregator', () => {
  it('flushes at once when the judge says the thought is complete', async () => {
    const { aggregator, flushed, advance, settle } = harness(async () => true);

    aggregator.add({ text: 'The migration step timed out' });
    advance(899);
    await settle();

    expect(flushed).toEqual([]);

    advance(1);
    await settle();

    expect(flushed.map((item) => item.text)).toEqual(['The migration step timed out']);
  });

  it('waits through an incomplete thought and joins what follows', async () => {
    const decisions = [false, true];
    const { aggregator, flushed, advance, settle } = harness(async () => decisions.shift() ?? true);

    aggregator.add({ text: 'The deploy failed because' });
    advance(900);
    await settle();

    expect(flushed).toEqual([]);

    advance(1_000);
    aggregator.add({ text: 'the migration step timed out while the old schema was still locked by another process.' });
    advance(900);
    await settle();

    expect(flushed.map((item) => item.text)).toEqual([
      'The deploy failed because the migration step timed out while the old schema was still locked by another process.',
    ]);
    expect(flushed[0]?.parts).toBe(2);
  });

  it('flushes after the incomplete wait when nothing new arrives', async () => {
    const { aggregator, flushed, advance, settle } = harness(async () => false);

    aggregator.add({ text: 'I was thinking about' });
    advance(900);
    await settle();
    advance(1_799);
    await settle();

    expect(flushed).toEqual([]);

    advance(1);
    await settle();

    expect(flushed.map((item) => item.text)).toEqual(['I was thinking about']);
  });

  it('has no cap on parts: ten chunks join into one message', async () => {
    const { aggregator, flushed, advance, settle } = harness(async () => true);

    for (let index = 0; index < 10; index += 1) {
      aggregator.add({ text: `detail ${index}.` });
      advance(400);
    }

    advance(900);
    await settle();

    expect(flushed).toHaveLength(1);
    expect(flushed[0]?.parts).toBe(10);
  });

  it('falls back to flushing when the judge fails', async () => {
    const { aggregator, flushed, advance, settle } = harness(async () => {
      throw new Error('judge down');
    });

    aggregator.add({ text: 'Hello there' });
    advance(900);
    await settle();

    expect(flushed.map((item) => item.text)).toEqual(['Hello there']);
  });

  it('flushes on the timer alone when no judge is configured', () => {
    const { aggregator, flushed, advance } = harness();

    aggregator.add({ text: 'First part.' });
    advance(500);
    aggregator.add({ text: 'Second part.' });
    advance(900);

    expect(flushed.map((item) => item.text)).toEqual(['First part. Second part.']);
  });

  it('partials extend the quiet window', async () => {
    const { aggregator, flushed, advance, settle } = harness(async () => true);

    aggregator.add({ text: 'One more thing' });
    advance(800);
    aggregator.notePartial();
    advance(800);
    await settle();

    expect(flushed).toEqual([]);

    advance(100);
    await settle();

    expect(flushed).toHaveLength(1);
  });

  it('flush on demand delivers pending speech, discard drops it', () => {
    const { aggregator, flushed } = harness(async () => true);

    aggregator.add({ text: 'Pending words.' });
    aggregator.flush();

    expect(flushed.map((item) => item.text)).toEqual(['Pending words.']);

    aggregator.add({ text: 'Never mind.' });
    aggregator.discard();
    aggregator.flush();

    expect(flushed).toHaveLength(1);
  });

  it('reports aggregation and judge timing on flush', async () => {
    const { aggregator, flushed, advance, settle } = harness(async () => true);

    aggregator.add({ text: 'The migration step timed out' });
    advance(900);
    await settle();

    expect(flushed[0]?.timing).toEqual({ waitMs: 900, judgeMs: 0 });
  });

  it('flushes a clearly complete short command on the fast window without judging', async () => {
    let judgeCalls = 0;
    const { aggregator, flushed, advance, settle } = harness(async () => {
      judgeCalls += 1;

      return true;
    });

    aggregator.add({ text: 'What time is it?' });
    advance(499);
    await settle();

    expect(flushed).toEqual([]);

    advance(1);
    await settle();

    expect(flushed.map((item) => item.text)).toEqual(['What time is it?']);
    expect(flushed[0]?.timing).toEqual({ waitMs: 500, judgeMs: 0 });
    expect(judgeCalls).toBe(0);
  });

  it('still judges a long complete sentence instead of fast flushing an explanation', async () => {
    let judgeCalls = 0;
    const { aggregator, flushed, advance, settle } = harness(async () => {
      judgeCalls += 1;

      return true;
    });

    aggregator.add({
      text: 'The migration timed out while the old schema was still locked by another process on the server.',
    });
    advance(500);
    await settle();

    expect(flushed).toEqual([]);
    expect(judgeCalls).toBe(0);

    advance(400);
    await settle();

    expect(flushed).toHaveLength(1);
    expect(judgeCalls).toBe(1);
  });

  it('a partial after a complete thought pushes the flush to the full window', async () => {
    let judgeCalls = 0;
    const { aggregator, flushed, advance, settle } = harness(async () => {
      judgeCalls += 1;

      return true;
    });

    aggregator.add({ text: 'What time is it?' });
    advance(400);
    aggregator.notePartial();
    advance(800);
    await settle();

    expect(flushed).toEqual([]);

    advance(100);
    await settle();

    expect(flushed.map((item) => item.text)).toEqual(['What time is it?']);
    expect(judgeCalls).toBe(0);
  });
});
