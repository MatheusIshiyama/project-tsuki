import type { ChannelConfigRepository } from '@/database/channel-configs';
import type { ChannelConfig } from '@/database/types';
import type { MessageHandler } from '@/surfaces/types';
import type { ChatInputCommandInteraction, Client, SlashCommandBuilder, SlashCommandSubcommandBuilder } from 'discord.js';

export type ChannelModeChangeHandler = (channelId: string) => void;

export interface DiscordSurfaceOptions {
  ownerId: string;
  token: string;
  characterName: string;
  channelConfigs: ChannelConfigRepository;
  onChannelModeChange: ChannelModeChangeHandler;
}

export interface DiscordContext {
  client: Client;
  ownerId: string;
  characterName: string;
  channelConfigs: ChannelConfigRepository;
  configs: Map<string, ChannelConfig>;
  cooldowns: Map<string, number>;
  handler: MessageHandler;
  onChannelModeChange: ChannelModeChangeHandler;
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
