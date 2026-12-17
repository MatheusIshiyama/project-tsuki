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

  // ? Null without an STT key; joining then refuses instead of deaf.
  stt: STTProvider | null;

  // ? Null disables the judge; aggregation flushes on the timer alone.
  judge: EndpointJudge | null;

  // ? Null without TTS; she listens and answers in text, muted.
  tts: TTSProvider | null;

  // ? Null means deterministic cleanup only, no LLM preparation.
  speechPreparer: SpeechPreparer | null;
  voiceId: string;

  // ? Null keeps the cut local; memory then keeps the full reply.
  onInterrupted: VoiceInterruptedHandler | null;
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
  turns: ActiveVoiceTurn[];
  nextTurnId: number;
  bargeIn: SustainedSpeechTrigger;
}

export interface VoiceAutoJoinInput {
  autoJoinEnabled: boolean;
  memberId: string;
  ownerId: string;
  botId: string | null;
  oldChannelId: string | null;
  newChannelId: string | null;

  // ? Answer channel if she follows: explicit registration wins,
  // ? workspace main is the fallback, null means never auto-join.
  answerChannelId: string | null;
  sessionVoiceChannelId: string | null;
}

export type VoiceAutoJoinDecision =
  | { action: 'join'; voiceChannelId: string; answerChannelId: string }
  | { action: 'move'; voiceChannelId: string; answerChannelId: string }
  | { action: 'leave' }
  | { action: 'none' };

export type VoiceFollowSource = 'event' | 'boot';

// ? One owner voice-state observation, from the event or boot scan;
// ? both feed the same follow logic.
export interface VoiceFollowInput {
  guild: Guild;
  memberId: string;
  oldChannelId: string | null;
  newChannelId: string | null;
  voiceChannel: VoiceChannel | null;
  ownerDisplayName: string;
  source: VoiceFollowSource;
}

// ? Usage sums across parts; latency is the last part's.
export interface AggregatedUtterance {
  text: string;
  parts: number;
  latencyMs?: number;
  usageSeconds?: number;
  timing?: VoiceAggregationTiming;
}

export interface VoiceAggregationTiming {
  waitMs: number;
  judgeMs: number;
}

// ? Null stage means it did not run, for example text-only replies.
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

// ? Resolves when playback starts, not when it ends.
export interface SpeechTiming {
  prepareMs: number;
  synthesizeMs: number | null;
}

export type AggregatedUtteranceHandler = (aggregated: AggregatedUtterance) => void;

// ? Injectable for tests; scheduling returns its own cancel function,
// ? so no timer handle type leaks into the contract.
export type AggregatorSchedule = (callback: () => void, delayMs: number) => () => void;
export type AggregatorNow = () => number;

export interface UtteranceAggregatorOptions {
  quietWindowMs: number;

  // ? Fast window for clearly complete text; no judge call.
  fastQuietWindowMs: number;
  incompleteWaitMs: number;
  maxWaitMs: number;
  maxJudgeCalls: number;
  judge?: EndpointJudge | null;
  onFlush: AggregatedUtteranceHandler;
  schedule?: AggregatorSchedule;
  now?: AggregatorNow;
}

// ? Null from the gate means clearly complete, so skip the judge.
export type EndpointJudgeReason =
  | 'trailing-word'
  | 'hesitation'
  | 'open-punctuation'
  | 'open-question'
  | 'fragment'
  | 'long-thought'
  | 'no-closing-punctuation';

// ? True flushes, false waits. Throwing falls back to the timer.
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

// ? Null from the gate means clean prose; skip the call.
export type SpeechPreparationReason = 'digit' | 'symbol' | 'acronym' | 'abbreviation';

// ? Implementations must never throw; failure returns input unchanged.
export type SpeechPreparer = (text: string) => Promise<string>;

export interface LlmSpeechPreparerOptions {
  llm: Pick<LLMProvider, 'complete'>;
  model: string;
  language: string;

  // ? Hard cap; a slow answer loses to the deterministic text.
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
  // ? Null when the reply was dropped, empty, or failed to synthesize.
  speak(text: string, options?: SpeechSpeakOptions): Promise<SpeechTiming | null>;

  // ? Drops active and queued speech, reporting how much was heard.
  interrupt(): SpeechInterruption[];

  stop(): void;
}

// ? Generating covers the brain call; synthesizing covers preparation
// ? and synthesis, where she has not made a sound yet.
export type VoiceTurnState = 'generating' | 'synthesizing' | 'playing';

export interface ActiveVoiceTurn {
  id: number;
  state: VoiceTurnState;
  text: string | null;
  speech: string | null;
  interrupted: boolean;
}

// ? heardRatio estimates the share of the reply that reached the owner;
// ? memory truncates the stored turn to whole sentences inside it.
export interface VoiceInterruptedEvent {
  conversationId: string;
  text: string | null;
  speech: string | null;
  heardRatio: number;
}

export type VoiceInterruptedHandler = (event: VoiceInterruptedEvent) => void;

export type SpeechState = 'synthesizing' | 'playing';

export interface SpeechSpeakOptions {
  onState?: (state: SpeechState) => void;

  // ? Playback ended, was dropped, or never started.
  onDone?: () => void;
}

export interface SpeechInterruption {
  state: SpeechState | 'queued';
  heardRatio: number;
}

export interface SustainedSpeechTrigger {
  speechStarted(): void;

  speechStopped(): void;

  cancel(): void;
}

export interface SustainedSpeechTriggerOptions {
  delayMs: number;
  onTrigger: () => void;
  schedule?: AggregatorSchedule;
}

// ? One queued reply inside the speech queue, tracked so an interrupt
// ? can report how much of it the owner heard.
export interface SpeechQueueEntry {
  generation: number;
  state: SpeechState | 'queued' | 'done';
  preparedText: string;
  heardChars: number;
  currentChunkChars: number;
  playbackStartedAt: number | null;
  playbackDurationMs: number | null;
  interrupted: boolean;
  options: SpeechSpeakOptions;
}
