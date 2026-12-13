import { ChannelType, Events } from 'discord.js';

import { logger } from '@/core/logger';
import { applyVoiceFollow } from '@/surfaces/discord/voice/follow';

import type { DiscordEvent } from '@/surfaces/discord/types';

// ? Boot recovery: auto-join is event driven, so a restart while the
// ? owner is already in voice fires no VoiceStateUpdate and she would
// ? neither join nor leave when he exits. On ready, scan every guild
// ? voice state cache for the owner and replay the same follow decision
// ? the event would have made, with no old channel.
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
