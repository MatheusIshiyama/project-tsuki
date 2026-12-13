import { MessageFlags, SlashCommandSubcommandBuilder } from 'discord.js';

import type { DiscordSubcommand } from '@/surfaces/discord/types';

export const configShowSubcommand: DiscordSubcommand = {
  data: new SlashCommandSubcommandBuilder().setName('show').setDescription('List the workspace and configured channels'),

  async execute(context, interaction) {
    const lines: string[] = [];

    const workspace = interaction.guildId ? context.workspaces.get('discord', interaction.guildId) : undefined;

    if (workspace) {
      lines.push(
        `Workspace (guild ${workspace.guildId}):`,
        `main: <#${workspace.mainChannelId}>`,
        workspace.topicsChannelId ? `topics: <#${workspace.topicsChannelId}>` : 'topics: not set',
        workspace.auditChannelId ? `audit: <#${workspace.auditChannelId}>` : 'audit: not set',
        '',
      );
    } else {
      lines.push('No workspace registered in this server.', '');
    }

    const channels = [...context.configs.values()]
      .sort((a, b) => a.guildId.localeCompare(b.guildId) || a.channelId.localeCompare(b.channelId))
      .map((config) => `<#${config.channelId}> ${config.mode} (guild ${config.guildId})`);

    lines.push(...(channels.length > 0 ? channels : ['No channels configured.']));

    const voiceChannels = interaction.guildId ? context.voiceChannels.list('discord', interaction.guildId) : [];

    if (voiceChannels.length > 0) {
      lines.push(
        '',
        'Voice auto-join:',
        ...voiceChannels.map((registration) => `<#${registration.voiceChannelId}> answers in <#${registration.textChannelId}>`),
      );
    }

    await interaction.reply({
      content: lines.join('\n'),
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });
  },
};
