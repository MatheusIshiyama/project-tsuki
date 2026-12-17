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

// ? First configure may download about 4 GB of weights.
const CONFIGURE_TIMEOUT_MS = 600_000;

// ? Health states: unconfigured (waiting), loading, ok (ready).
const healthSchema = z.object({
  status: z.enum(['ok', 'unconfigured', 'loading']),
  model: z.string().nullable(),
  device: z.string(),
  mode: z.enum(['default', 'clone']).nullable(),
  parent_pid: z.number().nullable().optional(),
});

const configureSchema = z.object({
  status: z.literal('ok'),
  model: z.string(),
  device: z.string(),
  mode: z.enum(['default', 'clone']),
});

export class QwenTTSProvider implements TTSProvider {
  readonly name = 'qwen';

  readonly capabilities: TTSCapabilities = {
    streaming: false,
    voiceCloning: true,
  };

  private readonly options: QwenTTSOptions;

  // ? Kept so a restarted service can be reconfigured on a 409.
  private lastConfigure: TTSConfigureOptions | null = null;

  // ? Boot configure runs in background; synthesize waits on this
  // ? instead of racing an unconfigured service into a 409.
  private configurePromise: Promise<TTSConfigureResult> | null = null;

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

  // ? Answers health at all, even unconfigured; health() means ready.
  async reachable(): Promise<boolean> {
    return (await this.probeInfo()).reachable;
  }

  async probeInfo(): Promise<{ reachable: boolean; parentPid: number | null }> {
    try {
      const response = await this.request('/health', { method: 'GET' }, 2_000);

      if (!response.ok) return { reachable: false, parentPid: null };

      const parsed = healthSchema.safeParse(await response.json());

      if (!parsed.success) return { reachable: false, parentPid: null };

      return { reachable: true, parentPid: parsed.data.parent_pid ?? null };
    } catch {
      return { reachable: false, parentPid: null };
    }
  }

  async configure(options: TTSConfigureOptions): Promise<TTSConfigureResult> {
    this.lastConfigure = options;

    if (this.configurePromise) return this.configurePromise;

    this.configurePromise = this.configureOnce(options).finally(() => {
      this.configurePromise = null;
    });

    return this.configurePromise;
  }

  private async configureOnce(options: TTSConfigureOptions): Promise<TTSConfigureResult> {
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
    // ? Wait out boot warmup; a failed configure falls through so the
    // ? attempt below surfaces the real error or reconfigures on 409.
    if (this.configurePromise) await this.configurePromise.catch(() => undefined);

    const startedAt = Date.now();

    const first = await this.synthesizeOnce(options);

    if (first.status !== 409 || !this.lastConfigure) return this.finishSynthesize(first, startedAt);

    // ? 409: service restarted and lost config. Reconfigure and retry
    // ? once; a second 409 is an error, never a loop.
    await this.configureOnce(this.lastConfigure);

    const second = await this.synthesizeOnce(options);

    return this.finishSynthesize(second, startedAt);
  }

  private async synthesizeOnce(options: SynthesizeOptions): Promise<Response> {
    try {
      return await this.request('/synthesize', {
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
  }

  private async finishSynthesize(response: Response, startedAt: number): Promise<SynthesizedAudio> {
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
