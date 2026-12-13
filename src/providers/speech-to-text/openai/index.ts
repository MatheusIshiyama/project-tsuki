import WebSocket from 'ws';
import { z } from 'zod';

import { logger } from '@/core/logger';
import { resampleDiscordToMono24k } from '@/providers/speech-to-text/audio';
import { STTError } from '@/providers/speech-to-text/types';

import type { OpenAISocket, OpenAISTTOptions } from '@/providers/speech-to-text/openai/types';
import type { STTCapabilities, STTProvider, STTSession, STTSessionOptions, STTUtterance } from '@/providers/speech-to-text/types';

// ? Transcription intent, no model in the URL: a model URL would open a
// ? conversation session and reject the transcription update.
const OPENAI_REALTIME_URL = 'wss://api.openai.com/v1/realtime?intent=transcription';

// ? Committed-turn model with server VAD. Billed by speech duration at
// ? $0.0045 per minute; silence the VAD filters out is not billed. The
// ? live model costs about four times more and has no server VAD.
const DEFAULT_MODEL = 'gpt-transcribe';

const SILENCE_CHUNK_MS = 100;
const SILENCE_TAIL_MS = 2_100;
const PING_MS = 20_000;
const SESSION_ROTATE_MS = 55 * 60 * 1000;
const MAX_BACKOFF_MS = 30_000;

const eventSchema = z.object({
  type: z.string(),
  item_id: z.string().optional(),
  delta: z.string().optional(),
  transcript: z.string().optional(),
  usage: z
    .object({
      type: z.string(),
      seconds: z.number().optional(),
    })
    .optional(),
  error: z
    .object({
      message: z.string().optional(),
      code: z.string().nullable().optional(),
    })
    .optional(),
});

type OpenAIEvent = z.infer<typeof eventSchema>;

// ? Streaming-first provider: one realtime transcription session per
// ? voice session. Discord stops sending packets in silence, so after
// ? real audio we append a short silence tail, which is what lets the
// ? server VAD see the turn end, like the continuous stream in the old
// ? maay-ai did.
export class OpenAISTTProvider implements STTProvider {
  readonly name = 'openai';

  readonly capabilities: STTCapabilities = {
    streaming: true,
    partials: true,
  };

  private readonly options: OpenAISTTOptions;

  constructor(options: OpenAISTTOptions) {
    this.options = options;
  }

  async openSession(options: STTSessionOptions): Promise<STTSession> {
    const session = new OpenAISession(this.options, options);

    await session.connect();

    return session;
  }
}

class OpenAISession implements STTSession {
  private readonly providerOptions: OpenAISTTOptions;
  private readonly options: STTSessionOptions;

  private socket: OpenAISocket | null = null;
  private closed = false;
  private backoffMs = 1_000;
  private lastAudioAt = 0;
  private silenceSentMs = 0;
  private speechStoppedAt = 0;

  private readonly committedOrder: string[] = [];
  private readonly completed = new Map<string, STTUtterance>();
  private readonly failed = new Set<string>();

  private silenceTimer: NodeJS.Timeout | null = null;
  private pingTimer: NodeJS.Timeout | null = null;
  private rotateTimer: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;

  constructor(providerOptions: OpenAISTTOptions, options: STTSessionOptions) {
    this.providerOptions = providerOptions;
    this.options = options;
  }

