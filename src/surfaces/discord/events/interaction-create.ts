import { Events, MessageFlags } from 'discord.js';

import { logger } from '@/core/logger';
import { DISCORD_COMMANDS } from '@/surfaces/discord/commands';

import type { DiscordContext, DiscordEvent } from '@/surfaces/discord/types';
import type { Interaction } from 'discord.js';

async function execute(context: DiscordContext, interaction: Interaction): Promise<void> {
  if (!interaction.isChatInputCommand()) return;

  const command = DISCORD_COMMANDS.find((candidate) => candidate.data.name === interaction.commandName);

  if (!command) return;

  try {
    await command.execute(context, interaction);
  } catch (error) {
    logger.error('Failed to handle Discord command', { tag: 'discord', data: error });

    if (!interaction.replied && !interaction.deferred) {
      await interaction.reply({ content: 'Something went wrong.', flags: MessageFlags.Ephemeral });
    }
  }
}

export const interactionCreateEvent: DiscordEvent = {
  name: Events.InteractionCreate,

  register(context) {
    context.client.on(Events.InteractionCreate, (interaction) => {
      void execute(context, interaction);
    });
  },
};
