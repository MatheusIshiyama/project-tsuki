import type { EndpointJudgeReason } from '@/surfaces/discord/voice/types';

// ? The endpoint judge costs a quiet window plus an LLM call on
// ? every turn, even when the transcript already reads as a finished
// ? short command or question. This gate is the cheap check before
// ? that call: it returns the reason the buffered text is ambiguous
// ? enough to be worth judging, or null when it clearly looks
// ? complete and can flush after the fast quiet window instead. It
// ? is deliberately conservative, because the judge exists to avoid
// ? cutting a thought in the middle: a false fast path is worse
// ? than a wasted judge call, so anything unsure goes to the judge.
// ? The aggregator does not receive the character language, so the
// ? word lists below are one small combined pt-BR and English set,
// ? kept generic. A new signal enters with a test from a real
// ? phrase, not by guessing.

// ? A long complete sentence is exactly how a detailed explanation
// ? sounds between pauses, so length alone sends it to the judge
// ? and the full quiet window, even with closing punctuation. The
// ? fast path is only for short commands, questions and answers.
const MAX_FAST_WORDS = 12;

const WORD = /[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu;
const ELLIPSIS = /(?:\.\.\.|…)$/u;
const OPEN_PUNCTUATION = /[,;:/-]$/u;
const FINAL_PUNCTUATION = /[.!?]$/u;

// ? Words a finished thought does not end on: conjunctions,
// ? prepositions, articles, possessives and auxiliaries waiting
// ? for the rest of the clause.
const TRAILING_WORDS = new Set([
  'e',
  'ou',
  'mas',
  'porque',
  'pois',
  'que',
  'se',
  'quando',
  'como',
  'onde',
  'para',
  'pra',
  'pro',
  'com',
  'sem',
  'de',
  'do',
  'da',
  'dos',
  'das',
  'em',
  'no',
  'na',
  'nos',
  'nas',
  'por',
  'pelo',
  'pela',
  'pelos',
  'pelas',
  'ao',
  'à',
  'aos',
  'às',
  'um',
  'uma',
  'uns',
  'umas',
  'o',
  'a',
  'os',
  'as',
  'meu',
  'minha',
  'meus',
  'minhas',
  'seu',
  'sua',
  'seus',
  'suas',
  'quero',
  'quer',
  'vou',
  'vai',
  'estava',
  'está',
  'tá',
  'é',
  'são',
  'era',
  'and',
  'or',
  'but',
  'because',
  'if',
  'when',
  'while',
  'to',
  'for',
  'with',
  'without',
  'of',
  'in',
  'on',
  'at',
  'by',
  'from',
  'about',
  'into',
  'the',
  'an',
  'my',
  'your',
  'his',
  'her',
  'their',
  'our',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'being',
  'will',
  'would',
  'can',
  'could',
  'should',
  'shall',
  'may',
  'might',
  'must',
  'want',
  'wants',
  'going',
  'gonna',
  'wanna',
  'do',
  'does',
  'have',
  'has',
]);

// ? Auxiliaries a question can legitimately end on, like asking
// ? what time it is in pt-BR, where the copula closes the
// ? question. Without the question mark they still trail.
const AUXILIARY_WORDS = new Set([
  'é',
  'são',
  'tá',
  'está',
  'estava',
  'era',
  'quer',
  'vou',
  'vai',
  'is',
  'are',
  'was',
  'were',
  'do',
  'does',
  'have',
  'has',
  'can',
  'could',
  'would',
  'should',
  'will',
]);

// ? Fillers that announce the speaker is still reaching for the
// ? next words.
const HESITATION_WORDS = new Set(['tipo', 'hum', 'hmm', 'uh', 'umm', 'er', 'erm', 'ah', 'eh', 'hã', 'han', 'ahm']);

// ? One-word discourse markers that open a thought instead of
// ? closing one.
const DISCOURSE_WORDS = new Set(['então', 'aí', 'ai', 'bom', 'assim', 'sabe', 'né']);

// ? Question words. Starting with one and not closing with a
// ? question mark leaves the thought open, and ending a question
// ? on one, like asking where something went, is complete.
const QUESTION_WORDS = new Set([
  'como',
  'onde',
  'quando',
  'quem',
  'qual',
  'quais',
  'quanto',
  'quanta',
  'quantos',
  'quantas',
  'quê',
  'cadê',
  'what',
  'where',
  'when',
  'who',
  'whom',
  'whose',
  'which',
  'how',
  'why',
]);

// ? Short acknowledgments that stand alone as a whole answer, even
// ? when transcription left the punctuation off.
const ACKNOWLEDGMENT_WORDS = new Set([
  'sim',
  'não',
  'nao',
  'beleza',
  'tá',
  'ta',
  'ok',
  'okay',
  'yes',
  'yeah',
  'sure',
  'entendi',
  'obrigado',
  'obrigada',
  'valeu',
  'pronto',
  'certo',
  'bom',
  'muito',
  'perfeito',
  'combinado',
  'fechado',
  'pode',
  'deixar',
  'ser',
]);

// ? Imperative openers of a short command, the other shape that is
// ? clearly complete without closing punctuation.
const COMMAND_WORDS = new Set([
  'para',
  'espera',
  'olha',
  'escuta',
  'vem',
  'vai',
  'abre',
  'fecha',
  'manda',
  'mostra',
  'fala',
  'conta',
  'explica',
  'repete',
  'continua',
  'volta',
  'procura',
  'busca',
  'stop',
  'wait',
  'look',
  'listen',
  'come',
  'open',
  'close',
  'send',
  'show',
  'tell',
  'explain',
  'repeat',
  'continue',
  'check',
  'run',
  'start',
  'search',
]);

export function needsEndpointJudge(text: string): EndpointJudgeReason | null {
  const trimmed = text.trim().replace(/["”’)\]]+$/u, '');
  const words = trimmed.toLowerCase().match(WORD) ?? [];

  if (words.length === 0) return 'fragment';
  if (ELLIPSIS.test(trimmed)) return 'hesitation';
  if (OPEN_PUNCTUATION.test(trimmed)) return 'open-punctuation';

  const first = words[0] ?? '';
  const last = words[words.length - 1] ?? '';
  const endsWithQuestion = trimmed.endsWith('?');

  // ? A question can end on its question word or its auxiliary.
  // ? Anything else ending on a trailing word is a clause missing
  // ? its second half.
  if (TRAILING_WORDS.has(last) && !(endsWithQuestion && (QUESTION_WORDS.has(last) || AUXILIARY_WORDS.has(last)))) {
    return 'trailing-word';
  }
  if (HESITATION_WORDS.has(last)) return 'hesitation';
  if (words.length === 1 && DISCOURSE_WORDS.has(first)) return 'fragment';
  if (words.length > MAX_FAST_WORDS) return 'long-thought';

  const startsWithQuestion = QUESTION_WORDS.has(first) || `${first} ${words[1] ?? ''}` === 'o que' || `${first} ${words[1] ?? ''}` === 'por que';

  if (startsWithQuestion && !endsWithQuestion) return 'open-question';
  if (FINAL_PUNCTUATION.test(trimmed)) return null;
  if (words.length <= 3 && words.every((word) => ACKNOWLEDGMENT_WORDS.has(word))) return null;
  if (words.length <= 5 && COMMAND_WORDS.has(first)) return null;

  return 'no-closing-punctuation';
}
