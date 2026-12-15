import { logger } from '@/core/logger';
import { chunkSpeech } from '@/surfaces/discord/voice/chunker';
import { prepareSpeechText } from '@/surfaces/discord/voice/prepare-speech';

import type { SpeechQueueOptions } from '@/surfaces/discord/voice/types';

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

  speak(text: string): void {
    const generation = this.generation;

    // ? Preparation runs inside the chain, so replies keep their
    // ? order and stop() during preparation still drops the reply.
    this.chain = this.chain.then(() => this.prepareAndSpeak(text, generation));
  }

  private async prepareAndSpeak(text: string, generation: number): Promise<void> {
    if (generation !== this.generation) return;

    // ? The text channel keeps the original reply; only the spoken
    // ? copy is cleaned of chat artifacts before synthesis. The
    // ? optional LLM layer then expands abbreviations, numbers and
    // ? symbols in the character language; it never throws, and a
    // ? failure here still falls back to the cleaned text.
    const cleaned = prepareSpeechText(text, { language: this.options.language });

    if (!cleaned) return;

    let prepared = cleaned;

    if (this.options.prepareSpeech) {
      try {
        prepared = await this.options.prepareSpeech(cleaned);
      } catch (error) {
        logger.warn('Speech preparation failed, speaking cleaned text', { tag: 'voice', data: error });
      }
    }

    if (generation !== this.generation) return;

    const chunks = chunkSpeech(prepared);

    if (chunks.length === 0) return;

    await this.speakChunks(chunks, generation);
  }

  stop(): void {
    this.generation += 1;
    this.options.stopPlayback();
  }

  private async speakChunks(chunks: string[], generation: number): Promise<void> {
    if (generation !== this.generation) return;

    let nextAudio: Promise<Buffer | null> | null = this.synthesize(chunks[0] ?? '');

    for (let index = 0; index < chunks.length; index += 1) {
      if (generation !== this.generation) return;

      const audio = await nextAudio;
      const following = chunks[index + 1];

      nextAudio = following ? this.synthesize(following) : null;

      if (!audio || generation !== this.generation) continue;

      try {
        await this.options.play(audio);
      } catch (error) {
        logger.warn('Voice playback failed', { tag: 'voice', data: error });
      }
    }
  }

  private async synthesize(text: string): Promise<Buffer | null> {
    try {
      const result = await this.options.tts.synthesize({
        text,
        language: this.options.language,
        voiceId: this.options.voiceId,
      });

      logger.info(`Synthesized in ${result.latencyMs}ms: ${text}`, { tag: 'voice' });

      return result.audio;
    } catch (error) {
      // ! Speech is a layer over text. A failed chunk skips, the
      // ! written reply already landed in the text channel.
      logger.warn('Speech synthesis failed, skipping chunk', { tag: 'voice', data: error });

      return null;
    }
  }
}
