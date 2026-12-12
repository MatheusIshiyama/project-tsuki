import { z } from 'zod';

import { logger } from '@/core/logger';

import type { Character, CharacterResponse, IncomingMessage, Mode } from '@/core/types';
import type { MemoryExtractor } from '@/memory/extraction';
import type { ShortTermMemory } from '@/memory/short-term';
import type { MemoryStore } from '@/memory/types';
import type { LLMRouter } from '@/providers/llm';

const responseSchema = z.object({
  thought: z.string().nullable(),
  speech: z.string().nullable(),
  emotion: z.enum(['neutral', 'happy', 'excited', 'sad', 'angry', 'surprised', 'sleepy', 'teasing', 'soft']),
  intensity: z.number().min(0).max(1),
});

export interface BrainOptions {
  character: Character;
  llm: LLMRouter;
  memory: ShortTermMemory;
  longTermMemory: MemoryStore;
  extractor: MemoryExtractor;
  personaModel: string;
}

export class Brain {
  private readonly character: Character;
  private readonly llm: LLMRouter;
  private readonly memory: ShortTermMemory;
  private readonly longTermMemory: MemoryStore;
  private readonly extractor: MemoryExtractor;
  private readonly personaModel: string;

  constructor(options: BrainOptions) {
    this.character = options.character;
    this.llm = options.llm;
    this.memory = options.memory;
    this.longTermMemory = options.longTermMemory;
    this.extractor = options.extractor;
    this.personaModel = options.personaModel;
  }

  async handle(message: IncomingMessage): Promise<CharacterResponse> {
    const key = `${message.surface}:${message.conversationId}:${message.mode}`;

    const history = this.memory.history(key).map((turn) => ({
      role: turn.role,
      content:
        turn.role === 'assistant'
          ? JSON.stringify({ thought: null, speech: turn.text, emotion: 'neutral', intensity: 0.5 })
          : `${turn.authorName}: ${turn.text}`,
    }));

    const recentContext = this.memory
      .history(key)
      .slice(-4)
      .map((turn) => turn.text)
      .join('\n');

    const searchQuery = recentContext ? `${recentContext}\n${message.text}` : message.text;

    const visibleIn: Mode[] =
      message.mode === 'personal' ? ['personal', 'live', 'public'] : message.mode === 'live' ? ['live', 'public'] : ['public'];

    const memories = await this.longTermMemory.search(searchQuery, {
      limit: 5,
      visibleIn,
      // ? e5 similarity lives in a high, narrow band; 0.85 separates relevant from noise here
      minSimilarity: 0.85,
    });

    for (const match of memories) {
      logger.debug(`Memory recalled (similarity ${match.similarity.toFixed(3)}, score ${match.score.toFixed(3)}): ${match.memory.text}`, {
        tag: 'memory',
      });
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

    const systemPrompt = [
      this.character.soul,
      '',
      `Your primary language is ${this.character.language}. Speak it by default.`,
      'Switch languages only when the person is clearly speaking another language to you, or explicitly asks you to.',
      'Quoted text, code, names and technical terms do not count as a language switch.',
      'When asked to translate, translate only the requested content and keep the rest of your reply in the conversation language.',
      '',
      'You have a long-term memory. Important things from your conversations are kept automatically and come back to you when relevant. You do not need a tool or permission to remember, and you should never claim you cannot keep something.',
      ...memoryBlock,
      '',
      'Respond with JSON only, no markdown, in this shape:',
      '{"thought": string|null, "speech": string|null, "emotion": string, "intensity": number}',
      'thought is your private inner monologue. speech is what you say out loud.',
      'emotion must be one of: neutral, happy, excited, sad, angry, surprised, sleepy, teasing, soft.',
      'intensity is between 0 and 1.',
    ].join('\n');

    try {
      const result = await this.llm.complete(
        [
          {
            role: 'system',
            content: systemPrompt,
          },
          ...history,
          {
            role: 'user',
            content: message.text,
          },
        ],
        { model: this.personaModel, temperature: 0.8 },
      );

      const start = result.text.indexOf('{');
      const end = result.text.lastIndexOf('}');
      const raw = start >= 0 && end > start ? result.text.slice(start, end + 1) : result.text;

      const parsed = responseSchema.parse(JSON.parse(raw));

      this.memory.remember(key, {
        role: 'user',
        authorName: message.author.displayName,
        text: message.text,
        at: message.receivedAt,
      });

      if (parsed.speech) {
        this.memory.remember(key, {
          role: 'assistant',
          authorName: null,
          text: parsed.speech,
          at: new Date(),
        });

        if (message.author.isOwner) {
          void this.extractor.extract({ message, speech: parsed.speech });
        }
      }

      return parsed;
    } catch (error) {
      // ! silent fallback, she goes quiet instead of crashing the surface
      logger.error('Brain failed to produce a response', { tag: 'brain', data: error });

      return {
        thought: null,
        speech: null,
        emotion: 'neutral',
        intensity: 0.5,
      };
    }
  }
}
