import type { SpeechPreparationReason } from '@/surfaces/discord/voice/types';

// ? Cheap gate before the preparation call: null means clean prose.
// ? Abbreviations with a vowel slip through and are spoken as written.
const DIGIT = /\p{Nd}/u;
const LEFTOVER_SYMBOL = /[$€£¥₹₽¢@#=+/\\_]/u;
const ACRONYM = /(?<![\p{L}\p{N}])\p{Lu}{2,}(?![\p{L}\p{N}])/u;
const WORD = /\p{L}+/gu;
const VOWEL = /[aeiouyàáâãäåæèéêëìíîïòóôõöøùúûüýÿœ]/iu;

export function needsSpeechPreparation(text: string): SpeechPreparationReason | null {
  if (DIGIT.test(text)) return 'digit';
  if (LEFTOVER_SYMBOL.test(text)) return 'symbol';
  if (ACRONYM.test(text)) return 'acronym';

  // ? A vowelless word is chat shorthand. Y counts as a vowel so words
  // ? like my and by never trigger the call.
  for (const word of text.match(WORD) ?? []) {
    if (word.length >= 2 && !VOWEL.test(word)) return 'abbreviation';
  }

  return null;
}
