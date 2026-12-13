import type { MessageAccessDecision, MessageAccessInput } from '@/surfaces/discord/types';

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
