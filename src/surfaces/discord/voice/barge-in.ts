import type { SustainedSpeechTrigger, SustainedSpeechTriggerOptions } from '@/surfaces/discord/voice/types';

// ? A cough or a laugh crosses the VAD too. Only speech that stays up
// ? for the whole window counts as the owner taking the floor back.
export function createSustainedSpeechTrigger(options: SustainedSpeechTriggerOptions): SustainedSpeechTrigger {
  const schedule =
    options.schedule ??
    ((callback: () => void, delayMs: number): (() => void) => {
      const timer = setTimeout(callback, delayMs);

      return (): void => clearTimeout(timer);
    });

  let cancelPending: (() => void) | null = null;

  const cancel = (): void => {
    cancelPending?.();
    cancelPending = null;
  };

  return {
    speechStarted(): void {
      if (cancelPending) return;

      cancelPending = schedule(() => {
        cancelPending = null;
        options.onTrigger();
      }, options.delayMs);
    },

    speechStopped(): void {
      cancel();
    },

    cancel,
  };
}

// ? Keep only whole sentences the owner actually heard. A sentence that
// ? was still playing when the cut landed does not count as said.
export function truncateToHeardSentences(text: string, heardRatio: number): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();

  if (!cleaned || heardRatio <= 0) return '';
  if (heardRatio >= 1) return cleaned;

  const sentences = (cleaned.match(/[^.!?…]+[.!?…]+["')\]]*|[^.!?…]+$/g) ?? [cleaned])
    .map((sentence) => sentence.trim())
    .filter(Boolean);

  const heardChars = cleaned.length * heardRatio;
  const heard: string[] = [];

  let covered = 0;

  for (const sentence of sentences) {
    covered += sentence.length + (heard.length > 0 ? 1 : 0);

    if (covered > heardChars) break;

    heard.push(sentence);
  }

  return heard.join(' ');
}

// ? Playback position needs a total. WAV carries it in the header;
// ? anything else returns null and the caller estimates from text.
export function wavDurationMs(audio: Buffer): number | null {
  if (audio.length < 44) return null;
  if (audio.toString('ascii', 0, 4) !== 'RIFF' || audio.toString('ascii', 8, 12) !== 'WAVE') return null;

  let byteRate: number | null = null;
  let offset = 12;

  while (offset + 8 <= audio.length) {
    const chunkId = audio.toString('ascii', offset, offset + 4);
    const chunkSize = audio.readUInt32LE(offset + 4);
    const chunkStart = offset + 8;

    if (chunkId === 'fmt ' && chunkSize >= 16 && chunkStart + 16 <= audio.length) {
      byteRate = audio.readUInt32LE(chunkStart + 8);
    }

    if (chunkId === 'data') {
      if (!byteRate) return null;

      return (chunkSize / byteRate) * 1000;
    }

    // ? Chunks are word aligned; odd sizes carry one pad byte.
    offset = chunkStart + chunkSize + (chunkSize % 2);
  }

  return null;
}
