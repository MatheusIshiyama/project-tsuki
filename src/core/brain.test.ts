import { describe, expect, it } from 'vitest';

import { parseCharacterResponse } from '@/core/brain';

describe('parseCharacterResponse', () => {
  it('parses a valid contract response unchanged', () => {
    const parsed = parseCharacterResponse(
      '{"thought":"private note","speech":"hello there","emotion":"teasing","intensity":0.7}',
    );

    expect(parsed).toEqual({
      thought: 'private note',
      speech: 'hello there',
      emotion: 'teasing',
      intensity: 0.7,
    });
  });

  it('parses a valid contract response wrapped in prose', () => {
    const parsed = parseCharacterResponse(
      'sure: {"thought":null,"speech":"wrapped reply","emotion":"neutral","intensity":0.5} done',
    );

    expect(parsed.speech).toBe('wrapped reply');
  });

  it('speaks plain prose with neutral defaults', () => {
    expect(parseCharacterResponse('  just a plain reply  ')).toEqual({
      thought: null,
      speech: 'just a plain reply',
      emotion: 'neutral',
      intensity: 0.5,
    });
  });

  it('speaks prose that merely contains braces', () => {
    expect(parseCharacterResponse('use {name} in the template').speech).toBe('use {name} in the template');
  });

  it('rejects an empty response', () => {
    expect(() => parseCharacterResponse('   ')).toThrow();
  });

  it('never speaks truncated JSON behind a prose prefix', () => {
    expect(() =>
      parseCharacterResponse('wait, {"thought":"secret plan","speech":"almost there"'),
    ).toThrow();
  });

  it('never speaks single-quoted contract JSON', () => {
    expect(() =>
      parseCharacterResponse("{'thought':'secret plan','speech':'hello','emotion':'neutral','intensity':0.5}"),
    ).toThrow();
  });

  it('never speaks unquoted contract keys', () => {
    expect(() =>
      parseCharacterResponse('{thought:"secret plan",speech:"hello",emotion:"neutral",intensity:0.5}'),
    ).toThrow();
  });

  it('never speaks a fenced JSON attempt that breaks', () => {
    expect(() => parseCharacterResponse('```json\n{"thought":"secret plan","speech":"hello"\n```')).toThrow();
  });

  it('never speaks a complete JSON object with the wrong shape', () => {
    expect(() => parseCharacterResponse('here: {"answer":"not the contract"}')).toThrow();
  });

  it('rejects plain prose too long to speak', () => {
    expect(() => parseCharacterResponse('a'.repeat(2001))).toThrow();
  });
});
