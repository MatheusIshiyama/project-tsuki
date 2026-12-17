import { z } from 'zod';

const envSchema = z.object({
  CHARACTER_PATH: z.string().default('characters/sample'),

  RUNTIME_PATH: z.string().min(1).default('runtime'),

  OPENROUTER_API_KEY: z.string().min(1),
  LLM_PERSONA_MODEL: z.string().min(1),
  LLM_MEMORY_MODEL: z.string().optional(),

  OPENAI_API_KEY: z.string().optional(),
  OPENAI_STT_MODEL: z.string().min(1).default('gpt-transcribe'),

  // ? Text-to-speech provider. Empty means she answers in text only.
  TTS_PROVIDER: z.enum(['', 'qwen']).default(''),
  QWEN_TTS_URL: z.string().min(1).default('http://127.0.0.1:8765'),

  // ? True starts the service when health fails and stops it on shutdown.
  QWEN_TTS_AUTOSTART: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  QWEN_TTS_SERVICE_PATH: z.string().min(1).default('services/qwen-tts-faster'),

  DISCORD_OWNER_ID: z.string().min(1),
  DISCORD_TOKEN: z.string().min(1),
  VOICE_AUTO_JOIN: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),

  // ? False keeps deterministic cleanup only, no LLM speech expansion.
  VOICE_SPEECH_LLM: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return envSchema.parse(source);
}
