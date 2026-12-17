import { logger } from '@/core/logger';
import { needsEndpointJudge } from '@/surfaces/discord/voice/needs-endpoint-judge';

import type { STTUtterance } from '@/providers/speech-to-text/types';
import type { UtteranceAggregator, UtteranceAggregatorOptions } from '@/surfaces/discord/voice/types';

// ? Buffers utterances into one thought. A gate flushes clearly complete
// ? short text fast; ambiguous text gets a judge. Caps never swallow it.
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

  // ? Speaking again means the thought continues: push the decision out
  // ? by a full quiet window, never the fast one.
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

    // ? New speech already rescheduled, so this decision is stale.
    if (generation !== this.generation) return;

    if (complete || this.judgeCalls >= this.options.maxJudgeCalls) {
      this.flush();

      return;
    }

    // ? Incomplete: wait once more; silence then means flush as is.
    this.schedule(this.options.incompleteWaitMs, () => this.flush());
  }

  // ? The gate picks the window: fast for clearly complete short text,
  // ? full otherwise. Without a judge, always the full window.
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
