// ? Replies synthesize whole; short chunks drift the cloned identity.
// ? Only replies over 600 characters split, into balanced chunks.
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

// ? Giant sentences fall back to clauses, then words, so text splits.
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
