import { Readable } from 'node:stream';

import {
  AudioPlayerStatus,
  EndBehaviorType,
  StreamType,
  VoiceConnectionStatus,
  createAudioPlayer,
  createAudioResource,
  entersState,
  joinVoiceChannel,
} from '@discordjs/voice';
import { opus } from 'prism-media';

import { logger } from '@/core/logger';
import { DISCORD_CHANNELS, DISCORD_SAMPLE_RATE } from '@/providers/speech-to-text/audio';
import { VoiceUtteranceAggregator } from '@/surfaces/discord/voice/aggregator';
import { VOICE_AGGREGATION } from '@/surfaces/discord/voice/config';
import { SpeechQueue } from '@/surfaces/discord/voice/speech-queue';
import { formatVoiceTurnTiming } from '@/surfaces/discord/voice/timing';

import type { IncomingMessage } from '@/core/types';
import type {
  ActiveVoiceSession,
  AggregatedUtterance,
  DiscordVoiceOptions,
  VoiceJoinRequest,
  VoiceJoinResult,
} from '@/surfaces/discord/voice/types';
import type { MessageHandler } from '@/surfaces/types';

// ? She listens and speaks. Owner audio flows continuously into one
// ? STT session; the provider owns turn detection and emits finished
// ? utterances. Replies land in text and, when a TTS provider is
// ? configured, also in voice, synthesized whole so the cloned
// ? voice holds its identity, splitting only extremely large
// ? replies. Without TTS she joins muted and answers in text only.
export class DiscordVoice {
  private readonly options: DiscordVoiceOptions;
  private readonly sessions = new Map<string, ActiveVoiceSession>();
  private handler: MessageHandler | null = null;

  constructor(options: DiscordVoiceOptions) {
    this.options = options;
  }

  setHandler(handler: MessageHandler): void {
    this.handler = handler;
  }

  async join(request: VoiceJoinRequest): Promise<VoiceJoinResult> {
    const stt = this.options.stt;

    if (!stt) return { status: 'no-stt' };

    const existing = this.sessions.get(request.guild.id);

    if (existing) {
      existing.textChannel = request.textChannel;
      existing.ownerDisplayName = request.ownerDisplayName;

      if (existing.voiceChannelId === request.voiceChannel.id) {
        return { status: 'already-joined', voiceChannelId: existing.voiceChannelId };
      }

      // ? Same guild, new channel: joinVoiceChannel reuses the connection
      // ? and moves her, so the receiver and STT session survive.
      joinVoiceChannel({
        channelId: request.voiceChannel.id,
        guildId: request.guild.id,
        adapterCreator: request.guild.voiceAdapterCreator,
        selfDeaf: false,
        selfMute: !this.options.tts,
      });

      existing.voiceChannelId = request.voiceChannel.id;

      logger.success(`Moved to voice channel ${request.voiceChannel.id}`, { tag: 'voice' });

      return { status: 'moved', voiceChannelId: existing.voiceChannelId };
    }

    const connection = joinVoiceChannel({
      channelId: request.voiceChannel.id,
      guildId: request.guild.id,
      adapterCreator: request.guild.voiceAdapterCreator,
      selfDeaf: false,
      selfMute: !this.options.tts,
    });

    try {
      await entersState(connection, VoiceConnectionStatus.Ready, 10_000);
    } catch (error) {
      connection.destroy();

      logger.error('Voice connection never became ready', { tag: 'voice', data: error });

      return { status: 'failed', reason: 'Voice connection timed out. Check the Connect and Speak permissions.' };
    }

    let session: ActiveVoiceSession;

    try {
      const sttSession = await stt.openSession({
        language: this.options.language,
        prompt: `${this.options.characterName}, ${request.ownerDisplayName}`,
        onUtterance: (utterance) => {
          logger.info(`Heard: ${utterance.text}`, { tag: 'voice' });

          void session.textChannel.sendTyping().catch(() => undefined);
          session.aggregator.add(utterance);
        },
        onPartial: () => {
          session.aggregator.notePartial();
        },
        onError: (error) => {
          logger.warn(`STT session error: ${error.message}`, { tag: 'voice' });
        },
      });

      session = {
        guildId: request.guild.id,
        voiceChannelId: request.voiceChannel.id,
        textChannel: request.textChannel,
        ownerDisplayName: request.ownerDisplayName,
        connection,
        sttSession,
        opusStream: null,
        decoder: null,
        aggregator: new VoiceUtteranceAggregator({
          ...VOICE_AGGREGATION,
          judge: this.options.judge,
          onFlush: (aggregated): void => {
            session.queue = session.queue.then(() => this.process(session, aggregated));
          },
        }),
        speech: null,
        queue: Promise.resolve(),
      };

      if (this.options.tts) {
        const player = createAudioPlayer();

        connection.subscribe(player);

        session.speech = new SpeechQueue({
          tts: this.options.tts,
          language: this.options.language,
          prepareSpeech: this.options.speechPreparer,
          voiceId: this.options.voiceId,
          play: (audio): Promise<void> => this.playAudio(player, audio),
          stopPlayback: (): void => {
            player.stop(true);
          },
        });
      }
    } catch (error) {
      connection.destroy();

      logger.error('Failed to open STT session', { tag: 'voice', data: error });

      return { status: 'failed', reason: 'Speech-to-text connection failed. Check OPENAI_API_KEY and the logs.' };
    }

    this.sessions.set(request.guild.id, session);

    connection.receiver.speaking.on('start', (userId) => {
      // ! Owner only. Everyone else in the channel is conversation she
      // ! happens to hear, never input, never memory.
      if (userId !== this.options.ownerId) return;

      this.startStreaming(session);
    });

    connection.on(VoiceConnectionStatus.Disconnected, () => {
      logger.warn('Voice connection disconnected', { tag: 'voice' });

      this.closeSession(request.guild.id);
    });

    logger.success(`Listening in voice channel ${request.voiceChannel.id}`, { tag: 'voice' });

    return { status: 'joined', voiceChannelId: request.voiceChannel.id };
  }

