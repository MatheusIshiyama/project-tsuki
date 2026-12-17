import type { PrepareSpeechTextOptions } from '@/core/types';

// ? Deterministic cleanup of the spoken copy only; chat keeps the original.
// ? Language-specific expansion is the LLM layer, this pass is its fallback.
export function prepareSpeechText(text: string, options: PrepareSpeechTextOptions = {}): string {
  const portuguese = (options.language ?? '').toLowerCase().startsWith('pt');
  let cleaned = text;

  // ? Code blocks become a placeholder; inline code keeps its content.
  cleaned = cleaned.replace(/```[\s\S]*?(?:```|$)/g, portuguese ? ' Deixei o código no chat. ' : ' I left the code in the chat. ');
  cleaned = cleaned.replace(/`([^`]+)`/g, '$1');

  cleaned = cleaned.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  cleaned = cleaned.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  cleaned = cleaned.replace(/^[ \t]*https?:\/\/\S+[ \t]*$/gm, portuguese ? 'Deixei o link no chat.' : 'I left the link in the chat.');
  cleaned = cleaned.replace(/https?:\/\/\S+/g, ' ');
  cleaned = cleaned.replace(/\bwww\.\S+/g, ' ');

  cleaned = cleaned.replace(/<a?:[^:>]+:\d+>/g, ' ');
  cleaned = cleaned.replace(/<[@#][!&]?\d+>/g, ' ');
  cleaned = cleaned.replace(/<t:\d+(?::[a-zA-Z])?>/g, ' ');
  cleaned = cleaned.replace(/@(everyone|here)\b/g, ' ');

  cleaned = cleaned.replace(/\|\|([^|]+)\|\|/g, '$1');

  cleaned = cleaned.replace(/[\p{Emoji_Presentation}\u{1F300}-\u{1FAFF}\u2600-\u27BF]/gu, ' ');
  cleaned = cleaned.replace(/[\uFE0F\u200D]/g, '');

  // ? Strip line markers and add missing ending punctuation so items do not run together.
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

  cleaned = cleaned.replace(/\*\*([^*]+)\*\*/g, '$1');
  cleaned = cleaned.replace(/__([^_]+)__/g, '$1');
  cleaned = cleaned.replace(/\*([^*]+)\*/g, '$1');
  cleaned = cleaned.replace(/_([^_]+)_/g, '$1');
  cleaned = cleaned.replace(/~~([^~]+)~~/g, '$1');

  cleaned = cleaned.replace(/(^|\s)(?::\)|;\)|:D|:P|:p|:\(|<3|\^\^|xD|XD)(?=\s|$|[.!?,])/g, '$1');

  // ? Digits stay digits; synthesis reads numbers better than an expansion would.
  cleaned = cleaned.replace(/(\d)\s*%/g, portuguese ? '$1 por cento' : '$1 percent');
  cleaned = cleaned.replace(/\s&\s/g, portuguese ? ' e ' : ' and ');
  cleaned = cleaned.replace(/#(\w+)/g, '$1');
  cleaned = cleaned.replace(/(\w)_(\w)/g, '$1 $2');

  cleaned = cleaned.replace(/\.{4,}/g, '...');
  cleaned = cleaned.replace(/([!?])[!?]+/g, '$1');
  cleaned = cleaned.replace(/([,;:])\1+/g, '$1');
  cleaned = cleaned.replace(/\s+([.!?…,:;])/g, '$1');
  cleaned = cleaned.replace(/\s+/g, ' ').trim();

  if (!/[\p{L}\p{N}]/u.test(cleaned)) return '';
  if (/[\p{L}\p{N}]$/u.test(cleaned)) cleaned = `${cleaned}.`;

  return cleaned;
}
