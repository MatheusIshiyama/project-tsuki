import { MessageFlags, SlashCommandSubcommandBuilder } from 'discord.js';

import type { DiscordSubcommand } from '@/surfaces/discord/types';

export const configChannelSubcommand: DiscordSubcommand = {
  data: new SlashCommandSubcommandBuilder()
    .setName('channel')
    .setDescription('Set the mode of this channel')
    .addStringOption((option) =>
      option
        .setName('mode')
        .setDescription('personal, live, public or off')
        .setRequired(true)
        .addChoices(
          { name: 'personal', value: 'personal' },
          { name: 'live', value: 'live' },
          { name: 'public', value: 'public' },
          { name: 'off', value: 'off' },
        ),
    ),

  async execute(context, interaction) {
    if (!interaction.guildId) return;

    if (interaction.channel?.isThread()) {
      await interaction.reply({
        content: 'Threads inherit the parent channel mode. Configure the parent channel.',
        flags: MessageFlags.Ephemeral,
      });

      return;
    }

    const mode = interaction.options.getString('mode', true);

    if (mode === 'off') {
      context.channelConfigs.remove('discord', interaction.channelId);
      context.configs.delete(interaction.channelId);
      context.onChannelModeChange(interaction.channelId);

      await interaction.reply({ content: 'This channel is off. I will stay silent here.', flags: MessageFlags.Ephemeral });

      return;
    }

    if (mode !== 'personal' && mode !== 'live' && mode !== 'public') return;

    const config = context.channelConfigs.set({
      surface: 'discord',
      guildId: interaction.guildId,
      channelId: interaction.channelId,
      mode,
    });

    context.configs.set(config.channelId, config);
    context.onChannelModeChange(config.channelId);

    await interaction.reply({ content: `This channel is now ${mode}.`, flags: MessageFlags.Ephemeral });
  },
};
