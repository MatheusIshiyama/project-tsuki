import { join } from 'node:path';

import { loadEnv } from '@/config/env';
import { Brain } from '@/core/brain';
import { loadCharacter } from '@/core/character';
import { logger } from '@/core/logger';
import { MemoryExtractor } from '@/memory/extraction';
import { LanceMemoryStore } from '@/memory/long-term';
import { ShortTermMemory } from '@/memory/short-term';
import { LocalEmbeddingProvider } from '@/providers/embedding/local';
import { LLMRouter } from '@/providers/llm';
import { OpenRouterProvider } from '@/providers/llm/openrouter';
import { LocalRerankerProvider } from '@/providers/reranker/local';
import { DiscordSurface } from '@/surfaces/discord';

async function bootstrap(): Promise<void> {
  const env = loadEnv();

  const character = await loadCharacter(env.CHARACTER_PATH);

  const llm = new LLMRouter([new OpenRouterProvider({ apiKey: env.OPENROUTER_API_KEY })]);

  const memory = new ShortTermMemory({
    filePath: join(env.RUNTIME_PATH, 'memory', 'short-term.json'),
    maxTurns: 20,
    ttlMs: 6 * 60 * 60 * 1000,
  });

  await memory.load();

  const embedding = new LocalEmbeddingProvider({
    cachePath: join(env.RUNTIME_PATH, 'models'),
  });

  const longTermMemory = new LanceMemoryStore({
    directoryPath: join(env.RUNTIME_PATH, 'memory', 'long-term'),
    embedding,
  });

  const reranker = new LocalRerankerProvider({
    cachePath: join(env.RUNTIME_PATH, 'models'),
  });

  const extractor = new MemoryExtractor({
    llm,
    store: longTermMemory,
    model: env.LLM_MEMORY_MODEL || env.LLM_PERSONA_MODEL,
    characterName: character.name,
  });

  const brain = new Brain({
    character,
    llm,
    memory,
    longTermMemory,
    reranker,
    extractor,
    personaModel: env.LLM_PERSONA_MODEL,
  });

  const discord = new DiscordSurface({
    ownerId: env.DISCORD_OWNER_ID,
    token: env.DISCORD_TOKEN,
  });

  await discord.start((message) => brain.handle(message));

  logger.success('Project Tsuki started', { tag: 'bootstrap' });
}

bootstrap().catch((error: unknown) => {
  logger.error('Failed to start Project Tsuki', { tag: 'bootstrap', data: error });

  process.exit(1);
});
