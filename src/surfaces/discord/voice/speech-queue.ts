import { logger } from '@/core/logger';
import { chunkSpeech } from '@/surfaces/discord/voice/chunker';
import { prepareSpeechText } from '@/surfaces/discord/voice/prepare-speech';

import type { SpeechQueueOptions, SpeechTiming } from '@/surfaces/discord/voice/types';

// ? Speaks each reply whole, one synthesis per reply. Sentence
// ? chunking was removed after the first live test on 2026-12-13:
// ? short phrases gave the voice clone too little context and her
// ? identity drifted between chunks. Only extremely large replies
// ? split, into balanced large chunks (see chunker), pipelined so
// ? chunk N plays while N+1 synthesizes. Replies queue in order, one
// ? voice at a time. stop() is the kill switch: current playback
// ? ends, pending chunks and replies drop. Barge-in, interrupting
// ? her mid-reply because the owner spoke, is step 3.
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

    // ? Preparation runs inside the chain, so replies keep their
    // ? order and stop() during preparation still drops the reply.
    // ? The returned promise resolves when playback starts, so the
    // ? caller can log the turn without waiting for her to finish.
    this.chain = this.chain.then(() => this.prepareAndSpeak(text, generation, report));

    return started;
  }

  private async prepareAndSpeak(text: string, generation: number, report: (timing: SpeechTiming | null) => void): Promise<void> {
    if (generation !== this.generation) {
      report(null);

      return;
    }

    const prepareStartedAt = Date.now();

    // ? The text channel keeps the original reply; only the spoken
    // ? copy is cleaned of chat artifacts before synthesis. The
    // ? optional LLM layer then expands abbreviations, numbers and
    // ? symbols in the character language; it never throws, and a
    // ? failure here still falls back to the cleaned text.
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
