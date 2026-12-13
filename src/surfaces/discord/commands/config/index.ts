import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';

import { configChannelSubcommand } from '@/surfaces/discord/commands/config/channel';
import { configReflectSubcommand } from '@/surfaces/discord/commands/config/reflect';
import { configShowSubcommand } from '@/surfaces/discord/commands/config/show';
import { configVoiceSubcommand } from '@/surfaces/discord/commands/config/voice';
import { configWorkspaceSubcommand } from '@/surfaces/discord/commands/config/workspace';

import type { DiscordCommand, DiscordSubcommand } from '@/surfaces/discord/types';

const subcommands: DiscordSubcommand[] = [
  configChannelSubcommand,
  configShowSubcommand,
  configReflectSubcommand,
  configWorkspaceSubcommand,
  configVoiceSubcommand,
];

const data = new SlashCommandBuilder()
  .setName('config')
  .setDescription('Configure where and how the character answers')
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator);

for (const subcommand of subcommands) data.addSubcommand(subcommand.data);

export const configCommand: DiscordCommand = {
  data,

  async execute(context, interaction) {
    if (interaction.user.id !== context.ownerId) {
      await interaction.reply({ content: 'Only the owner can configure me.', flags: MessageFlags.Ephemeral });

      return;
    }

    // ? reflect is about memory, not this channel, so it also works in DM.
    // ? channel, show, workspace and voice only make sense inside a server.
    if (!interaction.guildId && interaction.options.getSubcommand() !== 'reflect') {
      await interaction.reply({
        content: 'DMs are always personal. Run this in a server channel.',
        flags: MessageFlags.Ephemeral,
      });

      return;
    }

    const subcommand = subcommands.find((candidate) => candidate.data.name === interaction.options.getSubcommand());

    if (subcommand) await subcommand.execute(context, interaction);
  },
};
