import { describe, expect, it } from 'vitest';

import { decideMessageAccess, isAddressedByName, resolveMode } from '@/surfaces/discord/policy';

import type { ChannelConfig } from '@/database/types';
import type { MessageAccessInput, ModeResolutionInput } from '@/surfaces/discord/types';

function input(overrides: Partial<MessageAccessInput> = {}): MessageAccessInput {
  return {
    mode: 'public',
    isOwner: false,
    isAddressed: true,
    lastMessageAt: 0,
    now: 10_000,
    cooldownMs: 5_000,
    ...overrides,
  };
}

describe('decideMessageAccess', () => {
  it('stays silent in unconfigured channels', () => {
    expect(decideMessageAccess(input({ mode: null })).allowed).toBe(false);
  });

  it('keeps personal channels owner-only', () => {
    expect(decideMessageAccess(input({ mode: 'personal' })).allowed).toBe(false);
    expect(decideMessageAccess(input({ mode: 'personal', isOwner: true, isAddressed: false }))).toEqual({
      allowed: true,
      priority: 10,
    });
  });

  it('requires being addressed in public, owner included', () => {
    expect(decideMessageAccess(input({ isAddressed: false })).allowed).toBe(false);
    expect(decideMessageAccess(input({ isOwner: true, isAddressed: false })).allowed).toBe(false);
  });

  it('applies the cooldown to everyone except the owner', () => {
    expect(decideMessageAccess(input({ lastMessageAt: 9_000 })).allowed).toBe(false);
    expect(decideMessageAccess(input({ isOwner: true, lastMessageAt: 9_999 }))).toEqual({
      allowed: true,
      priority: 8,
    });
  });

  it('ranks live above public', () => {
    expect(decideMessageAccess(input({ mode: 'live' })).priority).toBe(5);
    expect(decideMessageAccess(input({ mode: 'public' })).priority).toBe(3);
  });
});

describe('isAddressedByName', () => {
  it('matches the name as a whole word, case-insensitively', () => {
    expect(isAddressedByName('Maay', 'oi maay, tudo bem?')).toBe(true);
    expect(isAddressedByName('Maay', 'maayzinha chegou')).toBe(false);
  });

  it('escapes regex characters in the name', () => {
    expect(isAddressedByName('M.ay', 'oi M.ay')).toBe(true);
    expect(isAddressedByName('M.ay', 'oi Mxay')).toBe(false);
  });
});

describe('resolveMode', () => {
  function config(channelId: string, mode: ChannelConfig['mode']): ChannelConfig {
    return { surface: 'discord', guildId: 'guild', channelId, mode, createdAt: '', updatedAt: '' };
  }

  const configs = new Map<string, ChannelConfig>([
    ['public-channel', config('public-channel', 'public')],
    ['personal-channel', config('personal-channel', 'personal')],
  ]);

  function resolution(overrides: Partial<ModeResolutionInput> = {}): ModeResolutionInput {
    return {
      guildId: 'guild',
      channelId: 'public-channel',
      parentChannelId: null,
      isThread: false,
      authorId: 'guest',
      ownerId: 'owner',
      configs,
      ...overrides,
    };
  }

  it('makes an owner DM personal and a stranger DM silent', () => {
    expect(resolveMode(resolution({ guildId: null, authorId: 'owner' }))).toBe('personal');
    expect(resolveMode(resolution({ guildId: null, authorId: 'guest' }))).toBeNull();
  });

  it('stays silent in unconfigured channels, audit included', () => {
    expect(resolveMode(resolution({ channelId: 'audit-channel' }))).toBeNull();
  });

  it('threads inherit the parent mode, never their own row', () => {
    expect(
      resolveMode(resolution({ channelId: 'thread', parentChannelId: 'personal-channel', isThread: true })),
    ).toBe('personal');
    expect(resolveMode(resolution({ channelId: 'public-channel', parentChannelId: null, isThread: true }))).toBeNull();
  });
});
