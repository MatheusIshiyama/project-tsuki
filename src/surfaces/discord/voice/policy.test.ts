import { describe, expect, it } from 'vitest';

import { decideVoiceAutoJoin } from '@/surfaces/discord/voice/policy';

import type { VoiceAutoJoinInput } from '@/surfaces/discord/voice/types';

const base: VoiceAutoJoinInput = {
  autoJoinEnabled: true,
  memberId: 'owner-1',
  ownerId: 'owner-1',
  botId: 'bot-1',
  oldChannelId: null,
  newChannelId: 'voice-1',
  answerChannelId: 'text-1',
  sessionVoiceChannelId: null,
};

describe('decideVoiceAutoJoin', () => {
  it('joins when the owner enters voice in a workspace guild', () => {
    expect(decideVoiceAutoJoin(base)).toEqual({ action: 'join', voiceChannelId: 'voice-1', answerChannelId: 'text-1' });
  });

  it('moves when the owner switches voice channel', () => {
    const decision = decideVoiceAutoJoin({ ...base, oldChannelId: 'voice-1', newChannelId: 'voice-2', sessionVoiceChannelId: 'voice-1' });

    expect(decision).toEqual({ action: 'move', voiceChannelId: 'voice-2', answerChannelId: 'text-1' });
  });

  it('leaves when the owner leaves voice', () => {
    const decision = decideVoiceAutoJoin({ ...base, oldChannelId: 'voice-1', newChannelId: null, sessionVoiceChannelId: 'voice-1' });

    expect(decision).toEqual({ action: 'leave' });
  });

  it('ignores anyone who is not the owner', () => {
    expect(decideVoiceAutoJoin({ ...base, memberId: 'friend-1' })).toEqual({ action: 'none' });
  });

  it('joins a registered channel in any guild, answering in its text channel', () => {
    // ? The event resolves a /config voice registration to its stored text
    // ? channel, workspace or not. The policy only sees the answer channel.
    const decision = decideVoiceAutoJoin({ ...base, answerChannelId: 'text-9' });

    expect(decision).toEqual({ action: 'join', voiceChannelId: 'voice-1', answerChannelId: 'text-9' });
  });

  it('never auto-joins without a registration or a workspace', () => {
    expect(decideVoiceAutoJoin({ ...base, answerChannelId: null })).toEqual({ action: 'none' });
  });

  it('does not follow back into a channel whose registration was removed', () => {
    const decision = decideVoiceAutoJoin({
      ...base,
      answerChannelId: null,
      oldChannelId: 'voice-2',
      newChannelId: 'voice-1',
      sessionVoiceChannelId: null,
    });

    expect(decision).toEqual({ action: 'none' });
  });

  it('closes a session instead of following into an unregistered channel', () => {
    const decision = decideVoiceAutoJoin({
      ...base,
      answerChannelId: null,
      oldChannelId: 'voice-1',
      newChannelId: 'voice-2',
      sessionVoiceChannelId: 'voice-1',
    });

    expect(decision).toEqual({ action: 'leave' });
  });

  it('ignores the bot own voice state', () => {
    expect(decideVoiceAutoJoin({ ...base, memberId: 'bot-1' })).toEqual({ action: 'none' });
  });

  it('ignores mute toggles and respects the disabled toggle', () => {
    expect(decideVoiceAutoJoin({ ...base, oldChannelId: 'voice-1', newChannelId: 'voice-1' })).toEqual({ action: 'none' });
    expect(decideVoiceAutoJoin({ ...base, autoJoinEnabled: false })).toEqual({ action: 'none' });
  });
});