  sessionVoiceChannelId(guildId: string): string | null {
    return this.sessions.get(guildId)?.voiceChannelId ?? null;
  }

  leave(guildId: string): boolean {
    const session = this.sessions.get(guildId);

    if (!session) return false;

    this.closeSession(guildId);
    session.connection.destroy();

    logger.info('Left voice channel', { tag: 'voice' });

    return true;
  }

  stopAll(): void {
    for (const guildId of [...this.sessions.keys()]) this.leave(guildId);
  }

  private closeSession(guildId: string): void {
    const session = this.sessions.get(guildId);

    if (!session) return;

    this.sessions.delete(guildId);

    // ? Flush pending speech before closing: what he already said gets
    // ? its answer in text even as she leaves the channel.
    session.speech?.stop();
    session.aggregator.flush();
    session.opusStream?.destroy();
    session.decoder?.destroy();

    void session.sttSession.close();
  }

  // ? One continuous subscription for the whole voice session. Discord
  // ? sends packets only while he speaks; the provider handles the
  // ? silence between turns.
  private startStreaming(session: ActiveVoiceSession): void {
    if (session.opusStream) return;

    const opusStream = session.connection.receiver.subscribe(this.options.ownerId, {
      end: { behavior: EndBehaviorType.Manual },
    });

    const decoder = new opus.Decoder({
      frameSize: 960,
      channels: DISCORD_CHANNELS,
      rate: DISCORD_SAMPLE_RATE,
    });

    session.opusStream = opusStream;
    session.decoder = decoder;

    opusStream.pipe(decoder);

    decoder.on('data', (chunk: Buffer) => {
      session.sttSession.sendAudio(chunk);
    });

    decoder.on('error', (error) => {
      logger.warn('Opus decode failed', { tag: 'voice', data: error });
    });

    opusStream.on('end', () => {
      session.opusStream = null;
      session.decoder = null;
    });
  }

  private playAudio(player: ReturnType<typeof createAudioPlayer>, audio: Buffer): Promise<void> {
    return new Promise((resolve) => {
      const resource = createAudioResource(Readable.from(audio), { inputType: StreamType.Arbitrary });

      const done = (): void => {
        player.off(AudioPlayerStatus.Idle, done);
        player.off('error', done);
        resolve();
      };

      player.once(AudioPlayerStatus.Idle, done);
      player.once('error', done);
      player.play(resource);
    });
  }

  private async process(session: ActiveVoiceSession, utterance: AggregatedUtterance): Promise<void> {
    const handler = this.handler;

    if (!handler) return;

    const processStartedAt = Date.now();

    try {
      const usage = utterance.usageSeconds !== undefined ? `, ${utterance.usageSeconds.toFixed(1)}s billed` : '';
      const latency = utterance.latencyMs !== undefined ? ` in ${utterance.latencyMs}ms` : '';

      logger.info(`Transcribed${latency}${usage}, ${utterance.parts} part(s): ${utterance.text}`, { tag: 'voice' });

      const incoming: IncomingMessage = {
        surface: 'discord',
        conversationId: session.textChannel.id,
        // ! Voice is owner only for now, so it is personal by definition.
        // ! Live mode voice, with an audience, is a later decision.
        mode: 'personal',
        author: {
          id: this.options.ownerId,
          displayName: session.ownerDisplayName,
          isOwner: true,
        },
        text: utterance.text,
        priority: 10,
        receivedAt: new Date(),
      };

      const brainStartedAt = Date.now();
      const response = await handler(incoming);
      const brainMs = Date.now() - brainStartedAt;

      if (response.text) {
        await session.textChannel.send({
          content: response.text,
          allowedMentions: { parse: [] },
        });

        const speechTiming = session.speech && response.speech ? await session.speech.speak(response.speech) : null;

        // ? Silence is the fixed VAD window that closed his turn,
        // ? aggregation includes the judge, and the rest is measured.
        // ? Total runs to playback start, or to the text reply when
        // ? she cannot speak.
        const aggregationMs = utterance.timing?.waitMs ?? 0;

        logger.info(
          formatVoiceTurnTiming({
            sttSilenceMs: 1_500,
            sttMs: utterance.latencyMs ?? null,
            aggregationMs,
            judgeMs: utterance.timing?.judgeMs ?? 0,
            brainMs,
            prepareMs: speechTiming?.prepareMs ?? null,
            synthesizeMs: speechTiming?.synthesizeMs ?? null,
            totalMs: 1_500 + (utterance.latencyMs ?? 0) + aggregationMs + (Date.now() - processStartedAt),
          }),
          { tag: 'voice' },
        );
      }
    } catch (error) {
      logger.error('Failed to process voice utterance', { tag: 'voice', data: error });
    }
  }
}
