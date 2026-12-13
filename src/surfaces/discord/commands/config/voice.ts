import { ChannelType, MessageFlags, SlashCommandSubcommandBuilder } from 'discord.js';

import type { DiscordSubcommand } from '@/surfaces/discord/types';

// ? The explicit half of auto-join: voice channels registered here summon
// ? her in any guild, not only at home. Registration is owner-only through
// ? the /config gate, and the text channel where add ran is where she
// ? answers when she follows him into that voice channel.
export const configVoiceSubcommand: DiscordSubcommand = {
  data: new SlashCommandSubcommandBuilder()
    .setName('voice')
    .setDescription('Register voice channels she follows you into')
    .addStringOption((option) =>
      option
        .setName('action')
        .setDescription('add, remove or show')
        .setRequired(true)
        .addChoices({ name: 'add', value: 'add' }, { name: 'remove', value: 'remove' }, { name: 'show', value: 'show' }),
    )
    .addChannelOption((option) =>
      option.setName('channel').setDescription('Voice channel to add or remove').addChannelTypes(ChannelType.GuildVoice),
    ),

  async execute(context, interaction) {
    if (!interaction.guildId) return;

    const action = interaction.options.getString('action', true);
    const channel = interaction.options.getChannel('channel');

    if (action === 'show') {
      const registrations = context.voiceChannels.list('discord', interaction.guildId);

      const lines = registrations.map((registration) => `<#${registration.voiceChannelId}> answers in <#${registration.textChannelId}>`);

      await interaction.reply({
        content: lines.length > 0 ? lines.join('\n') : 'No voice channels registered in this server.',
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] },
      });

      return;
    }

    if (!channel || channel.type !== ChannelType.GuildVoice) {
      await interaction.reply({
        content: `Pick a voice channel to ${action}.`,
        flags: MessageFlags.Ephemeral,
      });

      return;
    }

    if (action === 'remove') {
      const removed = context.voiceChannels.remove('discord', channel.id);

      // ? Removing the registration while she is listening there ends the
      // ? session now, not at the next voice state change.
      const left = removed && context.voice.sessionVoiceChannelId(interaction.guildId) === channel.id;

      if (left) context.voice.leave(interaction.guildId);

      await interaction.reply({
        content: removed
          ? `I will not follow you into <#${channel.id}> anymore.${left ? ' Leaving it now.' : ''}`
          : `<#${channel.id}> was not registered.`,
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] },
      });

      return;
    }

    if (!interaction.channel || interaction.channel.type !== ChannelType.GuildText) {
      await interaction.reply({
        content: 'Run add from a regular text channel, that is where I answer.',
        flags: MessageFlags.Ephemeral,
      });

      return;
    }

    context.voiceChannels.set({
      surface: 'discord',
      guildId: interaction.guildId,
      voiceChannelId: channel.id,
      textChannelId: interaction.channelId,
    });

    await interaction.reply({
      content: `Registered. I follow you into <#${channel.id}> and answer in <#${interaction.channelId}>.`,
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });
  },
};
