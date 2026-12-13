import { describe, expect, it } from 'vitest';

import { decideMessageAccess, isAddressedByName } from '@/surfaces/discord/policy';

import type { MessageAccessInput } from '@/surfaces/discord/types';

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
