import type { Mode } from '@/core/types';
import type { MessageAccessDecision, MessageAccessInput, ModeResolutionInput } from '@/surfaces/discord/types';

// ? Mode belongs to the channel, threads inherit the parent. A DM is personal
// ? for the owner only; anyone else gets no mode and silence.
export function resolveMode(input: ModeResolutionInput): Mode | null {
  if (!input.guildId) return input.authorId === input.ownerId ? 'personal' : null;

  const channelId = input.isThread ? input.parentChannelId : input.channelId;

  if (!channelId) return null;

  return input.configs.get(channelId)?.mode ?? null;
}

export function isAddressedByName(characterName: string, content: string): boolean {
  const name = characterName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  return new RegExp(`\\b${name}\\b`, 'i').test(content);
}

export function decideMessageAccess(input: MessageAccessInput): MessageAccessDecision {
  if (!input.mode) return { allowed: false, priority: 0 };

  if (input.mode === 'personal' && !input.isOwner) return { allowed: false, priority: 0 };

  if (input.mode !== 'personal') {
    if (!input.isAddressed) return { allowed: false, priority: 0 };

    if (!input.isOwner && input.now - input.lastMessageAt < input.cooldownMs) return { allowed: false, priority: 0 };
  }

  const priority = input.mode === 'personal' ? 10 : input.isOwner ? 8 : input.mode === 'live' ? 5 : 3;

  return { allowed: true, priority };
}
