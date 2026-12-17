import { logger } from '@/core/logger';
import { prepareSpeechText } from '@/core/prepare-speech';
import { wavDurationMs } from '@/surfaces/discord/voice/barge-in';
import { chunkSpeech } from '@/surfaces/discord/voice/chunker';

import type {
  SpeechInterruption,
  SpeechQueueEntry,
  SpeechQueueOptions,
  SpeechSpeakOptions,
  SpeechTiming,
} from '@/surfaces/discord/voice/types';

// ? Only when the audio container hides its duration. Roughly 800
// ? characters a minute of speech; the WAV header wins when present.
const ESTIMATED_MS_PER_CHAR = 75;

// ? Each reply synthesizes whole; only very large replies split into
// ? balanced chunks. stop() and interrupt() drop playback and
// ? everything pending; interrupt() also reports what was heard.
export class SpeechQueue {
  private readonly options: SpeechQueueOptions;
  private chain: Promise<void> = Promise.resolve();
  private generation = 0;
  private readonly entries: SpeechQueueEntry[] = [];

  constructor(options: SpeechQueueOptions) {
    this.options = options;
  }

  speak(text: string, speakOptions: SpeechSpeakOptions = {}): Promise<SpeechTiming | null> {
    const generation = this.generation;

    const entry: SpeechQueueEntry = {
      generation,
      state: 'queued',
      preparedText: text,
      heardChars: 0,
      currentChunkChars: 0,
      playbackStartedAt: null,
      playbackDurationMs: null,
      interrupted: false,
      options: speakOptions,
    };

    this.entries.push(entry);

    let report: (timing: SpeechTiming | null) => void = () => undefined;

    const started = new Promise<SpeechTiming | null>((resolve) => {
      let settled = false;

      report = (timing): void => {
        if (settled) return;

        settled = true;
        resolve(timing);
      };
    });

    // ? Preparation runs in the chain to keep order; the promise resolves
    // ? when playback starts, not when it ends.
    this.chain = this.chain.then(() => this.prepareAndSpeak(text, entry, report));

    return started;
  }

  interrupt(): SpeechInterruption[] {
    const interruptions: SpeechInterruption[] = [];

    for (const entry of this.entries) {
      if (entry.state === 'done' || entry.interrupted) continue;

      interruptions.push({ state: entry.state, heardRatio: this.heardRatio(entry) });
    }

    for (const entry of this.entries) entry.interrupted = true;

    this.generation += 1;
    this.options.stopPlayback();

    return interruptions;
  }

  stop(): void {
    for (const entry of this.entries) entry.interrupted = true;

    this.generation += 1;
    this.options.stopPlayback();
  }

  private heardRatio(entry: SpeechQueueEntry): number {
    const total = entry.preparedText.length;

    if (total === 0) return 0;

    let heard = entry.heardChars;

    if (entry.state === 'playing' && entry.playbackStartedAt !== null && entry.playbackDurationMs) {
      const played = Math.min(1, (Date.now() - entry.playbackStartedAt) / entry.playbackDurationMs);

      heard += entry.currentChunkChars * played;
    }

    return Math.min(1, heard / total);
  }

  private finishEntry(entry: SpeechQueueEntry): void {
    if (entry.state === 'done') return;

    entry.state = 'done';

    const index = this.entries.indexOf(entry);

    if (index >= 0) this.entries.splice(index, 1);

    entry.options.onDone?.();
  }

  private async prepareAndSpeak(
    text: string,
    entry: SpeechQueueEntry,
    report: (timing: SpeechTiming | null) => void,
  ): Promise<void> {
    try {
      if (entry.generation !== this.generation) {
        report(null);

        return;
      }

      entry.state = 'synthesizing';
      entry.options.onState?.('synthesizing');

      const prepareStartedAt = Date.now();

      // ? Only the spoken copy is cleaned; the text reply stays original.
      // ? Preparation failure falls back to the cleaned text.
      const cleaned = prepareSpeechText(text, { language: this.options.language });

      if (!cleaned) {
        report(null);

        return;
      }

      entry.preparedText = cleaned;

      let prepared = cleaned;

      if (this.options.prepareSpeech) {
        try {
          prepared = await this.options.prepareSpeech(cleaned);
        } catch (error) {
          logger.warn('Speech preparation failed, speaking cleaned text', { tag: 'voice', data: error });
        }
      }

      const prepareMs = Date.now() - prepareStartedAt;

      if (entry.generation !== this.generation) {
        report(null);

        return;
      }

      entry.preparedText = prepared;

      const chunks = chunkSpeech(prepared);

      if (chunks.length === 0) {
        report(null);

        return;
      }

      await this.speakChunks(chunks, entry, prepareMs, report);
    } finally {
      this.finishEntry(entry);
    }
  }

  private async speakChunks(
    chunks: string[],
    entry: SpeechQueueEntry,
    prepareMs: number,
    report: (timing: SpeechTiming | null) => void,
  ): Promise<void> {
    if (entry.generation !== this.generation) {
      report(null);

      return;
    }

    let nextAudio = this.synthesize(chunks[0] ?? '');
    let reported = false;

    for (let index = 0; index < chunks.length; index += 1) {
      if (entry.generation !== this.generation) {
        report(null);

        return;
      }

      const synthesized = await nextAudio;
      const following = chunks[index + 1];

      nextAudio = following ? this.synthesize(following) : Promise.resolve(null);

      if (!synthesized || entry.generation !== this.generation) {
        if (!reported) report({ prepareMs, synthesizeMs: null });

        reported = true;

        continue;
      }

      if (!reported) report({ prepareMs, synthesizeMs: synthesized.latencyMs });

      reported = true;

      const chunk = chunks[index] ?? '';

      entry.state = 'playing';
      entry.currentChunkChars = chunk.length;
      entry.playbackStartedAt = Date.now();
      entry.playbackDurationMs = wavDurationMs(synthesized.audio) ?? chunk.length * ESTIMATED_MS_PER_CHAR;
      entry.options.onState?.('playing');

      try {
        await this.options.play(synthesized.audio);
      } catch (error) {
        logger.warn('Voice playback failed', { tag: 'voice', data: error });
      }

      // ? Interrupted playback resolves through the same idle path as a
      // ? finished one; only count the chunk when it really played out.
      if (entry.generation === this.generation) entry.heardChars += chunk.length + 1;

      entry.currentChunkChars = 0;
      entry.playbackStartedAt = null;
      entry.playbackDurationMs = null;
      entry.state = 'synthesizing';
    }
  }

  private async synthesize(text: string): Promise<{ audio: Buffer; latencyMs: number } | null> {
    try {
      const result = await this.options.tts.synthesize({
        text,
        language: this.options.language,
        voiceId: this.options.voiceId,
      });

      logger.info(`Synthesized in ${result.latencyMs}ms: ${text}`, { tag: 'voice' });

      return { audio: result.audio, latencyMs: result.latencyMs };
    } catch (error) {
      // ! Speech is a layer over text. A failed chunk skips, the
      // ! written reply already landed in the text channel.
      logger.warn('Speech synthesis failed, skipping chunk', { tag: 'voice', data: error });

      return null;
    }
  }
}
