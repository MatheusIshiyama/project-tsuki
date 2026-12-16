import type { SpeechPreparationReason } from '@/surfaces/discord/voice/types';

// ? The LLM speech preparation layer costs a call on every voice
// ? turn, even when deterministic cleanup already left clean prose
// ? that synthesis reads fine as written. This gate is the cheap
// ? check before that call: it returns the reason preparation is
// ? worth paying for, or null when the text can go straight to
// ? synthesis. It reads already cleaned text and stays generic,
// ? with no dictionary per language. Abbreviations written with a
// ? vowel slip through and are spoken as written; a new trigger
// ? enters with a test from a real phrase, not by guessing.
const DIGIT = /\p{Nd}/u;
const LEFTOVER_SYMBOL = /[$€£¥₹₽¢@#=+/\\_]/u;
const ACRONYM = /(?<![\p{L}\p{N}])\p{Lu}{2,}(?![\p{L}\p{N}])/u;
const WORD = /\p{L}+/gu;
const VOWEL = /[aeiouyàáâãäåæèéêëìíîïòóôõöøùúûüýÿœ]/iu;

export function needsSpeechPreparation(text: string): SpeechPreparationReason | null {
  if (DIGIT.test(text)) return 'digit';
  if (LEFTOVER_SYMBOL.test(text)) return 'symbol';
  if (ACRONYM.test(text)) return 'acronym';

  // ? Chat shorthand drops vowels in any language, vc, pq, hj, btw,
  // ? pls. A word of two or more letters with no vowel is that
  // ? shape. Y counts as a vowel so plain English words like my,
  // ? by and try never trigger the call on their own.
  for (const word of text.match(WORD) ?? []) {
    if (word.length >= 2 && !VOWEL.test(word)) return 'abbreviation';
  }

  return null;
}
