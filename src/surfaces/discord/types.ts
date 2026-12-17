import type { Mode } from '@/core/types';
import type { ChannelConfigRepository } from '@/database/channel-configs';
import type { ChannelConfig } from '@/database/types';
import type { VoiceChannelRepository } from '@/database/voice-channels';
import type { WorkspaceRepository } from '@/database/workspaces';
import type { ReflectionReport } from '@/memory/reflection/types';
import type { STTProvider } from '@/providers/speech-to-text/types';
import type { TTSProvider } from '@/providers/text-to-speech/types';
import type { DiscordVoice } from '@/surfaces/discord/voice';
import type { EndpointJudge, SpeechPreparer, VoiceInterruptedHandler } from '@/surfaces/discord/voice/types';
import type { MessageHandler } from '@/surfaces/types';
import type { ChatInputCommandInteraction, Client, SlashCommandBuilder, SlashCommandSubcommandBuilder } from 'discord.js';

export type ChannelModeChangeHandler = (channelId: string) => void;

export type ReflectRequestHandler = () => Promise<ReflectionReport>;

export interface DiscordSurfaceOptions {
  ownerId: string;
  token: string;
  characterName: string;
  language: string;
  stt: STTProvider | null;
  judge: EndpointJudge | null;
  tts: TTSProvider | null;
  speechPreparer: SpeechPreparer | null;
  voiceId: string;
  autoJoinVoice: boolean;
  channelConfigs: ChannelConfigRepository;
  workspaces: WorkspaceRepository;
  voiceChannels: VoiceChannelRepository;
  onChannelModeChange: ChannelModeChangeHandler;
  onReflectRequest: ReflectRequestHandler;
  onVoiceInterrupted: VoiceInterruptedHandler | null;
}

export interface DiscordContext {
  client: Client;
  ownerId: string;
  characterName: string;
  channelConfigs: ChannelConfigRepository;
  workspaces: WorkspaceRepository;
  voiceChannels: VoiceChannelRepository;
  configs: Map<string, ChannelConfig>;
  cooldowns: Map<string, number>;
  autoJoinVoice: boolean;
  voice: DiscordVoice;
  handler: MessageHandler;
  onChannelModeChange: ChannelModeChangeHandler;
  onReflectRequest: ReflectRequestHandler;
}

export interface DiscordCommandData {
  name: string;
  toJSON: () => ReturnType<SlashCommandBuilder['toJSON']>;
}

export interface DiscordCommand {
  data: DiscordCommandData;
  execute: (context: DiscordContext, interaction: ChatInputCommandInteraction) => Promise<void>;
}

export interface DiscordSubcommand {
  data: SlashCommandSubcommandBuilder;
  execute: (context: DiscordContext, interaction: ChatInputCommandInteraction) => Promise<void>;
}

export interface DiscordEvent {
  name: string;
  register: (context: DiscordContext) => void;
}

export interface ModeResolutionInput {
  guildId: string | null;
  channelId: string;
  parentChannelId: string | null;
  isThread: boolean;
  authorId: string;
  ownerId: string;
  configs: ReadonlyMap<string, ChannelConfig>;
}

export interface MessageAccessInput {
  mode: Mode | null;
  isOwner: boolean;
  isAddressed: boolean;
  lastMessageAt: number;
  now: number;
  cooldownMs: number;
}

export interface MessageAccessDecision {
  allowed: boolean;
  priority: number;
}
