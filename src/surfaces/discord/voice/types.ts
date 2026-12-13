import type { STTProvider, STTSession } from '@/providers/speech-to-text/types';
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
