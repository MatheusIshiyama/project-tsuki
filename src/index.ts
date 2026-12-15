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
import { QwenTTSProvider } from '@/providers/text-to-speech/qwen';
import { QwenServiceSupervisor } from '@/providers/text-to-speech/qwen/service';
import { DiscordSurface } from '@/surfaces/discord';
import { createEndpointJudge } from '@/surfaces/discord/voice/judge';
import { createLlmSpeechPreparer } from '@/surfaces/discord/voice/speech-preparer';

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

  if (character.voiceReferenceWarning) {
    logger.warn(character.voiceReferenceWarning, { tag: 'bootstrap' });
  }

  if (character.voiceModelWarning) {
    logger.warn(character.voiceModelWarning, { tag: 'bootstrap' });
  }

  const tts = env.TTS_PROVIDER === 'qwen' ? new QwenTTSProvider({ baseUrl: env.QWEN_TTS_URL }) : null;

  // ? One command runs bot and voice: when the service does not
  // ? answer health, the engine starts it and stops only the child
  // ? it spawned. A service already running stays untouched.
  const qwenService = tts
    ? new QwenServiceSupervisor({
        servicePath: env.QWEN_TTS_SERVICE_PATH,
        projectRoot: fileURLToPath(new URL('../', import.meta.url)),
        autostart: env.QWEN_TTS_AUTOSTART,
        probe: (): Promise<{ reachable: boolean; parentPid: number | null }> => tts.probeInfo(),
        log: (message): void => logger.info(message, { tag: 'qwen-tts' }),
        warn: (message): void => logger.warn(message, { tag: 'qwen-tts' }),
      })
    : null;

  // ? Voice warms up in the background: spawning the service and
  // ? loading her model can take minutes on first configure, and the
  // ? bot must answer in text long before that. Synthesize waits on
  // ? the in-flight configure inside the provider, so an early voice
  // ? turn queues behind warmup instead of racing a 409.
  let shuttingDown = false;

  const startVoice = async (): Promise<void> => {
    if (!tts?.configure) return;

    if (qwenService && !(await qwenService.ensureRunning())) return;

    try {
      const configured = await tts.configure({ reference: character.voiceReference, modelPath: character.voiceModelPath });

      logger.success(
        configured.mode === 'clone'
          ? `Voice ready: cloning the character reference${character.voiceModelPath ? ' on her voice model' : ''} (${configured.model})`
          : `Voice ready: default preset voice (${configured.model}). Add voice.mp3 and voice.txt to the character folder to clone her voice.`,
        { tag: 'bootstrap' },
      );
    } catch (error) {
      if (shuttingDown) return;

      logger.warn(
        'TTS_PROVIDER=qwen but the Qwen3-TTS service could not be configured. She replies in text only until it is fixed. Check the qwen-tts log lines above, or start it manually with: cd services/qwen-tts-faster and uv run server.py.',
        { tag: 'bootstrap', data: error },
      );
    }
  };

  if (tts) {
    logger.info('Voice service starting in the background. Text replies work now, voice joins when warmup ends.', {
      tag: 'bootstrap',
    });

    void startVoice();
  }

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
    tts,

    // ? Only wired when she can actually speak. The preparer uses
    // ? the cheap memory model and falls back to deterministic
    // ? cleanup on any failure, so voice never waits on it long.
    speechPreparer:
      env.VOICE_SPEECH_LLM && tts
        ? createLlmSpeechPreparer({
            llm,
            model: env.LLM_MEMORY_MODEL || env.LLM_PERSONA_MODEL,
            language: character.language,
          })
        : null,
    voiceId: character.voice.voiceId,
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
    shuttingDown = true;

    logger.info('Shutting down.', { tag: 'bootstrap' });

    // ? Voice first, synchronously: tsx watch kills this process
    // ? on Ctrl+C before async cleanup finishes, and the service
    // ? used to orphan on the port because its stop ran last.
    qwenService?.stopSync();

    // ? Discord gets five seconds, then the process leaves anyway.
    await Promise.race([discord.stop(), new Promise((resolve) => setTimeout(resolve, 5_000))]);

    database.close();

    logger.info('Shutdown complete. Voice service stopped with the bot.', { tag: 'bootstrap' });

    process.exit(0);
  };

  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());

  // ? Under tsx watch the bot is a forked child with an IPC
  // ? channel. Ctrl+C in cmd can end the batch job and the
  // ? watcher without SIGINT ever reaching this process, leaving
  // ? the bot orphaned with the voice service still holding the
  // ? port. The IPC channel closing is the watcher death notice
  // ? that cannot be swallowed, so it runs the same shutdown.
  // ? Production has no IPC channel and never arms this.
  if (process.send) process.once('disconnect', () => void shutdown());

  await discord.start((message) => brain.handle(message));

  logger.success('Project Tsuki started', { tag: 'bootstrap' });
}

bootstrap().catch((error: unknown) => {
  logger.error('Failed to start Project Tsuki', { tag: 'bootstrap', data: error });

  process.exit(1);
});
