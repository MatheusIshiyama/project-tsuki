import type { Mode } from '@/core/types';
import type { ChannelConfigRepository } from '@/database/channel-configs';
import type { ChannelConfig } from '@/database/types';
import type { WorkspaceRepository } from '@/database/workspaces';
import type { ReflectionReport } from '@/memory/reflection/types';
import type { MessageHandler } from '@/surfaces/types';
import type { ChatInputCommandInteraction, Client, SlashCommandBuilder, SlashCommandSubcommandBuilder } from 'discord.js';

export type ChannelModeChangeHandler = (channelId: string) => void;

export type ReflectRequestHandler = () => Promise<ReflectionReport>;

export interface DiscordSurfaceOptions {
  ownerId: string;
  token: string;
  characterName: string;
  channelConfigs: ChannelConfigRepository;
  workspaces: WorkspaceRepository;
  onChannelModeChange: ChannelModeChangeHandler;
  onReflectRequest: ReflectRequestHandler;
}

export interface DiscordContext {
  client: Client;
  ownerId: string;
  characterName: string;
  channelConfigs: ChannelConfigRepository;
  workspaces: WorkspaceRepository;
  configs: Map<string, ChannelConfig>;
  cooldowns: Map<string, number>;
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
