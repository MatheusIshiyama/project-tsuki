import { z } from 'zod';

const envSchema = z.object({
  // ? Discord surface
  DISCORD_OWNER_ID: z.string().min(1),
  DISCORD_TOKEN: z.string().min(1),

  // ? LLM provider
  OPENROUTER_API_KEY: z.string().min(1),
  LLM_PERSONA_MODEL: z.string().min(1),

  // ? Character
  CHARACTER_PATH: z.string().default('characters/sample'),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return envSchema.parse(source);
}
