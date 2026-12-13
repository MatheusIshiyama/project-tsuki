import type { VoiceAutoJoinDecision, VoiceAutoJoinInput } from '@/surfaces/discord/voice/types';

// ? Pure decision for following the owner into voice, kept apart from the
// ? Discord event so the boundary rules are testable without a client.
export function decideVoiceAutoJoin(input: VoiceAutoJoinInput): VoiceAutoJoinDecision {
  // ! Her own voice state changes are never a reason to act. Without this,
  // ! joining would trigger the handler that joins.
  if (input.botId && input.memberId === input.botId) return { action: 'none' };

  if (input.memberId !== input.ownerId) return { action: 'none' };

  // ? Mute, deafen and stream toggles keep the same channel.
  if (input.oldChannelId === input.newChannelId) return { action: 'none' };

  if (!input.newChannelId) {
    // ? Owner left voice. Disconnect even from a manual session in an
    // ? unregistered guild: nobody she listens to is there anymore.
    return input.sessionVoiceChannelId ? { action: 'leave' } : { action: 'none' };
  }

  if (!input.autoJoinEnabled) return { action: 'none' };

  if (!input.answerChannelId) {
    // ! No registration and no workspace: never auto-join an arbitrary
    // ! server. If a session is open here and the owner moved away from
    // ! it, close it instead of following.
    return input.sessionVoiceChannelId ? { action: 'leave' } : { action: 'none' };
  }

  if (input.sessionVoiceChannelId === input.newChannelId) return { action: 'none' };

  return input.sessionVoiceChannelId
    ? { action: 'move', voiceChannelId: input.newChannelId, answerChannelId: input.answerChannelId }
    : { action: 'join', voiceChannelId: input.newChannelId, answerChannelId: input.answerChannelId };
}
