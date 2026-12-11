import { loadEnv } from '@/config/env';
import { logger } from '@/core/logger';
import { DiscordSurface } from '@/surfaces/discord';

import type { CharacterResponse, IncomingMessage } from '@/core/types';

async function handleMessage(message: IncomingMessage): Promise<CharacterResponse> {
  return {
    thought: null,
    speech: `echo: ${message.text}`,
    emotion: 'neutral',
    intensity: 0.5,
  };
}

async function bootstrap(): Promise<void> {
  const env = loadEnv();

  const discord = new DiscordSurface({
    ownerId: env.DISCORD_OWNER_ID,
    token: env.DISCORD_TOKEN,
  });

  await discord.start(handleMessage);

  logger.success('Project Tsuki started', { tag: 'bootstrap' });
}

bootstrap().catch((error: unknown) => {
  logger.error('Failed to start Project Tsuki', { tag: 'bootstrap', data: error });

  process.exit(1);
});
