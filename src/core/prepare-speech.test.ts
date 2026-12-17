import { describe, expect, it } from 'vitest';

import { prepareSpeechText } from '@/core/prepare-speech';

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

  it('leaves written laughter alone, the brain contract keeps it out of speech', () => {
    expect(prepareSpeechText('Agora você fica rápido? O que isso quer dizer, kkk.', { language: 'pt-BR' })).toBe(
      'Agora você fica rápido? O que isso quer dizer, kkk.',
    );
    expect(prepareSpeechText('That worked, haha!')).toBe('That worked, haha!');
  });

  it('leaves abbreviations untouched in every language, the LLM layer expands them', () => {
    expect(prepareSpeechText('vc tá btw', { language: 'pt-BR' })).toBe('vc tá btw.');
    expect(prepareSpeechText('vc tá btw', { language: 'ja' })).toBe('vc tá btw.');
    expect(prepareSpeechText('vc tá btw')).toBe('vc tá btw.');
  });
});
