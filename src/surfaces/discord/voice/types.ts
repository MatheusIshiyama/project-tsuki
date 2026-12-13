import type { LLMProvider } from '@/providers/llm/types';
import type { STTProvider, STTSession, STTUtterance } from '@/providers/speech-to-text/types';
import type { MessageHandler } from '@/surfaces/types';
import type { AudioReceiveStream, VoiceConnection } from '@discordjs/voice';
import type { Guild, TextChannel, VoiceChannel } from 'discord.js';
import type { opus } from 'prism-media';

export interface DiscordVoiceOptions {
  ownerId: string;
  characterName: string;
  language: string;

  // ? Null when no STT key is configured. Joining then refuses with a
  // ? clear message instead of joining deaf.
  stt: STTProvider | null;

  // ? Endpoint judge for multi-message aggregation. Null disables the
  // ? judge; aggregation then flushes on the quiet timer alone.
  judge: EndpointJudge | null;
}

export interface VoiceJoinRequest {
  guild: Guild;
  voiceChannel: VoiceChannel;
  textChannel: TextChannel;
  ownerDisplayName: string;
}

export type VoiceJoinResult =
  | { status: 'joined'; voiceChannelId: string }
  | { status: 'moved'; voiceChannelId: string }
  | { status: 'already-joined'; voiceChannelId: string }
  | { status: 'no-stt' }
  | { status: 'failed'; reason: string };

export interface VoiceSession {
  guildId: string;
  voiceChannelId: string;
  textChannel: TextChannel;
  ownerDisplayName: string;
}

export interface ActiveVoiceSession extends VoiceSession {
  connection: VoiceConnection;
  sttSession: STTSession;
  opusStream: AudioReceiveStream | null;
  decoder: opus.Decoder | null;
  aggregator: UtteranceAggregator;
  queue: Promise<void>;
}

export type VoiceHandlerSetter = (handler: MessageHandler) => void;

export interface VoiceAutoJoinInput {
  autoJoinEnabled: boolean;
  memberId: string;
  ownerId: string;
  botId: string | null;
  oldChannelId: string | null;
  newChannelId: string | null;

  // ? Where she would answer if she follows him into the new channel,
  // ? resolved by the event: the text channel stored with an explicit
  // ? /config voice registration wins, workspace main is the fallback at
  // ? home, and null means neither applies, so she never auto-joins.
  answerChannelId: string | null;
  sessionVoiceChannelId: string | null;
}

export type VoiceAutoJoinDecision =
  | { action: 'join'; voiceChannelId: string; answerChannelId: string }
  | { action: 'move'; voiceChannelId: string; answerChannelId: string }
  | { action: 'leave' }
  | { action: 'none' };

export type VoiceFollowSource = 'event' | 'boot';

// ? One observation of the owner voice state, from a live
// ? VoiceStateUpdate or from the boot scan after a restart. Both feed
// ? the same follow logic, so recovery cannot drift from the event path.
export interface VoiceFollowInput {
  guild: Guild;
  memberId: string;
  oldChannelId: string | null;
  newChannelId: string | null;
  voiceChannel: VoiceChannel | null;
  ownerDisplayName: string;
  source: VoiceFollowSource;
}

// ? Several finished utterances spoken as one thought, joined into the
// ? single message the brain answers. Usage seconds are summed across
// ? the parts; latency is the last part, the one that closed the turn.
export interface AggregatedUtterance {
  text: string;
  parts: number;
  latencyMs?: number;
  usageSeconds?: number;
}

export type AggregatedUtteranceHandler = (aggregated: AggregatedUtterance) => void;

// ? Injectable clock and timers, so aggregation timing is testable
// ? without waiting real seconds.
// ? Scheduling returns its own cancel function, so no timer handle type
// ? leaks into the contract.
export type AggregatorSchedule = (callback: () => void, delayMs: number) => () => void;
export type AggregatorNow = () => number;

export interface UtteranceAggregatorOptions {
  quietWindowMs: number;
  incompleteWaitMs: number;
  maxWaitMs: number;
  maxJudgeCalls: number;
  judge?: EndpointJudge | null;
  onFlush: AggregatedUtteranceHandler;
  schedule?: AggregatorSchedule;
  now?: AggregatorNow;
}

// ? Decides whether accumulated speech is a finished thought. True
// ? flushes now, false waits for more. Throwing means the judge could
// ? not decide; the aggregator falls back to the timer.
export type EndpointJudge = (text: string) => Promise<boolean>;

export interface EndpointJudgeOptions {
  llm: Pick<LLMProvider, 'complete'>;
  model: string;
  language: string;
}

export interface UtteranceAggregator {
  readonly pendingParts: number;

  add(utterance: STTUtterance): void;

  notePartial(): void;

  flush(): void;

  discard(): void;
}
