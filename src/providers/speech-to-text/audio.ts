// ? Discord voice arrives as 48 kHz stereo s16le PCM after opus decode.
// ? Streaming transcription APIs want 24 kHz mono. Downmix and decimate
// ? by two in code, no ffmpeg anywhere.

export const DISCORD_SAMPLE_RATE = 48_000;
export const DISCORD_CHANNELS = 2;

export function resampleDiscordToMono24k(pcmStereo: Buffer): Buffer {
  const frameBytes = DISCORD_CHANNELS * 2;
  const frames = Math.floor(pcmStereo.length / frameBytes);
  const outputFrames = Math.floor(frames / 2);
  const mono = Buffer.alloc(outputFrames * 2);

  for (let frame = 0; frame < outputFrames; frame += 1) {
    // ? Average the two stereo frames being merged, both channels, so
    // ? decimation does not alias as harshly as dropping samples.
    let sum = 0;

    for (let offset = 0; offset < 2; offset += 1) {
      const base = (frame * 2 + offset) * frameBytes;

      sum += pcmStereo.readInt16LE(base) + pcmStereo.readInt16LE(base + 2);
    }

    mono.writeInt16LE(Math.round(sum / 4), frame * 2);
  }

  return mono;
}
