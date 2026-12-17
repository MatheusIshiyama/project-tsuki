import { access, readFile, readdir, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { z } from 'zod';

import type { Character, VoiceModelResult, VoiceReferenceResult } from '@/core/types';

const characterConfigSchema = z.object({
  name: z.string().min(1),
  language: z.string().min(1),
  voice: z.object({
    voiceId: z.string(),
  }),
  expressions: z.object({
    neutral: z.string(),
    happy: z.string(),
    excited: z.string(),
    sad: z.string(),
    angry: z.string(),
    surprised: z.string(),
    sleepy: z.string(),
    teasing: z.string(),
    soft: z.string(),
  }),
});

// ? voice.mp3 plus voice.txt (exact transcript) in the character folder clone
// ? that voice. Half a pair warns instead of crashing: the files are optional.
async function loadVoiceReference(path: string): Promise<VoiceReferenceResult> {
  const audioPath = resolve(join(path, 'voice.mp3'));
  const transcriptPath = join(path, 'voice.txt');

  const [hasAudio, transcript] = await Promise.all([
    access(audioPath).then(
      () => true,
      () => false,
    ),
    readFile(transcriptPath, 'utf-8').catch(() => null),
  ]);

  if (!hasAudio && transcript === null) return { reference: null, warning: null };

  if (!hasAudio) {
    return {
      reference: null,
      warning: `Found voice.txt but no voice.mp3 in ${path}. She speaks with the default voice.`,
    };
  }

  if (transcript === null || !transcript.trim()) {
    return {
      reference: null,
      warning: `Found voice.mp3 but voice.txt is missing or empty in ${path}. Add the exact transcript of the clip. She speaks with the default voice.`,
    };
  }

  return { reference: { audioPath, transcript: transcript.trim() }, warning: null };
}

// ? A voice-model/ folder in the character folder is the opt-in, no config
// ? points at it. Incomplete warns and falls back to stock, caught at bootstrap.
async function loadVoiceModel(path: string): Promise<VoiceModelResult> {
  const modelPath = resolve(join(path, 'voice-model'));
  const info = await stat(modelPath).catch(() => null);

  if (!info) return { modelPath: null, warning: null };

  if (!info.isDirectory()) {
    return {
      modelPath: null,
      warning: `Found voice-model in ${path} but it is not a folder. She clones on the stock Base model.`,
    };
  }

  const [configRaw, files] = await Promise.all([
    readFile(join(modelPath, 'config.json'), 'utf-8').catch(() => null),
    readdir(modelPath).catch((): string[] => []),
  ]);

  if (configRaw === null || !files.some((file) => file.endsWith('.safetensors'))) {
    return {
      modelPath: null,
      warning: `Found voice-model in ${path} but it is incomplete: a merged checkpoint needs config.json and its .safetensors weights. She clones on the stock Base model.`,
    };
  }

  let modelType: unknown;

  try {
    modelType = z.object({ tts_model_type: z.unknown().optional() }).parse(JSON.parse(configRaw)).tts_model_type;
  } catch {
    return {
      modelPath: null,
      warning: `Found voice-model in ${path} but its config.json is not valid JSON. She clones on the stock Base model.`,
    };
  }

  if (modelType !== undefined && modelType !== 'base') {
    return {
      modelPath: null,
      warning: `Found voice-model in ${path} but it is tts_model_type=${String(modelType)}, and cloning needs a Base-format checkpoint. She clones on the stock Base model.`,
    };
  }

  return { modelPath, warning: null };
}

export async function loadCharacter(path: string): Promise<Character> {
  const soul = await readFile(join(path, 'soul.md'), 'utf-8');

  const configRaw = await readFile(join(path, 'character.json'), 'utf-8');

  const config = characterConfigSchema.parse(JSON.parse(configRaw));
  const [voice, model] = await Promise.all([loadVoiceReference(path), loadVoiceModel(path)]);

  // ? The model only applies in clone mode; without the reference pair it would
  // ? silently do nothing, so warn instead of letting it look broken.
  const voiceModelWarning =
    model.warning ??
    (model.modelPath && !voice.reference
      ? `Found voice-model in ${path} but no voice.mp3 and voice.txt pair to clone from. The model only applies in clone mode, so she speaks with the default voice.`
      : null);

  return {
    name: config.name,
    language: config.language,
    soul,
    voice: config.voice,
    voiceReference: voice.reference,
    voiceReferenceWarning: voice.warning,
    voiceModelPath: model.modelPath,
    voiceModelWarning,
    expressions: config.expressions,
  };
}
