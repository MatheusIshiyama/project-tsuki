// ? A reply synthesizes whole, in one call. Sentence chunking was
// ? removed after the first live test on 2026-12-13: short phrases
// ? gave the voice clone too little context and her identity drifted
// ? between chunks. Splitting survives only for extremely large
// ? replies, where one synthesis would mean a very long wait before
// ? she starts speaking and a long single generation to hold
// ? together. 600 characters is roughly 90 to 100 words, around 40
// ? seconds of speech, far beyond a normal conversational reply, so
// ? ordinary replies never split. Above it, sentences merge into
// ? balanced large chunks, never tiny phrases: a 700 character reply
// ? becomes two chunks near 350 each, not 600 plus a 100 tail.
const MAX_WHOLE_CHARS = 600;

export function chunkSpeech(text: string): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();

  if (!cleaned) return [];
  if (cleaned.length <= MAX_WHOLE_CHARS) return [cleaned];

  const parts = splitIntoParts(cleaned);
  const chunkCount = Math.ceil(cleaned.length / MAX_WHOLE_CHARS);
  const target = cleaned.length / chunkCount;
  const chunks: string[] = [];

  let current = '';

  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index] ?? '';
    const partsLeft = parts.length - index;
    const chunksLeft = chunkCount - chunks.length;

    // ? Cut once this chunk reaches the balanced target, or when the
    // ? remaining parts must each start their own chunk.
    if (current && (current.length >= target || partsLeft < chunksLeft)) {
      chunks.push(current);
      current = part;
    } else {
      current = current ? `${current} ${part}` : part;
    }
  }

  if (current) chunks.push(current);

  return chunks;
}

// ? Sentences first. One giant sentence falls back to clauses, and
// ? one giant clause to words, so even unpunctuated text can split.
function splitIntoParts(text: string): string[] {
  const sentences = (text.match(/[^.!?…]+[.!?…]+["')\]]*|[^.!?…]+$/g) ?? [text]).map((sentence) => sentence.trim()).filter(Boolean);

  if (sentences.length > 1) return sentences;

  const clauses = text
    .split(/(?<=[,;:])\s+/)
    .map((clause) => clause.trim())
    .filter(Boolean);

  if (clauses.length > 1) return clauses;

  return text.split(' ');
}
