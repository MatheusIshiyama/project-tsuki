import { Events } from 'discord.js';

import type { DiscordEvent } from '@/surfaces/discord/types';

export const guildDeleteEvent: DiscordEvent = {
  name: Events.GuildDelete,

  register(context) {
    context.client.on(Events.GuildDelete, (guild) => {
      context.channelConfigs.removeGuild('discord', guild.id);
      context.voiceChannels.removeGuild('discord', guild.id);

      for (const [channelId, config] of context.configs) {
        if (config.guildId === guild.id) context.configs.delete(channelId);
      }
    });
  },
};
