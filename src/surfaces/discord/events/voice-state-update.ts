import { ChannelType, Events } from 'discord.js';

import { applyVoiceFollow } from '@/surfaces/discord/voice/follow';

import type { DiscordEvent } from '@/surfaces/discord/types';

// ? Live path: the owner entered, moved or left voice. The follow logic
// ? itself lives in voice/follow, shared with the boot scan.
export const voiceStateUpdateEvent: DiscordEvent = {
  name: Events.VoiceStateUpdate,

  register(context) {
    context.client.on(Events.VoiceStateUpdate, (oldState, newState) => {
      const voiceChannel = newState.channel && newState.channel.type === ChannelType.GuildVoice ? newState.channel : null;

      applyVoiceFollow(context, {
        guild: newState.guild,
        memberId: newState.id,
        oldChannelId: oldState.channelId,
        newChannelId: newState.channelId,
        voiceChannel,
        ownerDisplayName: newState.member?.displayName ?? context.characterName,
        source: 'event',
      });
    });
  },
};
