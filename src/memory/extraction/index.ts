import { z } from 'zod';

import { logger } from '@/core/logger';

import type { Mode } from '@/core/types';
import type { ExtractionInput, MemoryExtractorOptions } from '@/memory/extraction/types';
import type { MemoryStore } from '@/memory/types';
import type { LLMRouter } from '@/providers/llm';

const operationSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('add'),
    text: z.string().min(1),
    kind: z.enum(['fact', 'episode', 'preference']),
    importance: z.number().min(0).max(1),
    confidence: z.number().min(0).max(1),
  }),
  z.object({
    action: z.literal('update'),
    id: z.string().min(1),
    text: z.string().min(1),
    kind: z.enum(['fact', 'episode', 'preference']),
    importance: z.number().min(0).max(1),
    confidence: z.number().min(0).max(1),
  }),
  z.object({
    action: z.literal('remove'),
    id: z.string().min(1),
  }),
]);

const extractionSchema = z.object({
  operations: z.array(operationSchema).max(3),
});

export class MemoryExtractor {
  private readonly llm: LLMRouter;
  private readonly store: MemoryStore;
  private readonly model: string;
  private readonly characterName: string;

  constructor(options: MemoryExtractorOptions) {
    this.llm = options.llm;
    this.store = options.store;
    this.model = options.model;
    this.characterName = options.characterName;
  }

  async extract(input: ExtractionInput): Promise<void> {
    const { message, speech } = input;

    try {
      const visibleIn = this.visibleIn(message.mode);

      const existing = await this.store.search(message.text, { limit: 8, visibleIn, registerAccess: false });

      const existingIds = new Set(existing.map((match) => match.memory.id));

      const systemPrompt = [
        `You maintain the long-term memory of ${this.characterName}, an AI character.`,
        'Read the latest exchange and decide what, if anything, is worth remembering long term.',
        '',
        'Rules:',
        '- Remember durable facts, preferences and meaningful episodes about the person. Skip small talk, greetings, jokes with no lasting content, and anything already covered by an existing memory.',
        '- Write each memory as one short standalone sentence, using the name the person uses in the conversation.',
        '- If a fact changed, update the existing memory instead of adding a second one.',
        '- Remove a memory only when the person explicitly asks to forget it or clearly corrects it as wrong.',
        '- importance: how much this should shape future conversations, 0 to 1. confidence: how sure you are it is true, 0 to 1. Lower confidence for guesses and implications.',
        '- Most exchanges produce zero operations. Empty is a good answer.',
        '',
        'Existing memories that may be related:',
        ...(existing.length ? existing.map((match) => `- id=${match.memory.id} [${match.memory.kind}] ${match.memory.text}`) : ['- none']),
        '',
        'Respond with JSON only, no markdown, in this shape:',
        '{"operations":[{"action":"add","text":string,"kind":"fact"|"episode"|"preference","importance":number,"confidence":number}]}',
        'For update, include the existing memory id. For remove, only action and id.',
      ].join('\n');

      const result = await this.llm.complete(
        [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: `${message.author.displayName}: ${message.text}\n${this.characterName}: ${speech}`,
          },
        ],
        { model: this.model, temperature: 0.2 },
      );

      const start = result.text.indexOf('{');
      const end = result.text.lastIndexOf('}');
      const raw = start >= 0 && end > start ? result.text.slice(start, end + 1) : result.text;

      const parsed = extractionSchema.parse(JSON.parse(raw));

      for (const operation of parsed.operations) {
        if (operation.action === 'add') {
          await this.store.add({
            text: operation.text,
            kind: operation.kind,
            visibility: message.mode,
            authorId: message.author.id,
            importance: operation.importance,
            confidence: operation.confidence,
          });
        }

        if (operation.action === 'update' && existingIds.has(operation.id)) {
          await this.store.update(operation.id, {
            text: operation.text,
            kind: operation.kind,
            importance: operation.importance,
            confidence: operation.confidence,
          });
        }

        if (operation.action === 'remove' && existingIds.has(operation.id)) {
          await this.store.remove(operation.id);
        }
      }

      if (parsed.operations.length > 0) {
        logger.debug(`Memory extraction applied ${parsed.operations.length} operation(s)`, { tag: 'memory' });
      }
    } catch (error) {
      // ! extraction never breaks the conversation, she just does not learn this time
      logger.warn('Memory extraction failed', { tag: 'memory', data: error });
    }
  }

  private visibleIn(mode: Mode): Mode[] {
    if (mode === 'personal') return ['personal', 'live', 'public'];
    if (mode === 'live') return ['live', 'public'];

    return ['public'];
  }
}
