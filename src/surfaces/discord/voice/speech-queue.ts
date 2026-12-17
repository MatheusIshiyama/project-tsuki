import { logger } from '@/core/logger';
import { prepareSpeechText } from '@/core/prepare-speech';
import { chunkSpeech } from '@/surfaces/discord/voice/chunker';

import type { SpeechQueueOptions, SpeechTiming } from '@/surfaces/discord/voice/types';

// ? Each reply synthesizes whole; only very large replies split into
// ? balanced chunks. stop() drops playback and everything pending.
export class SpeechQueue {
  private readonly options: SpeechQueueOptions;
  private chain: Promise<void> = Promise.resolve();
  private generation = 0;

  constructor(options: SpeechQueueOptions) {
    this.options = options;
  }

  speak(text: string): Promise<SpeechTiming | null> {
    const generation = this.generation;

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
    this.chain = this.chain.then(() => this.prepareAndSpeak(text, generation, report));

    return started;
  }

  private async prepareAndSpeak(text: string, generation: number, report: (timing: SpeechTiming | null) => void): Promise<void> {
    if (generation !== this.generation) {
      report(null);

      return;
    }

    const prepareStartedAt = Date.now();

    // ? Only the spoken copy is cleaned; the text reply stays original.
    // ? Preparation failure falls back to the cleaned text.
    const cleaned = prepareSpeechText(text, { language: this.options.language });

    if (!cleaned) {
      report(null);

      return;
    }

    let prepared = cleaned;

    if (this.options.prepareSpeech) {
      try {
        prepared = await this.options.prepareSpeech(cleaned);
      } catch (error) {
        logger.warn('Speech preparation failed, speaking cleaned text', { tag: 'voice', data: error });
      }
    }

    const prepareMs = Date.now() - prepareStartedAt;

    if (generation !== this.generation) {
      report(null);

      return;
    }

    const chunks = chunkSpeech(prepared);

    if (chunks.length === 0) {
      report(null);

      return;
    }

    await this.speakChunks(chunks, generation, prepareMs, report);
  }

  stop(): void {
    this.generation += 1;
    this.options.stopPlayback();
  }

  private async speakChunks(
    chunks: string[],
    generation: number,
    prepareMs: number,
    report: (timing: SpeechTiming | null) => void,
  ): Promise<void> {
    if (generation !== this.generation) {
      report(null);

      return;
    }

    let nextAudio = this.synthesize(chunks[0] ?? '');
    let reported = false;

    for (let index = 0; index < chunks.length; index += 1) {
      if (generation !== this.generation) {
        report(null);

        return;
      }

      const synthesized = await nextAudio;
      const following = chunks[index + 1];

      nextAudio = following ? this.synthesize(following) : Promise.resolve(null);

      if (!synthesized || generation !== this.generation) {
        if (!reported) report({ prepareMs, synthesizeMs: null });

        reported = true;

        continue;
      }

      if (!reported) report({ prepareMs, synthesizeMs: synthesized.latencyMs });

      reported = true;

      try {
        await this.options.play(synthesized.audio);
      } catch (error) {
        logger.warn('Voice playback failed', { tag: 'voice', data: error });
      }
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
