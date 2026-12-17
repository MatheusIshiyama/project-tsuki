import type { PrepareSpeechTextOptions } from '@/surfaces/discord/voice/types';

// ? Chat text is written to be read, not spoken. Markdown markers,
// ? emoji, mentions, links and code blocks make synthesis stumble
// ? or read symbols out loud, so replies pass through here before
// ? synthesis. The text channel always keeps the original; only the
// ? spoken copy is cleaned. This pass is generic and deterministic:
// ? it removes artifacts every language shares and never rewrites
// ? words. Language-specific preparation, expanding chat
// ? abbreviations, numbers and symbols in whatever language the
// ? character speaks, is the LLM layer in speech-preparer.ts,
// ? because a dictionary per language does not scale. This pass is
// ? also the fallback when that layer is off or fails. Normal
// ? punctuation and foreign technical terms are preserved.
export function prepareSpeechText(text: string, options: PrepareSpeechTextOptions = {}): string {
  const portuguese = (options.language ?? '').toLowerCase().startsWith('pt');
  let cleaned = text;

  // ? Code blocks are never spoken line by line. A short placeholder
  // ? tells him where the code went; inline code keeps its content,
  // ? commands and file names are often the point of the sentence.
  cleaned = cleaned.replace(/```[\s\S]*?(?:```|$)/g, portuguese ? ' Deixei o código no chat. ' : ' I left the code in the chat. ');
  cleaned = cleaned.replace(/`([^`]+)`/g, '$1');

  // ? Images keep their alt text, links keep their label. A bare URL
  // ? on its own line becomes a placeholder; inline it is dropped,
  // ? because spelling a URL out loud helps nobody.
  cleaned = cleaned.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  cleaned = cleaned.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  cleaned = cleaned.replace(/^[ \t]*https?:\/\/\S+[ \t]*$/gm, portuguese ? 'Deixei o link no chat.' : 'I left the link in the chat.');
  cleaned = cleaned.replace(/https?:\/\/\S+/g, ' ');
  cleaned = cleaned.replace(/\bwww\.\S+/g, ' ');

  // ? Discord markup: mentions, channel and role tags, custom emoji
  // ? and timestamps carry ids, not words. Everyone and here pings
  // ? are addressing, not speech.
  cleaned = cleaned.replace(/<a?:[^:>]+:\d+>/g, ' ');
  cleaned = cleaned.replace(/<[@#][!&]?\d+>/g, ' ');
  cleaned = cleaned.replace(/<t:\d+(?::[a-zA-Z])?>/g, ' ');
  cleaned = cleaned.replace(/@(everyone|here)\b/g, ' ');

  cleaned = cleaned.replace(/\|\|([^|]+)\|\|/g, '$1');

  cleaned = cleaned.replace(/[\p{Emoji_Presentation}\u{1F300}-\u{1FAFF}\u2600-\u27BF]/gu, ' ');
  cleaned = cleaned.replace(/[\uFE0F\u200D]/g, '');

  // ? Line structure becomes sentences: headings, quotes, bullets
  // ? and numbered items lose their markers, and a line without
  // ? ending punctuation gains a period so items do not run
  // ? together into one breathless phrase.
  cleaned = cleaned
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => !/^\|?[\s:|-]+\|?$/.test(line) || /[a-zA-Z0-9]/.test(line))
    .map((line) =>
      line
        .replace(/^#{1,6}\s+/, '')
        .replace(/^>\s?/, '')
        .replace(/^[-*+]\s+/, '')
        .replace(/^\d+[.)]\s+/, '')
        .replace(/\|/g, ', '),
    )
    .filter(Boolean)
    .map((line) => (/[.!?…:;,]$/.test(line) ? line : `${line}.`))
    .join(' ');

  // ? Emphasis markers go, the words stay.
  cleaned = cleaned.replace(/\*\*([^*]+)\*\*/g, '$1');
  cleaned = cleaned.replace(/__([^_]+)__/g, '$1');
  cleaned = cleaned.replace(/\*([^*]+)\*/g, '$1');
  cleaned = cleaned.replace(/_([^_]+)_/g, '$1');
  cleaned = cleaned.replace(/~~([^~]+)~~/g, '$1');

  // ? Emoticons carry tone in text and noise in audio.
  cleaned = cleaned.replace(/(^|\s)(?::\)|;\)|:D|:P|:p|:\(|<3|\^\^|xD|XD)(?=\s|$|[.!?,])/g, '$1');

  // ? Laughter shorthand is tone in text and literal letters in
  // ? audio: synthesis reads kkk out loud, and the LLM layer kept
  // ? it in a live turn even after the gate paid for preparation.
  // ? Removing it here covers both paths, the cleaned text before
  // ? the gate and the model output cleaned again after it, and a
  // ? reply that is only laughter plus clean prose no longer pays
  // ? the LLM call at all. Pattern based, standalone tokens only,
  // ? so a word that merely contains those letters is untouched.
  // ? The rs form stays case sensitive: RS is a place, not laughter.
  cleaned = cleaned.replace(/(?<![\p{L}\p{N}])(?:k{2,}|(?:hue){2,}|(?:hua){2,}|(?:hu){3,}|lo+l|lmao+|lmfao+)(?![\p{L}\p{N}])/giu, ' ');
  cleaned = cleaned.replace(/(?<![\p{L}\p{N}])(?:(?:ha){2,}h?|(?:he){2,}h?|(?:ah){2,}a?)(?![\p{L}\p{N}])/giu, ' ');
  cleaned = cleaned.replace(/(?<![\p{L}\p{N}])(?:rs|Rs)(?:rs)*(?![\p{L}\p{N}])/gu, ' ');

  // ? Removal can orphan the comma that introduced the laughter.
  cleaned = cleaned.replace(/,\s*([.!?…])/g, '$1');
  cleaned = cleaned.replace(/(^|[.!?…])\s*,\s*/g, '$1 ');

  // ? Symbols with a spoken form. Digits stay digits; synthesis
  // ? reads numbers better than a hand-rolled expansion would.
  cleaned = cleaned.replace(/(\d)\s*%/g, portuguese ? '$1 por cento' : '$1 percent');
  cleaned = cleaned.replace(/\s&\s/g, portuguese ? ' e ' : ' and ');
  cleaned = cleaned.replace(/#(\w+)/g, '$1');
  cleaned = cleaned.replace(/(\w)_(\w)/g, '$1 $2');

  // ? Repeated punctuation collapses to one mark, ellipsis stays an
  // ? ellipsis. Prosody needs the pause, not the pileup.
  cleaned = cleaned.replace(/\.{4,}/g, '...');
  cleaned = cleaned.replace(/([!?])[!?]+/g, '$1');
  cleaned = cleaned.replace(/([,;:])\1+/g, '$1');
  cleaned = cleaned.replace(/\s+([.!?…,:;])/g, '$1');
  cleaned = cleaned.replace(/\s+/g, ' ').trim();

  if (!/[\p{L}\p{N}]/u.test(cleaned)) return '';
  if (/[\p{L}\p{N}]$/u.test(cleaned)) cleaned = `${cleaned}.`;

  return cleaned;
}
