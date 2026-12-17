import { z } from 'zod';

import { logger } from '@/core/logger';
import { prepareSpeechText } from '@/core/prepare-speech';

import type { Character, CharacterResponse, IncomingMessage, Mode } from '@/core/types';
import type { MemoryExtractor } from '@/memory/extraction';
import type { MemoryReflector } from '@/memory/reflection';
import type { ShortTermMemory } from '@/memory/short-term';
import type { MemoryMatch, MemoryStore } from '@/memory/types';
import type { LLMRouter } from '@/providers/llm';
import type { ResponseFormat } from '@/providers/llm/types';
import type { RerankerProvider } from '@/providers/reranker/types';

// ? text and speech are optional in the raw output so a missing one falls back
// ? instead of failing the turn. The normalized response always carries both.
const responseSchema = z.object({
  thought: z.string().nullable(),
  text: z.string().nullable().optional(),
  speech: z.string().nullable().optional(),
  // ? Not in the soul contract, so the model is never asked for these. Optional
  // ? so a reply carrying them still parses; defaults are applied below.
  emotion: z.enum(['neutral', 'happy', 'excited', 'sad', 'angry', 'surprised', 'sleepy', 'teasing', 'soft']).optional(),
  intensity: z.number().min(0).max(1).optional(),
});

// ? Derived from the parser schema so they cannot drift. Strict mode requires
// ? text and speech on the wire (null allowed); the parser still guards plain replies.
const { $schema: _schemaMarker, ...characterResponseSchema } = z.toJSONSchema(
  responseSchema.omit({ emotion: true, intensity: true }).required({ text: true, speech: true }),
);

export const characterResponseFormat: ResponseFormat = {
  name: 'character_response',
  schema: characterResponseSchema,
};

