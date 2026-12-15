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

  it('reconfigures once and retries when synthesize answers 409 after a service restart', async () => {
    const paths: string[] = [];
    let synthesizes = 0;

    const fetchFn: QwenFetch = async (url) => {
      paths.push(url);

      if (url.endsWith('/configure')) {
        return Response.json({ status: 'ok', model: 'Qwen/Qwen3-TTS-12Hz-1.7B-Base', device: 'cuda', mode: 'clone' });
      }

      synthesizes += 1;

      if (synthesizes === 1) return new Response('unconfigured', { status: 409 });

      return new Response(Buffer.from('wav-bytes'), { status: 200, headers: { 'content-type': 'audio/wav' } });
    };

    const provider = new QwenTTSProvider({ baseUrl: 'http://x', fetchFn });

    await provider.configure({
      reference: { audioPath: '/characters/sample/voice.mp3', transcript: 'Hello, this is my voice.' },
    });

    const result = await provider.synthesize({ text: 'Hello again.', language: 'en' });

    expect(result.audio.toString()).toBe('wav-bytes');
    expect(paths.filter((path) => path.endsWith('/configure'))).toHaveLength(2);
    expect(synthesizes).toBe(2);
  });

  it('surfaces a second 409 instead of looping', async () => {
    let synthesizes = 0;

    const fetchFn: QwenFetch = async (url) => {
      if (url.endsWith('/configure')) {
        return Response.json({ status: 'ok', model: 'Qwen/Qwen3-TTS-12Hz-1.7B-Base', device: 'cuda', mode: 'clone' });
      }

      synthesizes += 1;

      return new Response('unconfigured', { status: 409 });
    };

    const provider = new QwenTTSProvider({ baseUrl: 'http://x', fetchFn });

    await provider.configure({ reference: null });

    await expect(provider.synthesize({ text: 'Hello.', language: 'en' })).rejects.toMatchObject({ kind: 'unavailable' });
    expect(synthesizes).toBe(2);
  });

  it('waits for a background configure instead of racing it', async () => {
    const calls: string[] = [];
    let releaseConfigure: () => void = () => undefined;

    const fetchFn: QwenFetch = async (url) => {
      calls.push(url);

      if (url.endsWith('/configure')) {
        await new Promise<void>((resolve) => {
          releaseConfigure = resolve;
        });

        return Response.json({ status: 'ok', model: 'm', device: 'cuda', mode: 'default' });
      }

      return new Response(Buffer.from('wav'), { status: 200, headers: { 'content-type': 'audio/wav' } });
    };

    const provider = new QwenTTSProvider({ baseUrl: 'http://x', fetchFn });
    const configuring = provider.configure({ reference: null });
    const synthesizing = provider.synthesize({ text: 'Hello.', language: 'en' });

    await Promise.resolve();
    await Promise.resolve();

    expect(calls).toEqual(['http://x/configure']);

    releaseConfigure();

    await configuring;
    await synthesizing;

    expect(calls).toEqual(['http://x/configure', 'http://x/synthesize']);
  });
});
