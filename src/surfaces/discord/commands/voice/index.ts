import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';

import { voiceJoinSubcommand } from '@/surfaces/discord/commands/voice/join';
import { voiceLeaveSubcommand } from '@/surfaces/discord/commands/voice/leave';

import type { DiscordCommand, DiscordSubcommand } from '@/surfaces/discord/types';

const subcommands: DiscordSubcommand[] = [voiceJoinSubcommand, voiceLeaveSubcommand];

const data = new SlashCommandBuilder()
  .setName('voice')
  .setDescription('Bring the character into voice, or send her away')
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator);

for (const subcommand of subcommands) data.addSubcommand(subcommand.data);

export const voiceCommand: DiscordCommand = {
  data,

  async execute(context, interaction) {
    // ! Voice hears the owner and answers with personal memory, so the
    // ! command that opens the microphone is owner only, no exceptions.
    if (interaction.user.id !== context.ownerId) {
      await interaction.reply({ content: 'Only the owner can put me in voice.', flags: MessageFlags.Ephemeral });

      return;
    }

    const subcommand = subcommands.find((candidate) => candidate.data.name === interaction.options.getSubcommand());

    if (subcommand) await subcommand.execute(context, interaction);
  },
};
