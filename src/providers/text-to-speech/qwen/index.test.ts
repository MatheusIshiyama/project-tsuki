import { describe, expect, it } from 'vitest';

import { QwenTTSProvider } from '@/providers/text-to-speech/qwen';

import type { QwenFetch } from '@/providers/text-to-speech/qwen/types';

describe('QwenTTSProvider', () => {
  it('posts text and language to the service and returns wav bytes', async () => {
    const calls: { url: string; body: string }[] = [];

    const fetchFn: QwenFetch = async (url, init) => {
      calls.push({ url, body: String(init?.body ?? '') });

      return new Response(Buffer.from('wav-bytes'), {
        status: 200,
        headers: { 'content-type': 'audio/wav' },
      });
    };

    const provider = new QwenTTSProvider({ baseUrl: 'http://127.0.0.1:8765/', fetchFn });
    const result = await provider.synthesize({ text: 'Hello there.', language: 'pt-BR' });

    expect(calls[0]?.url).toBe('http://127.0.0.1:8765/synthesize');
    expect(JSON.parse(calls[0]?.body ?? '{}')).toMatchObject({ text: 'Hello there.', language: 'pt' });
    expect(result.audio.toString()).toBe('wav-bytes');
    expect(result.contentType).toBe('audio/wav');
  });

  it('reports health only when the service answers ok', async () => {
    const up: QwenFetch = async () =>
      Response.json({ status: 'ok', model: 'Qwen/Qwen3-TTS-12Hz-1.7B-Base', device: 'cuda', mode: 'clone' });
    const down: QwenFetch = async () => {
      throw new Error('connection refused');
    };

    await expect(new QwenTTSProvider({ baseUrl: 'http://x', fetchFn: up }).health()).resolves.toBe(true);
    await expect(new QwenTTSProvider({ baseUrl: 'http://x', fetchFn: down }).health()).resolves.toBe(false);
  });

  it('configures clone mode with the character reference', async () => {
    const calls: { url: string; body: string }[] = [];

    const fetchFn: QwenFetch = async (url, init) => {
      calls.push({ url, body: String(init?.body ?? '') });

      return Response.json({ status: 'ok', model: 'Qwen/Qwen3-TTS-12Hz-1.7B-Base', device: 'cuda', mode: 'clone' });
    };

    const provider = new QwenTTSProvider({ baseUrl: 'http://127.0.0.1:8765', fetchFn });
    const result = await provider.configure({
      reference: { audioPath: '/characters/sample/voice.mp3', transcript: 'Hello, this is my voice.' },
    });

    expect(calls[0]?.url).toBe('http://127.0.0.1:8765/configure');
    expect(JSON.parse(calls[0]?.body ?? '{}')).toEqual({
      mode: 'clone',
      reference_path: '/characters/sample/voice.mp3',
      reference_text: 'Hello, this is my voice.',
      model_path: '',
    });
    expect(result).toEqual({ mode: 'clone', model: 'Qwen/Qwen3-TTS-12Hz-1.7B-Base' });
  });

  it('configures clone mode on the character voice model when she has one', async () => {
    const calls: { url: string; body: string }[] = [];

    const fetchFn: QwenFetch = async (url, init) => {
      calls.push({ url, body: String(init?.body ?? '') });

      return Response.json({ status: 'ok', model: '/characters/sample/voice-model', device: 'cuda', mode: 'clone' });
    };

    const provider = new QwenTTSProvider({ baseUrl: 'http://127.0.0.1:8765', fetchFn });
    const result = await provider.configure({
      reference: { audioPath: '/characters/sample/voice.mp3', transcript: 'Hello, this is my voice.' },
      modelPath: '/characters/sample/voice-model',
    });

    expect(JSON.parse(calls[0]?.body ?? '{}')).toMatchObject({ mode: 'clone', model_path: '/characters/sample/voice-model' });
    expect(result.model).toBe('/characters/sample/voice-model');
  });

  it('configures default mode without a reference', async () => {
    const fetchFn: QwenFetch = async () =>
      Response.json({ status: 'ok', model: 'Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice', device: 'cuda', mode: 'default' });

    const provider = new QwenTTSProvider({ baseUrl: 'http://x', fetchFn });

    await expect(provider.configure({ reference: null })).resolves.toMatchObject({ mode: 'default' });
  });

  it('never sends a voice model in default mode', async () => {
    const calls: { url: string; body: string }[] = [];

    const fetchFn: QwenFetch = async (url, init) => {
      calls.push({ url, body: String(init?.body ?? '') });

      return Response.json({ status: 'ok', model: 'Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice', device: 'cuda', mode: 'default' });
    };

    const provider = new QwenTTSProvider({ baseUrl: 'http://x', fetchFn });

    await provider.configure({ reference: null, modelPath: '/characters/sample/voice-model' });

    expect(JSON.parse(calls[0]?.body ?? '{}')).toMatchObject({ mode: 'default', model_path: '' });
  });

  it('reports health false while the service is unconfigured', async () => {
    const waiting: QwenFetch = async () => Response.json({ status: 'unconfigured', model: null, device: 'cuda', mode: null });

    await expect(new QwenTTSProvider({ baseUrl: 'http://x', fetchFn: waiting }).health()).resolves.toBe(false);
  });

  it('throws a typed error when synthesis fails', async () => {
    const fetchFn: QwenFetch = async () => new Response('busy', { status: 503 });
    const provider = new QwenTTSProvider({ baseUrl: 'http://x', fetchFn });

    await expect(provider.synthesize({ text: 'Hello.', language: 'en' })).rejects.toMatchObject({
      kind: 'unavailable',
    });
  });
});
