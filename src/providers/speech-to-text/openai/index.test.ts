import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { OpenAISTTProvider } from '@/providers/speech-to-text/openai';

import type { OpenAISocket } from '@/providers/speech-to-text/openai/types';
import type { STTUtterance } from '@/providers/speech-to-text/types';

const sessionUpdateSchema = z.object({
  type: z.string(),
  session: z.object({
    type: z.string(),
    audio: z.object({
      input: z.object({
        transcription: z.object({ model: z.string(), languages: z.array(z.string()), prompt: z.string(), keywords: z.array(z.string()) }),
        noise_reduction: z.object({ type: z.string() }),
        turn_detection: z.object({ type: z.string(), threshold: z.number(), silence_duration_ms: z.number() }),
      }),
    }),
  }),
});

const appendSchema = z.object({ type: z.string(), audio: z.string() });

class FakeSocket implements OpenAISocket {
  readyState = 1;
  sent: string[] = [];

  private listeners = new Map<string, ((arg: never) => void)[]>();

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.readyState = 3;
    this.emit('close', 1000);
  }

  ping(): void {
  }

  on(event: string, listener: (arg: never) => void): void {
    const list = this.listeners.get(event) ?? [];

    list.push(listener);
    this.listeners.set(event, list);
  }

  emit(event: string, arg: unknown): void {
    for (const listener of this.listeners.get(event) ?? []) listener(arg as never);
  }

  serverEvent(event: Record<string, unknown>): void {
    this.emit('message', Buffer.from(JSON.stringify(event)));
  }
}

interface FakeSession {
  socket: FakeSocket;
  session: Awaited<ReturnType<OpenAISTTProvider['openSession']>>;
}

async function openFake(
  utterances: STTUtterance[],
  activity?: { onSpeechStarted?: () => void; onSpeechStopped?: () => void },
): Promise<FakeSession> {
  const socket = new FakeSocket();
  const provider = new OpenAISTTProvider({
    apiKey: 'test-key',
    createSocket: (): FakeSocket => socket,
  });

  const opening = provider.openSession({
    language: 'pt-BR',
    prompt: 'Tsuki, Bravan',
    onUtterance: (utterance) => utterances.push(utterance),
    onSpeechStarted: activity?.onSpeechStarted,
    onSpeechStopped: activity?.onSpeechStopped,
  });

  socket.emit('open', undefined);

  const session = await opening;

  return { socket, session };
}

describe('OpenAISTTProvider', () => {
  it('configures a transcription session with server VAD on open', async () => {
    const { socket, session } = await openFake([]);

    const update = sessionUpdateSchema.parse(JSON.parse(socket.sent[0] ?? '{}'));

    expect(update.type).toBe('session.update');
    expect(update.session.type).toBe('transcription');
    expect(update.session.audio.input.transcription.model).toBe('gpt-transcribe');
    expect(update.session.audio.input.transcription.languages).toEqual(['pt']);
    expect(update.session.audio.input.turn_detection.type).toBe('server_vad');
    expect(update.session.audio.input.turn_detection.threshold).toBe(0.25);
    expect(update.session.audio.input.turn_detection.silence_duration_ms).toBe(1_500);
    expect(update.session.audio.input.noise_reduction.type).toBe('far_field');
    expect(update.session.audio.input.transcription.prompt).toBe('Tsuki, Bravan');
    expect(update.session.audio.input.transcription.keywords).toEqual(['Tsuki', 'Bravan']);

    await session.close();
  });

  it('appends resampled audio and emits utterances in committed order', async () => {
    const utterances: STTUtterance[] = [];
    const { socket, session } = await openFake(utterances);

    session.sendAudio(Buffer.alloc(48_000 * 4));

    const append = appendSchema.parse(JSON.parse(socket.sent[1] ?? '{}'));

    expect(append.type).toBe('input_audio_buffer.append');
    expect(Buffer.from(append.audio, 'base64').length).toBe(24_000 * 2);

    socket.serverEvent({ type: 'input_audio_buffer.committed', item_id: 'item-1' });
    socket.serverEvent({ type: 'input_audio_buffer.committed', item_id: 'item-2' });

    // ? Second turn completes first; it must wait for the first.
    socket.serverEvent({
      type: 'conversation.item.input_audio_transcription.completed',
      item_id: 'item-2',
      transcript: 'second',
      usage: { type: 'duration', seconds: 1.5 },
    });

    expect(utterances).toEqual([]);

    socket.serverEvent({
      type: 'conversation.item.input_audio_transcription.completed',
      item_id: 'item-1',
      transcript: 'first',
      usage: { type: 'duration', seconds: 2 },
    });

    expect(utterances.map((utterance) => utterance.text)).toEqual(['first', 'second']);
    expect(utterances[0]?.usageSeconds).toBe(2);

    await session.close();
  });

  it('reports VAD speech activity edges', async () => {
    const edges: string[] = [];
    const { socket, session } = await openFake([], {
      onSpeechStarted: (): void => {
        edges.push('started');
      },
      onSpeechStopped: (): void => {
        edges.push('stopped');
      },
    });

    socket.serverEvent({ type: 'input_audio_buffer.speech_started' });
    socket.serverEvent({ type: 'input_audio_buffer.speech_stopped' });

    expect(edges).toEqual(['started', 'stopped']);

    await session.close();
  });

  it('skips failed and empty turns without blocking the queue', async () => {
    const utterances: STTUtterance[] = [];
    const { socket, session } = await openFake(utterances);

    socket.serverEvent({ type: 'input_audio_buffer.committed', item_id: 'item-1' });
    socket.serverEvent({ type: 'input_audio_buffer.committed', item_id: 'item-2' });
    socket.serverEvent({ type: 'conversation.item.input_audio_transcription.failed', item_id: 'item-1', error: { message: 'nope' } });
    socket.serverEvent({ type: 'conversation.item.input_audio_transcription.completed', item_id: 'item-2', transcript: 'hello there' });

    expect(utterances.map((utterance) => utterance.text)).toEqual(['hello there']);

    await session.close();
  });
});
