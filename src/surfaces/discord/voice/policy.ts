import type { VoiceAutoJoinDecision, VoiceAutoJoinInput } from '@/surfaces/discord/voice/types';

// ? Pure decision, kept apart from the event so it is testable.
export function decideVoiceAutoJoin(input: VoiceAutoJoinInput): VoiceAutoJoinDecision {
  // ! Her own voice state changes are never a reason to act. Without this,
  // ! joining would trigger the handler that joins.
  if (input.botId && input.memberId === input.botId) return { action: 'none' };

  if (input.memberId !== input.ownerId) return { action: 'none' };

  if (input.oldChannelId === input.newChannelId) return { action: 'none' };

  if (!input.newChannelId) {
    // ? Owner left: disconnect even a manual session in any guild.
    return input.sessionVoiceChannelId ? { action: 'leave' } : { action: 'none' };
  }

  if (!input.autoJoinEnabled) return { action: 'none' };

  if (!input.answerChannelId) {
    // ! No registration and no workspace: never auto-join an arbitrary
    // ! server; close an open session here instead of following.
    return input.sessionVoiceChannelId ? { action: 'leave' } : { action: 'none' };
  }

  if (input.sessionVoiceChannelId === input.newChannelId) return { action: 'none' };

  return input.sessionVoiceChannelId
    ? { action: 'move', voiceChannelId: input.newChannelId, answerChannelId: input.answerChannelId }
    : { action: 'join', voiceChannelId: input.newChannelId, answerChannelId: input.answerChannelId };
}
