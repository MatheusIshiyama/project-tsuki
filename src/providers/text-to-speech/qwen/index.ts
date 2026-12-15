import { z } from 'zod';

import { TTSError } from '@/providers/text-to-speech/types';

import type { QwenTTSOptions } from '@/providers/text-to-speech/qwen/types';
import type {
  SynthesizeOptions,
  SynthesizedAudio,
  TTSCapabilities,
  TTSConfigureOptions,
  TTSConfigureResult,
  TTSProvider,
} from '@/providers/text-to-speech/types';

const DEFAULT_TIMEOUT_MS = 60_000;

// ? First configure may download about 4 GB of weights, so it gets a
// ? long leash. Later configures answer from cache in seconds.
const CONFIGURE_TIMEOUT_MS = 600_000;

// ? The service starts unconfigured and loads no model until the
// ? engine configures it, so health has three states: unconfigured
// ? (waiting), loading (weights downloading or loading), ok (ready).
const healthSchema = z.object({
  status: z.enum(['ok', 'unconfigured', 'loading']),
  model: z.string().nullable(),
  device: z.string(),
  mode: z.enum(['default', 'clone']).nullable(),
});

const configureSchema = z.object({
  status: z.literal('ok'),
  model: z.string(),
  device: z.string(),
  mode: z.enum(['default', 'clone']),
});

// ? Talks HTTP to the optional local Qwen3-TTS service in
// ? services/qwen-tts-faster. The service starts with no model loaded; the
// ? engine configures it at bootstrap with the character voice
// ? reference and voice model when she has them, or the default
// ? voice when she does not, and the right model loads once and
// ? stays warm. Without the service running, configure throws and
// ? voice replies stay text.
export class QwenTTSProvider implements TTSProvider {
  readonly name = 'qwen';

  readonly capabilities: TTSCapabilities = {
    streaming: false,
    voiceCloning: true,
  };

  private readonly options: QwenTTSOptions;

  constructor(options: QwenTTSOptions) {
    this.options = options;
  }

  async health(): Promise<boolean> {
    try {
      const response = await this.request('/health', { method: 'GET' }, 2_000);

      if (!response.ok) return false;

      const parsed = healthSchema.safeParse(await response.json());

      return parsed.success && parsed.data.status === 'ok';
    } catch {
      return false;
    }
  }

  async configure(options: TTSConfigureOptions): Promise<TTSConfigureResult> {
    let response: Response;

    try {
      response = await this.request(
        '/configure',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: options.reference ? 'clone' : 'default',
            reference_path: options.reference?.audioPath ?? '',
            reference_text: options.reference?.transcript ?? '',
            model_path: options.reference ? (options.modelPath ?? '') : '',
          }),
        },
        CONFIGURE_TIMEOUT_MS,
      );
    } catch (error) {
      throw new TTSError(
        'network',
        `Qwen3-TTS service unreachable. Start it with: cd services/qwen-tts-faster and uv run server.py. Cause: ${String(error)}`,
      );
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => '');

      throw new TTSError('unavailable', `Qwen3-TTS service refused configuration (${response.status}): ${detail}`);
    }

    const parsed = configureSchema.safeParse(await response.json());

    if (!parsed.success) throw new TTSError('unknown', 'Qwen3-TTS service returned an unexpected configure response');

    return { mode: parsed.data.mode, model: parsed.data.model };
  }

  async synthesize(options: SynthesizeOptions): Promise<SynthesizedAudio> {
    const startedAt = Date.now();

    let response: Response;

    try {
      response = await this.request('/synthesize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: options.text,
          language: options.language.split('-')[0] ?? options.language,
          voice_id: options.voiceId ?? '',
        }),
      });
    } catch (error) {
      throw new TTSError(
        'network',
        `Qwen3-TTS service unreachable. Start it with: cd services/qwen-tts-faster and uv run server.py. Cause: ${String(error)}`,
      );
    }

    if (!response.ok) throw new TTSError('unavailable', `Qwen3-TTS service returned ${response.status}`);

    const audio = Buffer.from(await response.arrayBuffer());

    if (audio.length === 0) throw new TTSError('unknown', 'Qwen3-TTS service returned empty audio');

    return {
      audio,
      contentType: response.headers.get('content-type') ?? 'audio/wav',
      latencyMs: Date.now() - startedAt,
    };
  }

  private request(path: string, init: RequestInit, timeoutMs = this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS): Promise<Response> {
    const fetchFn = this.options.fetchFn ?? fetch;
    const baseUrl = this.options.baseUrl.replace(/\/+$/, '');

    return fetchFn(`${baseUrl}${path}`, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });
  }
}
