import { z } from 'zod';

const envSchema = z.object({
  DISCORD_OWNER_ID: z.string().min(1),
  DISCORD_TOKEN: z.string().min(1),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  return envSchema.parse(source);
}
