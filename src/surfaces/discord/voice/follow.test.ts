import { describe, expect, it } from 'vitest';

import { resolveAnswerChannelId } from '@/surfaces/discord/voice/follow';
import { decideVoiceAutoJoin } from '@/surfaces/discord/voice/policy';

describe('resolveAnswerChannelId', () => {
  it('prefers an explicit registration over workspace main', () => {
    expect(resolveAnswerChannelId('text-9', 'text-1')).toBe('text-9');
  });

  it('falls back to workspace main at home', () => {
    expect(resolveAnswerChannelId(undefined, 'text-1')).toBe('text-1');
  });

  it('answers nowhere without a registration or a workspace', () => {
    expect(resolveAnswerChannelId(undefined, undefined)).toBeNull();
  });
});

describe('boot recovery decision', () => {
  // ? The boot scan replays the follow decision with no old channel and
  // ? no session, exactly like the owner just entered voice.
  const boot = {
    autoJoinEnabled: true,
    memberId: 'owner-1',
    ownerId: 'owner-1',
    botId: 'bot-1',
    oldChannelId: null,
    newChannelId: 'voice-1',
    sessionVoiceChannelId: null,
  };

  it('joins after a restart when the owner is already in voice at home', () => {
    const decision = decideVoiceAutoJoin({ ...boot, answerChannelId: resolveAnswerChannelId(undefined, 'text-1') });

    expect(decision).toEqual({ action: 'join', voiceChannelId: 'voice-1', answerChannelId: 'text-1' });
  });

  it('joins a registered channel after a restart, answering in its text channel', () => {
    const decision = decideVoiceAutoJoin({ ...boot, answerChannelId: resolveAnswerChannelId('text-9', undefined) });

    expect(decision).toEqual({ action: 'join', voiceChannelId: 'voice-1', answerChannelId: 'text-9' });
  });

  it('stays out of unregistered guilds and respects the disabled toggle', () => {
    expect(decideVoiceAutoJoin({ ...boot, answerChannelId: resolveAnswerChannelId(undefined, undefined) })).toEqual({
      action: 'none',
    });
    expect(decideVoiceAutoJoin({ ...boot, autoJoinEnabled: false, answerChannelId: 'text-1' })).toEqual({
      action: 'none',
    });
  });
});
