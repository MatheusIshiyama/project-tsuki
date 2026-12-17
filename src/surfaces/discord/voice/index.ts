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
import { createSustainedSpeechTrigger } from '@/surfaces/discord/voice/barge-in';
import { VOICE_AGGREGATION, VOICE_BARGE_IN } from '@/surfaces/discord/voice/config';
import { SpeechQueue } from '@/surfaces/discord/voice/speech-queue';
import { formatVoiceTurnTiming } from '@/surfaces/discord/voice/timing';

import type { IncomingMessage } from '@/core/types';
import type {
  ActiveVoiceSession,
  ActiveVoiceTurn,
  AggregatedUtterance,
  DiscordVoiceOptions,
  SpeechTiming,
  VoiceJoinRequest,
  VoiceJoinResult,
} from '@/surfaces/discord/voice/types';
import type { MessageHandler } from '@/surfaces/types';

// ? Owner audio flows into one STT session; replies land in text and,
// ? with TTS configured, in voice. Without TTS she joins muted.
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

      // ? Moving within a guild reuses the connection, so STT survives.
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
        // ! Only owner audio reaches the STT session, so only the owner
        // ! can take the floor back. Live chat never cuts her off.
        onSpeechStarted: () => {
          session.bargeIn.speechStarted();
        },
        onSpeechStopped: () => {
          session.bargeIn.speechStopped();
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
        turns: [],
        nextTurnId: 1,
        bargeIn: createSustainedSpeechTrigger({
          delayMs: VOICE_BARGE_IN.sustainedSpeechMs,
          onTrigger: (): void => this.interrupt(session),
        }),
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

    session.bargeIn.cancel();

    // ? Flush pending speech first, so it still gets a text answer.
    session.speech?.stop();
    session.aggregator.flush();
    session.opusStream?.destroy();
    session.decoder?.destroy();

    void session.sttSession.close();
  }

  // ? Owner speech sustained past the trigger window cuts every turn
  // ? still in flight: generating replies get discarded on return,
  // ? synthesizing and playing ones drop here with what was heard.
  private interrupt(session: ActiveVoiceSession): void {
    const active = session.turns.filter((turn) => !turn.interrupted);

    if (active.length === 0) return;

    const speechInterruptions = session.speech?.interrupt() ?? [];
    const speaking = active.filter((turn) => turn.state !== 'generating');

    speaking.forEach((turn, index) => {
      turn.interrupted = true;
      this.reportInterrupted(session, turn, speechInterruptions[index]?.heardRatio ?? 0);
      this.removeTurn(session, turn);
    });

    for (const turn of active) turn.interrupted = true;

    logger.info(
      `Barge-in: interrupted ${active.length} turn(s) (${active.map((turn) => turn.state).join(', ')})`,
      { tag: 'voice' },
    );
  }

  private reportInterrupted(session: ActiveVoiceSession, turn: ActiveVoiceTurn, heardRatio: number): void {
    this.options.onInterrupted?.({
      conversationId: session.textChannel.id,
      text: turn.text,
      speech: turn.speech,
      heardRatio,
    });
  }

  private removeTurn(session: ActiveVoiceSession, turn: ActiveVoiceTurn): void {
    const index = session.turns.indexOf(turn);

    if (index >= 0) session.turns.splice(index, 1);
  }

  // ? One subscription per session; the provider handles silence.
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

    const turn: ActiveVoiceTurn = {
      id: session.nextTurnId,
      state: 'generating',
      text: null,
      speech: null,
      interrupted: false,
    };

    session.nextTurnId += 1;
    session.turns.push(turn);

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

      turn.text = response.text;
      turn.speech = response.speech;

      // ? Cut off while generating: the reply never posts or plays, and
      // ? memory drops it to nothing heard. His interrupting utterance
      // ? is already aggregating and answers next.
      if (turn.interrupted) {
        this.reportInterrupted(session, turn, 0);
        this.removeTurn(session, turn);

        return;
      }

      if (response.text) {
        await session.textChannel.send({
          content: response.text,
          allowedMentions: { parse: [] },
        });

        if (turn.interrupted) {
          this.reportInterrupted(session, turn, 0);
          this.removeTurn(session, turn);

          return;
        }

        let speechTiming: SpeechTiming | null = null;

        if (session.speech && response.speech) {
          turn.state = 'synthesizing';

          speechTiming = await session.speech.speak(response.speech, {
            onState: (state): void => {
              turn.state = state;
            },
            onDone: (): void => this.removeTurn(session, turn),
          });
        } else {
          this.removeTurn(session, turn);
        }

        if (turn.interrupted) return;

        // ? Aggregation includes judge time; total runs to playback start, or
        // ? to the text reply when she cannot speak.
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
      } else {
        this.removeTurn(session, turn);
      }
    } catch (error) {
      this.removeTurn(session, turn);

      logger.error('Failed to process voice utterance', { tag: 'voice', data: error });
    }
  }
}
