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

  // ? Discord surface
  DISCORD_OWNER_ID: z.string().min(1),
  DISCORD_TOKEN: z.string().min(1),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return envSchema.parse(source);
}
