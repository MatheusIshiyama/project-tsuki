import { describe, expect, it } from 'vitest';

import { needsSpeechPreparation } from '@/surfaces/discord/voice/needs-speech-preparation';

describe('needsSpeechPreparation', () => {
  it('skips clean prose', () => {
    expect(needsSpeechPreparation('That sounds good, tell me more about it.')).toBeNull();
    expect(needsSpeechPreparation('Wait, really? That is great.')).toBeNull();
    expect(needsSpeechPreparation('The deploy is on main, just commit it.')).toBeNull();
  });

  it('skips words where y carries the vowel sound', () => {
    expect(needsSpeechPreparation('My turn, try it by yourself.')).toBeNull();
  });

  it('prepares text with a digit', () => {
    expect(needsSpeechPreparation('The meeting moved to 3 in the afternoon.')).toBe('digit');
    expect(needsSpeechPreparation('It costs 50 reais now.')).toBe('digit');
  });

  it('prepares text with a leftover symbol', () => {
    expect(needsSpeechPreparation('It costs $ in the store.')).toBe('symbol');
    expect(needsSpeechPreparation('Send it to ana@example.com please.')).toBe('symbol');
    expect(needsSpeechPreparation('Pick this and/or that one.')).toBe('symbol');
    expect(needsSpeechPreparation('The value is a_b here.')).toBe('symbol');
  });

  it('prepares text with an uppercase acronym', () => {
    expect(needsSpeechPreparation('The API answered fine this time.')).toBe('acronym');
    expect(needsSpeechPreparation('She speaks in pt-BR at home.')).toBe('acronym');
  });

  it('does not treat a capitalized word as an acronym', () => {
    expect(needsSpeechPreparation('Brazil is where she lives now.')).toBeNull();
  });

  it('prepares text with a vowel-less abbreviation', () => {
    expect(needsSpeechPreparation('btw, that worked.')).toBe('abbreviation');
    expect(needsSpeechPreparation('pls send it again.')).toBe('abbreviation');
    expect(needsSpeechPreparation('vc viu isso hj.')).toBe('abbreviation');
    expect(needsSpeechPreparation('pq sim, foi assim.')).toBe('abbreviation');
  });

  it('reports the first reason in gate order', () => {
    expect(needsSpeechPreparation('The API has 3 routes.')).toBe('digit');
    expect(needsSpeechPreparation('btw the API answered.')).toBe('acronym');
  });
});
