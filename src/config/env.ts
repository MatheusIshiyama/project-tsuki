import { z } from 'zod';

const envSchema = z.object({
  // ? Character
  CHARACTER_PATH: z.string().default('characters/sample'),

  // ? Runtime
  RUNTIME_PATH: z.string().min(1).default('runtime'),

  // ? LLM provider
  OPENROUTER_API_KEY: z.string().min(1),
  LLM_PERSONA_MODEL: z.string().min(1),
  LLM_MEMORY_MODEL: z.string().optional(),

  // ? Speech-to-text provider
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_STT_MODEL: z.string().min(1).default('gpt-transcribe'),

  // ? Text-to-speech provider. Empty means she answers in text only.
  TTS_PROVIDER: z.enum(['', 'qwen']).default(''),
  QWEN_TTS_URL: z.string().min(1).default('http://127.0.0.1:8765'),

  // ? When true and the service does not answer health, the engine
  // ? starts it with uv run server.py and stops it on shutdown, so
  // ? one command runs bot and voice. False keeps the manual start.
  QWEN_TTS_AUTOSTART: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  QWEN_TTS_SERVICE_PATH: z.string().min(1).default('services/qwen-tts-faster'),

  // ? Discord surface
  DISCORD_OWNER_ID: z.string().min(1),
  DISCORD_TOKEN: z.string().min(1),
  VOICE_AUTO_JOIN: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),

  // ? LLM layer that expands abbreviations, numbers and symbols for
  // ? spoken delivery in the character language, one cheap call per
  // ? voice reply. False keeps deterministic generic cleanup only.
  VOICE_SPEECH_LLM: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return envSchema.parse(source);
}