  async connect(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const socket = this.createSocket();
      let settled = false;

      socket.on('open', () => {
        this.sendSessionUpdate(socket);
        this.startTimers(socket);

        if (!settled) {
          settled = true;
          resolve();
        }
      });

      socket.on('message', (data) => this.handleMessage(data));

      socket.on('error', (error) => {
        logger.warn('OpenAI transcription socket error', { tag: 'stt', data: error });

        if (!settled) {
          settled = true;
          reject(new STTError('network', `OpenAI transcription connection failed: ${error.message}`));
        }
      });

      socket.on('close', (code) => {
        if (!settled) {
          settled = true;
          reject(new STTError(code === 1008 || code === 4001 ? 'auth' : 'network', `OpenAI transcription closed with code ${code}`));

          return;
        }

        this.handleClose(code);
      });

      this.socket = socket;
    });
  }

  sendAudio(chunk: Buffer): void {
    if (this.closed || !this.socket || this.socket.readyState !== WebSocket.OPEN) return;

    const mono = resampleDiscordToMono24k(chunk);

    if (mono.length === 0) return;

    this.lastAudioAt = Date.now();
    this.silenceSentMs = 0;

    this.send({ type: 'input_audio_buffer.append', audio: mono.toString('base64') });
  }

  async close(): Promise<void> {
    this.closed = true;

    this.clearTimers();

    this.socket?.close();
    this.socket = null;
  }

  private createSocket(): OpenAISocket {
    if (this.providerOptions.createSocket) {
      return this.providerOptions.createSocket(OPENAI_REALTIME_URL, {
        Authorization: `Bearer ${this.providerOptions.apiKey}`,
      });
    }

    return new WebSocket(OPENAI_REALTIME_URL, {
      headers: {
        Authorization: `Bearer ${this.providerOptions.apiKey}`,
      },
    });
  }

  private sendSessionUpdate(socket: OpenAISocket): void {
    const language = this.options.language.split('-')[0] ?? this.options.language;

    socket.send(
      JSON.stringify({
        type: 'session.update',
        session: {
          type: 'transcription',
          audio: {
            input: {
              format: { type: 'audio/pcm', rate: 24000 },
              transcription: {
                model: this.providerOptions.model ?? DEFAULT_MODEL,
                languages: [language],
                ...(this.options.prompt
                  ? {
                      prompt: this.options.prompt,
                      keywords: this.options.prompt.split(',').map((keyword) => keyword.trim()),
                    }
                  : {}),
              },
              noise_reduction: { type: 'far_field' },
              turn_detection: {
                type: 'server_vad',
                threshold: 0.25,
                prefix_padding_ms: 300,
                silence_duration_ms: 1_500,
              },
            },
          },
        },
      }),
    );
  }

  private send(event: Record<string, string>): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return;

    this.socket.send(JSON.stringify(event));
  }

  private startTimers(socket: OpenAISocket): void {
    this.clearTimers();

    // ? Discord sends nothing in silence. Append silence for a little
    // ? over a second after the last real chunk so server VAD can close
    // ? the turn, then stop: an idle session sends nothing.
    this.silenceTimer = setInterval(() => {
      if (this.closed || this.lastAudioAt === 0) return;
      if (Date.now() - this.lastAudioAt < SILENCE_CHUNK_MS) return;
      if (this.silenceSentMs >= SILENCE_TAIL_MS) return;

      const silence = Buffer.alloc(((24_000 * SILENCE_CHUNK_MS) / 1000) * 2);

      this.silenceSentMs += SILENCE_CHUNK_MS;

      this.send({ type: 'input_audio_buffer.append', audio: silence.toString('base64') });
    }, SILENCE_CHUNK_MS);

    this.pingTimer = setInterval(() => {
      if (socket.readyState === WebSocket.OPEN) socket.ping();
    }, PING_MS);

    // ? Realtime sessions cap at 60 minutes. Rotate before that; the
    // ? reconnect path opens a fresh session with the same config.
    this.rotateTimer = setTimeout(() => {
      logger.info('Rotating OpenAI transcription session before the 60 minute cap', { tag: 'stt' });

      socket.close();
    }, SESSION_ROTATE_MS);
  }

  private clearTimers(): void {
    if (this.silenceTimer) clearInterval(this.silenceTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    if (this.rotateTimer) clearTimeout(this.rotateTimer);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);

    this.silenceTimer = null;
    this.pingTimer = null;
    this.rotateTimer = null;
    this.reconnectTimer = null;
  }

  private handleClose(code: number): void {
    this.clearTimers();
    this.socket = null;

    if (this.closed) return;

    // ! A dropped socket loses uncommitted audio and session context.
    // ! Reconnect with backoff; committed turns are never resent, so
    // ! nothing is billed or transcribed twice.
    logger.warn(`OpenAI transcription closed (${code}), reconnecting in ${this.backoffMs}ms`, { tag: 'stt' });

    this.options.onError?.(new STTError('network', `OpenAI transcription connection closed (${code}), reconnecting`));

    this.reconnectTimer = setTimeout(() => {
      this.backoffMs = Math.min(this.backoffMs * 2, MAX_BACKOFF_MS);

      this.connect().catch((error: unknown) => {
        logger.error('OpenAI transcription reconnect failed', { tag: 'stt', data: error });

        this.handleClose(0);
      });
    }, this.backoffMs);
  }

  private handleMessage(data: Buffer): void {
    let parsed: unknown;

    try {
      parsed = JSON.parse(data.toString());
    } catch {
      return;
    }

    const result = eventSchema.safeParse(parsed);

    if (!result.success) return;

    const event = result.data;

    this.backoffMs = 1_000;

    if (event.type === 'input_audio_buffer.speech_stopped') {
      this.speechStoppedAt = Date.now();

      return;
    }

    if (event.type === 'input_audio_buffer.committed' && event.item_id) {
      this.committedOrder.push(event.item_id);
      this.releaseInOrder();

      return;
    }

    if (event.type === 'conversation.item.input_audio_transcription.delta' && event.delta) {
      this.options.onPartial?.(event.delta);

      return;
    }

    if (event.type === 'conversation.item.input_audio_transcription.completed' && event.item_id) {
      this.completed.set(event.item_id, this.toUtterance(event));
      this.releaseInOrder();

      return;
    }

    if (event.type === 'conversation.item.input_audio_transcription.failed' && event.item_id) {
      this.failed.add(event.item_id);

      logger.warn('OpenAI transcription turn failed', { tag: 'stt', data: event.error?.message });
      this.releaseInOrder();

      return;
    }

    if (event.type === 'error') {
      const message = event.error?.message ?? 'OpenAI transcription error';

      logger.warn(`OpenAI transcription error: ${message}`, { tag: 'stt' });
      this.options.onError?.(new STTError('unknown', message));
    }
  }

  private toUtterance(event: OpenAIEvent): STTUtterance {
    return {
      text: (event.transcript ?? '').trim(),
      ...(this.speechStoppedAt > 0 ? { latencyMs: Date.now() - this.speechStoppedAt } : {}),
      ...(event.usage?.type === 'duration' && event.usage.seconds !== undefined ? { usageSeconds: event.usage.seconds } : {}),
    };
  }

  // ? Completion order across turns is not guaranteed. Release only the
  // ? head of the committed queue, so answers stay in speaking order.
  private releaseInOrder(): void {
    while (this.committedOrder.length > 0) {
      const head = this.committedOrder[0];

      if (!head) return;

      if (this.failed.has(head)) {
        this.failed.delete(head);
        this.committedOrder.shift();

        continue;
      }

      const utterance = this.completed.get(head);

      if (!utterance) return;

      this.completed.delete(head);
      this.committedOrder.shift();

      if (utterance.text.length >= 2) this.options.onUtterance(utterance);
    }
  }
}
