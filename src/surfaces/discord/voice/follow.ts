import { ChannelType } from 'discord.js';

import { logger } from '@/core/logger';
import { decideVoiceAutoJoin } from '@/surfaces/discord/voice/policy';

import type { DiscordContext } from '@/surfaces/discord/types';
import type { VoiceFollowInput } from '@/surfaces/discord/voice/types';

// ? An explicit /config voice registration is more specific than home,
// ? so its text channel wins over workspace main when both apply. Null
// ? means neither applies, so she never auto-joins.
export function resolveAnswerChannelId(
  registeredTextChannelId: string | null | undefined,
  workspaceMainChannelId: string | null | undefined,
): string | null {
  return registeredTextChannelId ?? workspaceMainChannelId ?? null;
}

// ? She follows the owner into voice where he defined: any voice channel
// ? registered with /config voice, in any guild, answering in the text
// ? channel stored with the registration; and at home, a guild with a
// ? registered workspace, answering in main. Everywhere else, visiting a
// ? public server never summons her. Shared by the VoiceStateUpdate
// ? event and the boot scan, which replays the same decision with no
// ? old channel after a restart.
export function applyVoiceFollow(context: DiscordContext, input: VoiceFollowInput): void {
  const guild = input.guild;
  const workspace = context.workspaces.get('discord', guild.id);
  const registration = input.newChannelId ? context.voiceChannels.get('discord', input.newChannelId) : undefined;

  const answerChannelId = resolveAnswerChannelId(registration?.textChannelId, workspace?.mainChannelId);

  const decision = decideVoiceAutoJoin({
    autoJoinEnabled: context.autoJoinVoice,
    memberId: input.memberId,
    ownerId: context.ownerId,
    botId: context.client.user?.id ?? null,
    oldChannelId: input.oldChannelId,
    newChannelId: input.newChannelId,
    answerChannelId,
    sessionVoiceChannelId: context.voice.sessionVoiceChannelId(guild.id),
  });

  if (decision.action === 'none') return;

  if (decision.action === 'leave') {
    context.voice.leave(guild.id);

    return;
  }

  const voiceChannel = input.voiceChannel;

  if (!voiceChannel) return;

  const answerChannel = guild.channels.cache.get(decision.answerChannelId);

  if (!answerChannel || answerChannel.type !== ChannelType.GuildText) {
    logger.warn('Voice answer channel is not a text channel, skipping auto-join', { tag: 'voice' });

    return;
  }

  if (input.source === 'boot') {
    logger.info(`Recovering voice state after restart: owner already in voice channel ${voiceChannel.id}, joining`, {
      tag: 'voice',
    });
  }

  void context.voice
    .join({
      guild,
      voiceChannel,
      textChannel: answerChannel,
      ownerDisplayName: input.ownerDisplayName,
    })
    .then((result) => {
      if (result.status === 'no-stt') logger.warn('Voice auto-join skipped: OPENAI_API_KEY is not set', { tag: 'voice' });
    })
    .catch((error: unknown) => {
      logger.error('Voice auto-join failed', { tag: 'voice', data: error });
    });
}
