import { logger } from '@/core/logger';
import { needsEndpointJudge } from '@/surfaces/discord/voice/needs-endpoint-judge';

import type { STTUtterance } from '@/providers/speech-to-text/types';
import type { UtteranceAggregator, UtteranceAggregatorOptions } from '@/surfaces/discord/voice/types';

// ? Buffers finished utterances spoken as one thought and flushes them
// ? joined as a single message. There is no cap on how many parts a
// ? thought may have: counting chunks punishes exactly the long,
// ? detailed explanation aggregation exists to protect. Instead, a
// ? pure gate reads the buffered text first. A clearly complete
// ? short thought flushes after a fast quiet window with no judge
// ? call, which keeps short commands fast. Ambiguous text waits
// ? the full quiet window, then an endpoint judge, a cheap LLM
// ? call, decides whether the speaker finished or is likely to
// ? continue. Complete flushes at once. Incomplete waits another
// ? window; if nothing new arrives in it, he stopped, so it
// ? flushes without judging again. Hard caps on total wait and
// ? judge calls, plus a timer fallback when the judge
// ? fails, mean aggregation can delay an answer but never swallow one.
// ? Clock and timers are injectable for tests.
export class VoiceUtteranceAggregator implements UtteranceAggregator {
  private readonly options: UtteranceAggregatorOptions;
  private buffer: STTUtterance[] = [];
  private firstBufferedAt = 0;
  private judgeCalls = 0;
  private judgeMs = 0;
  private generation = 0;
  private cancelTimer: (() => void) | null = null;

  constructor(options: UtteranceAggregatorOptions) {
    this.options = options;
  }

  get pendingParts(): number {
    return this.buffer.length;
  }

  add(utterance: STTUtterance): void {
    const text = utterance.text.trim();

    if (!text) return;

    if (this.buffer.length === 0) {
      this.firstBufferedAt = this.now();
      this.judgeCalls = 0;
      this.judgeMs = 0;
    }

    this.buffer.push({ ...utterance, text });
    this.generation += 1;

    this.scheduleEvaluation();
  }

  // ? He started speaking again before the window closed. Push the
  // ? decision out by a full quiet window, still bounded by the
  // ? cap, even when the buffered text looked complete. Speaking
  // ? again is the strongest signal the thought continues, so the
  // ? fast window never applies here. Evaluate may still skip the
  // ? judge if nothing new lands.
  notePartial(): void {
    if (this.buffer.length === 0) return;

    this.generation += 1;
    this.schedule(this.options.quietWindowMs, () => void this.evaluate());
  }

  flush(): void {
    this.clearTimer();
    this.generation += 1;

    if (this.buffer.length === 0) return;

    const parts = this.buffer;
    const last = parts[parts.length - 1];

    const timing = { waitMs: this.now() - this.firstBufferedAt, judgeMs: this.judgeMs };

    this.buffer = [];
    this.firstBufferedAt = 0;
    this.judgeCalls = 0;
    this.judgeMs = 0;

    const usageSeconds = parts.reduce((total, part) => (part.usageSeconds === undefined ? total : total + part.usageSeconds), 0);

    this.options.onFlush({
      text: parts.map((part) => part.text).join(' '),
      parts: parts.length,
      ...(last?.latencyMs !== undefined ? { latencyMs: last.latencyMs } : {}),
      ...(usageSeconds > 0 ? { usageSeconds } : {}),
      timing,
    });
  }

  discard(): void {
    this.clearTimer();
    this.generation += 1;

    this.buffer = [];
    this.firstBufferedAt = 0;
    this.judgeCalls = 0;
    this.judgeMs = 0;
  }

  private async evaluate(): Promise<void> {
    if (this.buffer.length === 0) return;

    const judge = this.options.judge;
    const waitedMs = this.now() - this.firstBufferedAt;

    if (!judge || this.judgeCalls >= this.options.maxJudgeCalls || waitedMs >= this.options.maxWaitMs) {
      this.flush();

      return;
    }

    const generation = this.generation;
    const parts = this.buffer.length;
    const text = this.buffer.map((part) => part.text).join(' ');
    const reason = needsEndpointJudge(text);

    // ? Clearly complete: the gate already decided, so flushing
    // ? here saves the judge call entirely. The log line is the
    // ? proof next to the turn latency line, where judge time
    // ? stays at zero on this path.
    if (!reason) {
      logger.info(`Endpoint gate: clearly complete, skipping judge, ${parts} part(s) buffered`, { tag: 'voice' });

      this.flush();

      return;
    }

    const startedAt = this.now();

    this.judgeCalls += 1;

    let complete: boolean;

    try {
      complete = await judge(text);
    } catch (error) {
      this.judgeMs += this.now() - startedAt;

      // ! The judge is a refinement, never a gate. On failure the timer
      // ! decides, which here means flushing what we have.
      logger.warn('Endpoint judge failed, flushing on timer fallback', { tag: 'voice', data: error });

      if (generation === this.generation) this.flush();

      return;
    }

    this.judgeMs += this.now() - startedAt;

    logger.info(
      `Endpoint judge (${reason}): ${complete ? 'complete' : 'incomplete'} in ${this.now() - startedAt}ms, ${parts} part(s) buffered`,
      { tag: 'voice' },
    );

    // ? New speech arrived while judging. That add already scheduled a
    // ? fresh quiet window, so this decision is stale.
    if (generation !== this.generation) return;

    if (complete || this.judgeCalls >= this.options.maxJudgeCalls) {
      this.flush();

      return;
    }

    // ? Incomplete: wait once more. A new utterance reschedules through
    // ? add; silence through this window means he stopped mid-thought,
    // ? so flush what exists instead of judging the same text again.
    this.schedule(this.options.incompleteWaitMs, () => this.flush());
  }

  // ? The gate picks the window: fast for a clearly complete short
  // ? thought, full for anything ambiguous enough to judge. A new
  // ? part re-reads the joined text, so a thought that grows past
  // ? the fast shape falls back to the full window on its own.
  // ? Without a judge there is no call to skip, so timer-only
  // ? aggregation keeps the full window and its joining behavior.
  private scheduleEvaluation(): void {
    const text = this.buffer.map((part) => part.text).join(' ');
    const delayMs =
      this.options.judge && !needsEndpointJudge(text) ? this.options.fastQuietWindowMs : this.options.quietWindowMs;

    this.schedule(delayMs, () => void this.evaluate());
  }

  private schedule(delayMs: number, callback: () => void): void {
    this.clearTimer();

    const waitedMs = this.now() - this.firstBufferedAt;
    const remainingCapMs = Math.max(0, this.options.maxWaitMs - waitedMs);
    const boundedDelayMs = Math.min(delayMs, remainingCapMs);

    const schedule =
      this.options.schedule ??
      ((cb, delay) => {
        const handle = setTimeout(cb, delay);

        return (): void => clearTimeout(handle);
      });

    this.cancelTimer = schedule(() => {
      this.cancelTimer = null;
      callback();
    }, boundedDelayMs);
  }

  private clearTimer(): void {
    if (!this.cancelTimer) return;

    this.cancelTimer();
    this.cancelTimer = null;
  }

  private now(): number {
    return this.options.now ? this.options.now() : Date.now();
  }
}
