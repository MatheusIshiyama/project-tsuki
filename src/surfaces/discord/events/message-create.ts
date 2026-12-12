import { Events } from 'discord.js';

import { logger } from '@/core/logger';
import { DISCORD_PUBLIC_COOLDOWN_MS } from '@/surfaces/discord/config';

import type { IncomingMessage, Mode } from '@/core/types';
import type { DiscordContext, DiscordEvent } from '@/surfaces/discord/types';
import type { Message } from 'discord.js';

function resolveMode(context: DiscordContext, message: Message): Mode | null {
  if (!message.guildId) return message.author.id === context.ownerId ? 'personal' : null;

  const channelId = message.channel.isThread() ? message.channel.parentId : message.channelId;

  if (!channelId) return null;

  return context.configs.get(channelId)?.mode ?? null;
}

function isAddressed(context: DiscordContext, message: Message): boolean {
  if (context.client.user && message.mentions.has(context.client.user, { ignoreEveryone: true, ignoreRoles: true })) return true;

  const name = context.characterName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  return new RegExp(`\\b${name}\\b`, 'i').test(message.content);
}

async function execute(context: DiscordContext, message: Message): Promise<void> {
  const mode = resolveMode(context, message);
  const isOwner = message.author.id === context.ownerId;

  if (!mode) return;
  if (mode === 'personal' && !isOwner) return;

  if (mode !== 'personal') {
    if (!isAddressed(context, message)) return;

    if (!isOwner) {
      const last = context.cooldowns.get(message.author.id) ?? 0;

      if (Date.now() - last < DISCORD_PUBLIC_COOLDOWN_MS) return;

      context.cooldowns.set(message.author.id, Date.now());
    }
  }

  const incoming: IncomingMessage = {
    surface: 'discord',
    conversationId:
      message.channel.isThread() && message.channel.parentId ? `${message.channel.parentId}/${message.channelId}` : message.channelId,
    mode,
    author: {
      id: message.author.id,
      displayName: message.member?.displayName ?? message.author.displayName,
      isOwner,
    },
    text: message.content,
    priority: mode === 'personal' ? 10 : isOwner ? 8 : mode === 'live' ? 5 : 3,
    receivedAt: new Date(),
  };

  try {
    const response = await context.handler(incoming);

    if (response.speech) {
      await message.reply({
        content: response.speech,
        allowedMentions: { parse: [], repliedUser: false },
      });
    }
  } catch (error) {
    logger.error('Failed to handle Discord message', { tag: 'discord', data: error });
  }
}

export const messageCreateEvent: DiscordEvent = {
  name: Events.MessageCreate,

  register(context) {
    context.client.on(Events.MessageCreate, (message) => {
      if (message.author.bot) return;

      void execute(context, message);
    });
  },
};
