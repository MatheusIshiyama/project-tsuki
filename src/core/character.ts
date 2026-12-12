import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Character } from '@/core/types';

export async function loadCharacter(path: string): Promise<Character> {
  const soul = await readFile(join(path, 'soul.md'), 'utf-8');

  const configRaw = await readFile(join(path, 'character.json'), 'utf-8');

  const config = JSON.parse(configRaw) as { name: string };

  return {
    name: config.name,
    soul,
  };
}
