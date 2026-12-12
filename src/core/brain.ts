import { z } from 'zod';

import { logger } from '@/core/logger';

import type { Character, CharacterResponse, IncomingMessage } from '@/core/types';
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
  personaModel: string;
}

export class Brain {
  private readonly character: Character;
  private readonly llm: LLMRouter;
  private readonly personaModel: string;

  constructor(options: BrainOptions) {
    this.character = options.character;
    this.llm = options.llm;
    this.personaModel = options.personaModel;
  }

  // TODO: conversation memory, she answers each message without context for now
  async handle(message: IncomingMessage): Promise<CharacterResponse> {
    const systemPrompt = [
      this.character.soul,
      '',
      `Your primary language is ${this.character.language}. Speak it by default.`,
      'Switch languages only when the person is clearly speaking another language to you, or explicitly asks you to.',
      'Quoted text, code, names and technical terms do not count as a language switch.',
      'When asked to translate, translate only the requested content and keep the rest of your reply in the conversation language.',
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
          { role: 'system', content: systemPrompt },
          { role: 'user', content: message.text },
        ],
        { model: this.personaModel, temperature: 0.8 },
      );

      const parsed = responseSchema.parse(JSON.parse(result.text));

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
