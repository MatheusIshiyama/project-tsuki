import { z } from 'zod';

import { logger } from '@/core/logger';

import type { Character, CharacterResponse, IncomingMessage, Mode } from '@/core/types';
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
  personaModel: string;
}
export class Brain {
  private readonly character: Character;
  private readonly llm: LLMRouter;
  private readonly memory: ShortTermMemory;
  private readonly longTermMemory: MemoryStore;
  private readonly personaModel: string;

  constructor(options: BrainOptions) {
    this.character = options.character;
    this.llm = options.llm;
    this.memory = options.memory;
    this.longTermMemory = options.longTermMemory;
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

    const visibleIn: Mode[] =
      message.mode === 'personal' ? ['personal', 'live', 'public'] : message.mode === 'live' ? ['live', 'public'] : ['public'];
    const memories = await this.longTermMemory.search(message.text, {
      limit: 5,
      visibleIn,
    });

    const systemPrompt = [
      this.character.soul,
      '',
      `Your primary language is ${this.character.language}. Speak it by default.`,
      'Switch languages only when the person is clearly speaking another language to you, or explicitly asks you to.',
      'Quoted text, code, names and technical terms do not count as a language switch.',
      'When asked to translate, translate only the requested content and keep the rest of your reply in the conversation language.',
      '',
      ...(memories.length ? ['Things you remember that may be relevant:', ...memories.map((match) => `- ${match.memory.text}`)] : []),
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
