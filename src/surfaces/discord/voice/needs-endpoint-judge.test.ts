import { describe, expect, it } from 'vitest';

import { needsEndpointJudge } from '@/surfaces/discord/voice/needs-endpoint-judge';

describe('needsEndpointJudge', () => {
  it('skips the judge for a short closed question', () => {
    expect(needsEndpointJudge('What time is it?')).toBeNull();
    expect(needsEndpointJudge('Did the deploy pass?')).toBeNull();
  });

  it('skips the judge for a short complete statement', () => {
    expect(needsEndpointJudge('The deploy passed this time.')).toBeNull();
    expect(needsEndpointJudge('That makes sense now.')).toBeNull();
  });

  it('skips the judge for a short command without punctuation', () => {
    expect(needsEndpointJudge('Stop the music')).toBeNull();
    expect(needsEndpointJudge('Show me the log')).toBeNull();
    expect(needsEndpointJudge('Wait')).toBeNull();
  });

  it('skips the judge for a short acknowledgment', () => {
    expect(needsEndpointJudge('Okay')).toBeNull();
    expect(needsEndpointJudge('Sure, thanks.')).toBeNull();
  });

  it('judges a trailing conjunction or preposition', () => {
    expect(needsEndpointJudge('The deploy failed because')).toBe('trailing-word');
    expect(needsEndpointJudge('I was thinking about')).toBe('trailing-word');
    expect(needsEndpointJudge('Send it to the')).toBe('trailing-word');
  });

  it('judges a trailing word even with closing punctuation', () => {
    expect(needsEndpointJudge('I was thinking about.')).toBe('trailing-word');
  });

  it('judges hesitation and open punctuation', () => {
    expect(needsEndpointJudge('I was going to say...')).toBe('hesitation');
    expect(needsEndpointJudge('First the migration,')).toBe('open-punctuation');
    expect(needsEndpointJudge('The plan is this:')).toBe('open-punctuation');
  });

  it('judges a question word without a closing question mark', () => {
    expect(needsEndpointJudge('How does the cache work')).toBe('open-question');
    expect(needsEndpointJudge('Where did the log go')).toBe('open-question');
  });

  it('skips the judge for a question ending on its question word', () => {
    expect(needsEndpointJudge('Where did it go to, and why?')).toBeNull();
  });

  it('judges a long complete sentence, the shape of an explanation between pauses', () => {
    expect(
      needsEndpointJudge('The migration timed out while the old schema was still locked by another process on the server.'),
    ).toBe('long-thought');
  });

  it('judges plain text with no closing punctuation', () => {
    expect(needsEndpointJudge('The deploy passed this time')).toBe('no-closing-punctuation');
    expect(needsEndpointJudge('Hello there')).toBe('no-closing-punctuation');
  });

  it('judges an empty buffer as a fragment', () => {
    expect(needsEndpointJudge('   ')).toBe('fragment');
  });

  // ? pt-BR is the behavior under test here: trailing words,
  // ? hesitation, discourse openers, commands and acknowledgments
  // ? in the language he actually speaks to her.
  it('skips the judge for a short complete pt-BR question and command', () => {
    expect(needsEndpointJudge('Que horas são?')).toBeNull();
    expect(needsEndpointJudge('Como você tá?')).toBeNull();
    expect(needsEndpointJudge('Você viu o deploy?')).toBeNull();
    expect(needsEndpointJudge('Para de falar')).toBeNull();
    expect(needsEndpointJudge('Me mostra o log.')).toBeNull();
  });

  it('skips the judge for a pt-BR acknowledgment', () => {
    expect(needsEndpointJudge('Beleza')).toBeNull();
    expect(needsEndpointJudge('Tá bom')).toBeNull();
    expect(needsEndpointJudge('Entendi.')).toBeNull();
  });

  it('judges pt-BR trailing words and hesitation', () => {
    expect(needsEndpointJudge('O deploy falhou porque')).toBe('trailing-word');
    expect(needsEndpointJudge('Eu estava pensando em')).toBe('trailing-word');
    expect(needsEndpointJudge('Aí eu fui testar tipo')).toBe('hesitation');
    expect(needsEndpointJudge('Então')).toBe('fragment');
  });

  it('judges a pt-BR question word without a closing question mark', () => {
    expect(needsEndpointJudge('Como que fica o cache')).toBe('open-question');
    expect(needsEndpointJudge('O que você achou disso')).toBe('open-question');
  });

  it('skips the judge for a pt-BR question ending on its question word', () => {
    expect(needsEndpointJudge('Você foi para onde?')).toBeNull();
  });
});