// ? Plain prose is speakable, attempted JSON never is: a broken contract may
// ? carry the private thought, so any contract marker fails the turn.
const contractMarker = /(?:^|[\s{,])["']?(?:thought|text|speech|emotion|intensity)["']?\s*:|```\s*json/i;

const maxPlainSpeechLength = 2000;

// ? History marker for a reply barge-in cut off, so she does not
// ? pretend the heard part was the whole answer.
function interruptedField(value: string | null | undefined): string {
  return value ? `${value} [interrupted]` : '[interrupted before speaking]';
}

function cleanField(value: string | null | undefined): string | null {
  const trimmed = value?.trim();

  return trimmed ? trimmed : null;
}

export function parseCharacterResponse(text: string, language?: string): CharacterResponse {
  const trimmed = text.trim();

  if (!trimmed) throw new Error('Persona model returned an empty response');

  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');

  if (start >= 0 && end > start) {
    let candidate: unknown;

    try {
      candidate = JSON.parse(trimmed.slice(start, end + 1));
    } catch (error) {
      if (start === 0 || contractMarker.test(trimmed)) throw error;
    }

    // ? A complete JSON object with the wrong shape is never prose to speak raw.
    if (candidate !== undefined) {
      const parsed = responseSchema.parse(candidate);
      const replyText = cleanField(parsed.text);
      const replySpeech = cleanField(parsed.speech);

      return {
        thought: parsed.thought,
        // ? Missing speech speaks the cleaned chat text, so markup never reaches synthesis.
        text: replyText ?? replySpeech,
        speech: replySpeech ?? (replyText ? prepareSpeechText(replyText, { language }) || null : null),
        emotion: parsed.emotion ?? 'neutral',
        intensity: parsed.intensity ?? 0.5,
      };
    }
  } else if (start === 0 || contractMarker.test(trimmed)) {
    throw new Error('Persona model returned attempted JSON that does not parse');
  }

  if (trimmed.length > maxPlainSpeechLength) throw new Error('Persona model returned plain text that is too long to speak');

  logger.warn(`Persona model replied in plain text (${trimmed.length} chars), speaking it as-is`, { tag: 'brain' });

  return {
    thought: null,
    text: trimmed,
    speech: trimmed,
    emotion: 'neutral',
    intensity: 0.5,
  };
}

export interface BrainOptions {
  character: Character;
  llm: LLMRouter;
  memory: ShortTermMemory;
  longTermMemory: MemoryStore;
  reranker: RerankerProvider;
  extractor: MemoryExtractor;
  reflector: MemoryReflector;
  personaModel: string;
}

export class Brain {
  private readonly character: Character;
  private readonly llm: LLMRouter;
  private readonly memory: ShortTermMemory;
  private readonly longTermMemory: MemoryStore;
  private readonly reranker: RerankerProvider;
  private readonly extractor: MemoryExtractor;
  private readonly reflector: MemoryReflector;
  private readonly personaModel: string;

  constructor(options: BrainOptions) {
    this.character = options.character;
    this.llm = options.llm;
    this.memory = options.memory;
    this.longTermMemory = options.longTermMemory;
    this.reranker = options.reranker;
    this.extractor = options.extractor;
    this.reflector = options.reflector;
    this.personaModel = options.personaModel;
  }

  async handle(message: IncomingMessage): Promise<CharacterResponse> {
    const key = `${message.surface}:${message.conversationId}:${message.mode}`;

    // ? Replay raw as the persona examples teach: owner as-is, others in a <from>
    // ? tag, reply as JSON without thought. Turns without isOwner replay as others.
    const history = this.memory.history(key).map((turn) => ({
      role: turn.role,
      content:
        turn.role === 'assistant'
          ? JSON.stringify({
              thought: null,
              // ? Marker rides the text field only; speech stays clean so
              // ? she never learns to say it out loud.
              text: turn.interrupted ? interruptedField(turn.text) : turn.text,
              speech: turn.interrupted ? (turn.speech ?? '') : (turn.speech ?? turn.text),
            })
          : turn.isOwner
            ? turn.text
            : `<from>${turn.authorName ?? 'unknown'}</from>: ${turn.text}`,
    }));

    const recentContext = this.memory
      .history(key)
      .slice(-4)
      .map((turn) => turn.text)
      .join('\n');

    const searchQuery = recentContext ? `${recentContext}\n${message.text}` : message.text;

    const visibleIn: Mode[] =
      message.mode === 'personal' ? ['personal', 'live', 'public'] : message.mode === 'live' ? ['live', 'public'] : ['public'];

    const candidates = await this.longTermMemory.search(searchQuery, {
      limit: 20,
      visibleIn,
      // ? Loose triage, the reranker decides. e5-base calibration: relevant scored
      // ? 0.80 to 0.84, irrelevant up to 0.79; context in the query can dilute scores.
      minSimilarity: 0.75,
      registerAccess: false,
    });

    let memories: MemoryMatch[];

    try {
      // ? Search uses context to build the pool; the reranker judges this message only.
      const { scores, latencyMs } = await this.reranker.score(
        message.text,
        candidates.map((candidate) => candidate.memory.text),
      );

      const ranked = candidates
        .map((candidate, index) => ({ ...candidate, rerankScore: scores[index] ?? 0 }))
        .sort((a, b) => b.rerankScore - a.rerankScore);

      memories = ranked.filter((match) => match.rerankScore >= 0.1).slice(0, 5);

      for (const match of ranked) {
        logger.debug(
          `Memory candidate (similarity ${match.similarity.toFixed(3)}, rerank ${match.rerankScore.toFixed(3)}): ${match.memory.text}`,
          { tag: 'memory' },
        );
      }

      logger.debug(`Reranked ${candidates.length} candidate(s) in ${latencyMs}ms, kept ${memories.length}`, {
        tag: 'memory',
      });
    } catch (error) {
      // ! reranker down should not silence her; fall back to the similarity cut
      logger.warn('Reranker failed, falling back to similarity recall', { tag: 'memory', data: error });

      // ? e5-base calibration: relevant scored 0.82 to 0.84, irrelevant up to 0.79.
      memories = candidates.filter((candidate) => candidate.similarity >= 0.81).slice(0, 5);
    }

    if (memories.length) {
      await this.longTermMemory.markAccessed(memories.map((match) => match.memory.id));
    }

    const memoryBlock = memories.length
      ? [
          'Things you remember that may be relevant. Use them only if they fit naturally, never mention them just to show you remember, and treat uncertain ones as guesses, not facts:',
          ...memories.map((match) => {
            const date = match.memory.updatedAt.toISOString().slice(0, 10);
            const uncertain = match.memory.confidence < 0.6 ? ', uncertain' : '';

            return `- [${match.memory.kind}, ${date}${uncertain}] ${match.memory.text}`;
          }),
        ]
      : [];

    // ? The soul is the whole persona prompt, contract included. Engine context
    // ? (language, memory) goes in a second system message, never appended to it.
    const contextPrompt = [
      '<context>',
      `Your primary language is ${this.character.language}. Speak it by default.`,
      'Switch languages only when the person is clearly speaking another language to you, or explicitly asks you to.',
      'Quoted text, code, names and technical terms do not count as a language switch.',
      'When asked to translate, translate only the requested content and keep the rest of your reply in the conversation language.',
      '',
      'You have a long-term memory. Important things from your conversations are kept automatically and come back to you when relevant. You do not need a tool or permission to remember, and you should never claim you cannot keep something.',
      ...memoryBlock,
      '</context>',
    ].join('\n');

    try {
      // ? No maxTokens cap: truncating the JSON mid-reply would fail the turn.
      const result = await this.llm.complete(
        [
          {
            role: 'system',
            content: this.character.soul,
          },
          {
            role: 'system',
            content: contextPrompt,
          },
          ...history,
          {
            role: 'user',
            // ? No <from> tag means the owner, as the persona examples teach.
            content: message.author.isOwner ? message.text : `<from>${message.author.displayName}</from>: ${message.text}`,
          },
        ],
        {
          model: this.personaModel,
          temperature: 0.85,
          topP: 0.95,
          frequencyPenalty: 0.3,
          presencePenalty: 0.2,
          responseFormat: characterResponseFormat,
        },
      );

      const parsed = parseCharacterResponse(result.text, this.character.language);

      this.memory.remember(key, {
        role: 'user',
        authorName: message.author.displayName,
        isOwner: message.author.isOwner,
        text: message.text,
        at: message.receivedAt,
      });

      if (parsed.text) {
        this.memory.remember(key, {
          role: 'assistant',
          authorName: null,
          text: parsed.text,
          speech: parsed.speech,
          at: new Date(),
        });

        // ? Extraction sees the posted text; thought never reaches it.
        if (message.author.isOwner) {
          void this.learn(message, parsed.text);
        }
      }

      return parsed;
    } catch (error) {
      // ! silent fallback, she goes quiet instead of crashing the surface
      logger.error('Brain failed to produce a response', { tag: 'brain', data: error });

      return {
        thought: null,
        text: null,
        speech: null,
        emotion: 'neutral',
        intensity: 0.5,
      };
    }
  }

  // ? Extraction first so reflection counts new memories; both swallow failures.
  private async learn(message: IncomingMessage, text: string): Promise<void> {
    await this.extractor.extract({ message, text });
    await this.reflector.maybeReflect();
  }
}
