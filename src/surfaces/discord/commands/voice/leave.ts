import { MessageFlags, SlashCommandSubcommandBuilder } from 'discord.js';

import type { DiscordSubcommand } from '@/surfaces/discord/types';

export const voiceLeaveSubcommand: DiscordSubcommand = {
  data: new SlashCommandSubcommandBuilder().setName('leave').setDescription('Leave the voice channel and stop listening'),

  async execute(context, interaction) {
    if (!interaction.guildId) {
      await interaction.reply({ content: 'Run this inside a server.', flags: MessageFlags.Ephemeral });

      return;
    }

    const left = context.voice.leave(interaction.guildId);

    await interaction.reply({
      content: left ? 'Left voice. Not listening anymore.' : 'I am not in a voice channel here.',
      flags: MessageFlags.Ephemeral,
    });
  },
};
