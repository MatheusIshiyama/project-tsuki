import { MessageFlags, SlashCommandSubcommandBuilder } from 'discord.js';

import type { DiscordSubcommand } from '@/surfaces/discord/types';

export const configShowSubcommand: DiscordSubcommand = {
  data: new SlashCommandSubcommandBuilder().setName('show').setDescription('List configured channels'),

  async execute(context, interaction) {
    const lines = [...context.configs.values()]
      .sort((a, b) => a.guildId.localeCompare(b.guildId) || a.channelId.localeCompare(b.channelId))
      .map((config) => `<#${config.channelId}> ${config.mode} (guild ${config.guildId})`);

    await interaction.reply({
      content: lines.length > 0 ? lines.join('\n') : 'No channels configured.',
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });
  },
};
