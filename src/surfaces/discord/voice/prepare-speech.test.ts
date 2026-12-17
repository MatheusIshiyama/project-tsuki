import { describe, expect, it } from 'vitest';

import { prepareSpeechText } from '@/surfaces/discord/voice/prepare-speech';

describe('prepareSpeechText', () => {
  it('keeps a normal reply and its prosody untouched', () => {
    expect(prepareSpeechText('Wait, really? That is great, tell me more...')).toBe('Wait, really? That is great, tell me more...');
  });

  it('strips markdown emphasis and keeps the words', () => {
    expect(prepareSpeechText('This is **very** *important*, ~~not~~ __really__ ||secret||.')).toBe(
      'This is very important, not really secret.',
    );
  });

  it('keeps link labels and inline code, drops bare urls', () => {
    expect(prepareSpeechText('Run `pnpm test`, see [the docs](https://example.com/docs) or https://example.com/raw now.')).toBe(
      'Run pnpm test, see the docs or now.',
    );
  });

  it('replaces a code block with a placeholder', () => {
    expect(prepareSpeechText('Try this:\n```ts\nconst x = 1;\n```\nIt works.')).toBe('Try this: I left the code in the chat. It works.');
  });

  it('removes mentions, custom emoji, emoji and emoticons', () => {
    expect(prepareSpeechText('<@123> look at this <:wave:456> 🎉 so good :) ^^')).toBe('look at this so good.');
  });

  it('turns lists and headings into sentences', () => {
    expect(prepareSpeechText('# Plan\n- first step\n- second step\n1. final step')).toBe('Plan. first step. second step. final step.');
  });

  it('collapses repeated punctuation and speaks symbols', () => {
    expect(prepareSpeechText('Wow!!! Really??? It is 100% done & ready....')).toBe('Wow! Really? It is 100 percent done and ready...');
  });

  it('returns empty when nothing speakable remains', () => {
    expect(prepareSpeechText('🎉🎉 <@123>')).toBe('');
    expect(prepareSpeechText('   ')).toBe('');
  });

  it('uses Portuguese placeholders and symbols for pt-BR', () => {
    expect(prepareSpeechText('Olha:\n```\ncodigo\n```\nFicou 50% pronto & testado', { language: 'pt-BR' })).toBe(
      'Olha: Deixei o código no chat. Ficou 50 por cento pronto e testado.',
    );
  });

  it('removes laughter shorthand at the end without orphan punctuation', () => {
    expect(prepareSpeechText('Agora você fica rápido? O que isso quer dizer, kkk.', { language: 'pt-BR' })).toBe(
      'Agora você fica rápido? O que isso quer dizer.',
    );
    expect(prepareSpeechText('That worked, haha!')).toBe('That worked!');
  });

  it('removes laughter shorthand mid sentence and at the start', () => {
    expect(prepareSpeechText('foi engraçado kkkk, mas passou rsrs', { language: 'pt-BR' })).toBe('foi engraçado, mas passou.');
    expect(prepareSpeechText('kkk, foi bom demais', { language: 'pt-BR' })).toBe('foi bom demais.');
    expect(prepareSpeechText('huehue that huehuehue worked lol')).toBe('that worked.');
  });

  it('removes laughter variants with repeated letters', () => {
    expect(prepareSpeechText('hahaha hehehe ahahah loool lmaooo rsrsrs')).toBe('');
    expect(prepareSpeechText('kkkkkk')).toBe('');
  });

  it('never touches a word that merely contains laughter letters', () => {
    expect(prepareSpeechText('The bookkeeper kept the skate, he said.')).toBe('The bookkeeper kept the skate, he said.');
    expect(prepareSpeechText('Ele mora no RS e usa ketchup', { language: 'pt-BR' })).toBe('Ele mora no RS e usa ketchup.');
  });

  it('leaves abbreviations untouched in every language, the LLM layer expands them', () => {
    expect(prepareSpeechText('vc tá btw', { language: 'pt-BR' })).toBe('vc tá btw.');
    expect(prepareSpeechText('vc tá btw', { language: 'ja' })).toBe('vc tá btw.');
    expect(prepareSpeechText('vc tá btw')).toBe('vc tá btw.');
  });
});
