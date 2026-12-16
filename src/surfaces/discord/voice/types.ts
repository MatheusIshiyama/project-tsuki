import type { LLMProvider } from '@/providers/llm/types';
import type { STTProvider, STTSession, STTUtterance } from '@/providers/speech-to-text/types';
import type { TTSProvider } from '@/providers/text-to-speech/types';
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

  // ? Null when no TTS provider is configured. She still listens and
  // ? answers in text, joining muted.
  tts: TTSProvider | null;

  // ? Optional LLM layer that prepares reply text for spoken
  // ? delivery in the character language. Null means deterministic
  // ? generic cleanup only.
  speechPreparer: SpeechPreparer | null;
  voiceId: string;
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
  speech: SpeechQueue | null;
  queue: Promise<void>;
}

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
  timing?: VoiceAggregationTiming;
}

// ? How long aggregation held the thought before flushing, and how
// ? much of that was endpoint judge calls. Feeds the per-turn
// ? latency line, so tuning starts from numbers, not feel.
export interface VoiceAggregationTiming {
  waitMs: number;
  judgeMs: number;
}

// ? One voice turn, stage by stage, from the silence that closed his
// ? speech to the moment she starts speaking. Null means the stage
// ? did not run, for example text only replies.
export interface VoiceTurnTiming {
  sttSilenceMs: number;
  sttMs: number | null;
  aggregationMs: number;
  judgeMs: number;
  brainMs: number;
  prepareMs: number | null;
  synthesizeMs: number | null;
  totalMs: number;
}

// ? Speech preparation and first chunk synthesis, measured by the
// ? queue. Resolves when playback starts, not when it ends.
export interface SpeechTiming {
  prepareMs: number;
  synthesizeMs: number | null;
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

  // ? Shorter quiet window for buffered text the gate reads as
  // ? clearly complete. It flushes after this window with no judge
  // ? call, so short commands stay fast.
  fastQuietWindowMs: number;
  incompleteWaitMs: number;
  maxWaitMs: number;
  maxJudgeCalls: number;
  judge?: EndpointJudge | null;
  onFlush: AggregatedUtteranceHandler;
  schedule?: AggregatorSchedule;
  now?: AggregatorNow;
}

// ? Why buffered speech is ambiguous enough to pay for an endpoint
// ? judge call. Null from the gate means it clearly reads as a
// ? finished short thought, so it flushes on the fast window and
// ? the judge is skipped.
export type EndpointJudgeReason =
  | 'trailing-word'
  | 'hesitation'
  | 'open-punctuation'
  | 'open-question'
  | 'fragment'
  | 'long-thought'
  | 'no-closing-punctuation';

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

export type AudioPlayHandler = (audio: Buffer) => Promise<void>;

export interface PrepareSpeechTextOptions {
  // ? Character language code, for example pt-BR. Only the code and
  // ? link placeholders and percent/ampersand localize in this
  // ? generic pass; words themselves never change here.
  language?: string;
}

// ? Why a cleaned reply is worth an LLM speech preparation call.
// ? Null from the gate means clean prose that synthesis reads fine
// ? as written, so the call is skipped and the turn stays fast.
export type SpeechPreparationReason = 'digit' | 'symbol' | 'acronym' | 'abbreviation';

// ? Prepares already cleaned reply text for spoken delivery in the
// ? character language. Implementations must never throw: on any
// ? failure they return the input unchanged, so she still speaks.
export type SpeechPreparer = (text: string) => Promise<string>;

export interface LlmSpeechPreparerOptions {
  llm: Pick<LLMProvider, 'complete'>;
  model: string;
  language: string;

  // ? Hard cap on the preparation call. Voice latency budget is
  // ? tight, so a slow answer loses to the deterministic text.
  timeoutMs?: number;
}

export interface SpeechQueueOptions {
  tts: TTSProvider;
  language: string;
  prepareSpeech?: SpeechPreparer | null;
  voiceId?: string;
  play: AudioPlayHandler;
  stopPlayback: () => void;
}

export interface SpeechQueue {
  // ? Resolves with stage timings when playback starts, or null when
  // ? the reply was dropped, empty, or failed to synthesize.
  speak(text: string): Promise<SpeechTiming | null>;

  stop(): void;
}
