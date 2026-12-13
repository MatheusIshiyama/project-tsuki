import { ChannelType, MessageFlags, SlashCommandSubcommandBuilder } from 'discord.js';

import type { DiscordSubcommand } from '@/surfaces/discord/types';

export const voiceJoinSubcommand: DiscordSubcommand = {
  data: new SlashCommandSubcommandBuilder()
    .setName('join')
    .setDescription('Join my voice channel and listen to me, answering in this text channel'),

  async execute(context, interaction) {
    const guild = interaction.guild;
    const member = interaction.member;

    if (!guild || !member || !('voice' in member)) {
      await interaction.reply({ content: 'Run this inside a server.', flags: MessageFlags.Ephemeral });

      return;
    }

    const voiceChannel = member.voice.channel;

    if (!voiceChannel || voiceChannel.type !== ChannelType.GuildVoice) {
      await interaction.reply({ content: 'Join a voice channel first, then call me.', flags: MessageFlags.Ephemeral });

      return;
    }

    if (!interaction.channel || interaction.channel.type !== ChannelType.GuildText) {
      await interaction.reply({ content: 'Run this from a regular text channel, that is where I answer.', flags: MessageFlags.Ephemeral });

      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const result = await context.voice.join({
      guild,
      voiceChannel,
      textChannel: interaction.channel,
      ownerDisplayName: member.displayName,
    });

    if (result.status === 'no-stt') {
      await interaction.editReply('Voice is not configured. Set OPENAI_API_KEY in .env and restart me.');

      return;
    }

    if (result.status === 'failed') {
      await interaction.editReply(result.reason);

      return;
    }

    await interaction.editReply(
      result.status === 'already-joined'
        ? 'Already listening. Answers come to this channel now.'
        : 'Listening. Talk to me, I answer here in text for now.',
    );
  },
};
