import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { loadCharacter } from '@/core/character';

async function characterDir(files: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'tsuki-character-'));

  await writeFile(join(dir, 'soul.md'), 'A sample soul.');
  await writeFile(
    join(dir, 'character.json'),
    JSON.stringify({
      name: 'Sample',
      language: 'en',
      voice: { voiceId: '' },
      expressions: {
        neutral: '',
        happy: '',
        excited: '',
        sad: '',
        angry: '',
        surprised: '',
        sleepy: '',
        teasing: '',
        soft: '',
      },
    }),
  );

  for (const [name, content] of Object.entries(files)) {
    await writeFile(join(dir, name), content);
  }

  return dir;
}

async function voiceModelDir(dir: string, files: Record<string, string>): Promise<void> {
  await mkdir(join(dir, 'voice-model'));

  for (const [name, content] of Object.entries(files)) {
    await writeFile(join(dir, 'voice-model', name), content);
  }
}

const completeModel = {
  'config.json': JSON.stringify({ tts_model_type: 'base' }),
  'model.safetensors': 'fake-weights',
};

describe('loadCharacter voice reference', () => {
  it('loads voice.mp3 and voice.txt from the character folder', async () => {
    const dir = await characterDir({ 'voice.mp3': 'fake-audio', 'voice.txt': 'Hello, this is my voice.\n' });
    const character = await loadCharacter(dir);

    expect(character.voiceReference).toEqual({
      audioPath: join(dir, 'voice.mp3'),
      transcript: 'Hello, this is my voice.',
    });
    expect(character.voiceReferenceWarning).toBeNull();
  });

  it('uses the default voice when neither file exists', async () => {
    const character = await loadCharacter(await characterDir({}));

    expect(character.voiceReference).toBeNull();
    expect(character.voiceReferenceWarning).toBeNull();
  });

  it('warns and falls back when only half of the pair exists', async () => {
    const audioOnly = await loadCharacter(await characterDir({ 'voice.mp3': 'fake-audio' }));
    const textOnly = await loadCharacter(await characterDir({ 'voice.txt': 'Hello.' }));

    expect(audioOnly.voiceReference).toBeNull();
    expect(audioOnly.voiceReferenceWarning).toContain('voice.txt');
    expect(textOnly.voiceReference).toBeNull();
    expect(textOnly.voiceReferenceWarning).toContain('voice.mp3');
  });
});

describe('loadCharacter voice model', () => {
  it('has no voice model when the folder is absent', async () => {
    const character = await loadCharacter(await characterDir({ 'voice.mp3': 'fake-audio', 'voice.txt': 'Hello.' }));

    expect(character.voiceModelPath).toBeNull();
    expect(character.voiceModelWarning).toBeNull();
  });

  it('loads a complete voice-model checkpoint beside the reference', async () => {
    const dir = await characterDir({ 'voice.mp3': 'fake-audio', 'voice.txt': 'Hello.' });

    await voiceModelDir(dir, completeModel);

    const character = await loadCharacter(dir);

    expect(character.voiceModelPath).toBe(join(dir, 'voice-model'));
    expect(character.voiceModelWarning).toBeNull();
  });

  it('warns and falls back when voice-model is incomplete', async () => {
    const empty = await characterDir({ 'voice.mp3': 'fake-audio', 'voice.txt': 'Hello.' });

    await voiceModelDir(empty, {});

    const noWeights = await characterDir({ 'voice.mp3': 'fake-audio', 'voice.txt': 'Hello.' });

    await voiceModelDir(noWeights, { 'config.json': JSON.stringify({ tts_model_type: 'base' }) });

    for (const dir of [empty, noWeights]) {
      const character = await loadCharacter(dir);

      expect(character.voiceModelPath).toBeNull();
      expect(character.voiceModelWarning).toContain('voice-model');
    }
  });

  it('warns and falls back when voice-model is not Base format', async () => {
    const dir = await characterDir({ 'voice.mp3': 'fake-audio', 'voice.txt': 'Hello.' });

    await voiceModelDir(dir, {
      'config.json': JSON.stringify({ tts_model_type: 'custom_voice' }),
      'model.safetensors': 'fake-weights',
    });

    const character = await loadCharacter(dir);

    expect(character.voiceModelPath).toBeNull();
    expect(character.voiceModelWarning).toContain('tts_model_type=custom_voice');
  });

  it('warns when a voice model has no reference to clone from', async () => {
    const dir = await characterDir({});

    await voiceModelDir(dir, completeModel);

    const character = await loadCharacter(dir);

    expect(character.voiceModelPath).toBe(join(dir, 'voice-model'));
    expect(character.voiceModelWarning).toContain('clone mode');
  });
});
