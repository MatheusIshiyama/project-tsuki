import { ChannelType, Events } from 'discord.js';

import { logger } from '@/core/logger';
import { applyVoiceFollow } from '@/surfaces/discord/voice/follow';

import type { DiscordEvent } from '@/surfaces/discord/types';

// ? Boot recovery: a restart while the owner is already in voice fires
// ? no VoiceStateUpdate, so replay the follow decision on ready.
export const clientReadyEvent: DiscordEvent = {
  name: Events.ClientReady,

  register(context) {
    context.client.once(Events.ClientReady, () => {
      if (!context.autoJoinVoice) return;

      for (const guild of context.client.guilds.cache.values()) {
        const state = guild.voiceStates.cache.get(context.ownerId);

        if (!state?.channelId) continue;

        const voiceChannel = state.channel && state.channel.type === ChannelType.GuildVoice ? state.channel : null;

        logger.info(`Boot scan: owner already in voice channel ${state.channelId} in guild ${guild.id}`, {
          tag: 'voice',
        });

        applyVoiceFollow(context, {
          guild,
          memberId: context.ownerId,
          oldChannelId: null,
          newChannelId: state.channelId,
          voiceChannel,
          ownerDisplayName: state.member?.displayName ?? context.characterName,
          source: 'boot',
        });
      }
    });
  },
};
