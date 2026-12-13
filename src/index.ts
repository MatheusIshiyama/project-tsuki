import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadEnv } from '@/config/env';
import { Brain } from '@/core/brain';
import { loadCharacter } from '@/core/character';
import { logger } from '@/core/logger';
import { openDatabase } from '@/database';
import { ChannelConfigRepository } from '@/database/channel-configs';
import { VoiceChannelRepository } from '@/database/voice-channels';
import { WorkspaceRepository } from '@/database/workspaces';
import { MemoryExtractor } from '@/memory/extraction';
import { LanceMemoryStore } from '@/memory/long-term';
import { MemoryReflector } from '@/memory/reflection';
import { ShortTermMemory } from '@/memory/short-term';
import { LocalEmbeddingProvider } from '@/providers/embedding/local';
import { LLMRouter } from '@/providers/llm';
import { OpenRouterProvider } from '@/providers/llm/openrouter';
import { LocalRerankerProvider } from '@/providers/reranker/local';
import { OpenAISTTProvider } from '@/providers/speech-to-text/openai';
import { DiscordSurface } from '@/surfaces/discord';
import { createEndpointJudge } from '@/surfaces/discord/voice/judge';

import type { ReflectionReport } from '@/memory/reflection/types';

async function bootstrap(): Promise<void> {
  const env = loadEnv();

  const character = await loadCharacter(env.CHARACTER_PATH);

  const llm = new LLMRouter([new OpenRouterProvider({ apiKey: env.OPENROUTER_API_KEY })]);

  const database = openDatabase({
    filePath: join(env.RUNTIME_PATH, 'tsuki.db'),
    migrationsPath: fileURLToPath(new URL('../drizzle', import.meta.url)),
  });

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

  const reflector = new MemoryReflector({
    llm,
    store: longTermMemory,
    model: env.LLM_MEMORY_MODEL || env.LLM_PERSONA_MODEL,
    characterName: character.name,
    stateFilePath: join(env.RUNTIME_PATH, 'memory', 'reflection-state.json'),
  });

  const brain = new Brain({
    character,
    llm,
    memory,
    longTermMemory,
    reranker,
    extractor,
    reflector,
    personaModel: env.LLM_PERSONA_MODEL,
  });

  const discord = new DiscordSurface({
    ownerId: env.DISCORD_OWNER_ID,
    token: env.DISCORD_TOKEN,
    characterName: character.name,
    language: character.language,
    stt: env.OPENAI_API_KEY ? new OpenAISTTProvider({ apiKey: env.OPENAI_API_KEY, model: env.OPENAI_STT_MODEL }) : null,
    judge: createEndpointJudge({
      llm,
      model: env.LLM_MEMORY_MODEL || env.LLM_PERSONA_MODEL,
      language: character.language,
    }),
    autoJoinVoice: env.VOICE_AUTO_JOIN,
    channelConfigs: new ChannelConfigRepository(database.db),
    workspaces: new WorkspaceRepository(database.db),
    voiceChannels: new VoiceChannelRepository(database.db),
    onChannelModeChange: (channelId): void => {
      memory.clearByPrefix(`discord:${channelId}:`);
      memory.clearByPrefix(`discord:${channelId}/`);
    },
    onReflectRequest: (): Promise<ReflectionReport> => reflector.reflectNow(),
  });

  const shutdown = async (): Promise<void> => {
    await discord.stop();

    database.close();

    process.exit(0);
  };

  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());

  await discord.start((message) => brain.handle(message));

  logger.success('Project Tsuki started', { tag: 'bootstrap' });
}

bootstrap().catch((error: unknown) => {
  logger.error('Failed to start Project Tsuki', { tag: 'bootstrap', data: error });

  process.exit(1);
});
