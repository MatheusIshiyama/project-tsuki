import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { z } from 'zod';

import type { Character } from '@/core/types';

const characterConfigSchema = z.object({
  name: z.string().min(1),
  language: z.string().min(1),
  voice: z.object({
    provider: z.string().min(1),
    voiceId: z.string(),
    speed: z.number().positive(),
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

export async function loadCharacter(path: string): Promise<Character> {
  const soul = await readFile(join(path, 'soul.md'), 'utf-8');

  const configRaw = await readFile(join(path, 'character.json'), 'utf-8');

  const config = characterConfigSchema.parse(JSON.parse(configRaw));

  return {
    name: config.name,
    language: config.language,
    soul,
    voice: config.voice,
    expressions: config.expressions,
  };
}
