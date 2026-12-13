import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { z } from 'zod';

import { logger } from '@/core/logger';
import {
  REFLECTION_MAX_EVIDENCE,
  REFLECTION_MAX_EXISTING_REFLECTIONS,
  REFLECTION_MAX_FACTS,
  REFLECTION_MAX_OPERATIONS,
  REFLECTION_MIN_EVIDENCE,
  REFLECTION_TRIGGER_THRESHOLD,
} from '@/memory/reflection/config';

import type { Mode } from '@/core/types';
import type {
  MemoryReflectorOptions,
  ReflectionBucket,
  ReflectionBucketReport,
  ReflectionReport,
  ReflectionState,
} from '@/memory/reflection/types';
import type { LongTermMemory, MemoryStore } from '@/memory/types';
import type { LLMRouter } from '@/providers/llm';

const operationSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('add'),
    text: z.string().min(1).max(600),
    evidenceIds: z.array(z.string().min(1)).min(1),
    importance: z.number().min(0).max(1),
    confidence: z.number().min(0).max(1),
  }),
  z.object({
    action: z.literal('update'),
    id: z.string().min(1),
    text: z.string().min(1).max(600),
    evidenceIds: z.array(z.string().min(1)).min(1),
    importance: z.number().min(0).max(1),
    confidence: z.number().min(0).max(1),
  }),
]);

const reflectionSchema = z.object({
  operations: z.array(operationSchema).max(REFLECTION_MAX_OPERATIONS),
});

const stateSchema = z.object({
  lastReflectionAt: z.string().nullable(),
});

const VISIBILITIES: Mode[] = ['personal', 'live', 'public'];

export class MemoryReflector {
  private readonly llm: LLMRouter;
  private readonly store: MemoryStore;
  private readonly model: string;
  private readonly characterName: string;
  private readonly stateFilePath: string;

  private running: Promise<ReflectionReport> | null = null;

  constructor(options: MemoryReflectorOptions) {
    this.llm = options.llm;
    this.store = options.store;
    this.model = options.model;
    this.characterName = options.characterName;
    this.stateFilePath = options.stateFilePath;
  }

  // ? Forced pass, for the owner command. Bucket failures come back in the
  // ? report; only store or state failures throw.
  async reflectNow(): Promise<ReflectionReport> {
    return this.start(true);
  }

  // ? Automatic pass after extraction. Never breaks the conversation: a
  // ? failure just means she does not reflect this time.
  async maybeReflect(): Promise<ReflectionReport | null> {
    try {
      return await this.start(false);
    } catch (error) {
      logger.warn('Memory reflection failed', { tag: 'memory', data: error });

      return null;
    }
  }

  private async start(forced: boolean): Promise<ReflectionReport> {
    if (this.running) return this.running;

    this.running = this.run(forced);

    try {
      return await this.running;
    } finally {
      this.running = null;
    }
  }

  private async run(forced: boolean): Promise<ReflectionReport> {
    const startedAt = new Date();
    const memories = await this.store.list();
    const state = await this.loadState();

    const lastReflectionAt = state.lastReflectionAt ? new Date(state.lastReflectionAt) : null;

    // ? Reflections never count toward their own trigger, or a pass that
    // ? creates memories would help schedule the next one.
    const pendingCount = memories.filter(
      (memory) => memory.kind !== 'reflection' && (lastReflectionAt === null || memory.createdAt > lastReflectionAt),
    ).length;

    const buckets = VISIBILITIES.map((visibility) => this.bucket(memories, visibility));
    const reports: ReflectionBucketReport[] = [];

    if (!forced && pendingCount < REFLECTION_TRIGGER_THRESHOLD) {
      for (const bucket of buckets) reports.push(this.report(bucket, 'below-threshold'));

      return { ran: false, forced, pendingCount, created: 0, updated: 0, buckets: reports };
    }

    let ranBuckets = 0;

    for (const bucket of buckets) {
      if (bucket.evidence.length < REFLECTION_MIN_EVIDENCE) {
        reports.push(this.report(bucket, 'insufficient-evidence'));

        continue;
      }

      ranBuckets += 1;

      try {
        reports.push(await this.reflectBucket(bucket));
      } catch (error) {
        // ? One bucket failing must not block the others, and the state
        // ? still advances below: evidence stays in the pool for the next
        // ? pass, while retrying on every message would burn model quota.
        logger.warn(`Memory reflection failed for ${bucket.visibility} bucket`, { tag: 'memory', data: error });

        const failed = this.report(bucket, null);

        failed.error = error instanceof Error ? error.message : 'unknown error';
        reports.push(failed);
      }
    }

    // ? The clock only advances when a bucket actually reflected. A forced
    // ? run with too little evidence must not delay the first real pass.
    // ? startedAt, not now: memories created during the pass stay pending.
    if (ranBuckets > 0) await this.saveState({ lastReflectionAt: startedAt.toISOString() });

    const created = reports.reduce((total, report) => total + report.created, 0);
    const updated = reports.reduce((total, report) => total + report.updated, 0);

    if (ranBuckets > 0) {
      logger.info(`Memory reflection finished: ${created} created, ${updated} updated`, { tag: 'memory' });
    }

    return { ran: ranBuckets > 0, forced, pendingCount, created, updated, buckets: reports };
  }

  private bucket(memories: LongTermMemory[], visibility: Mode): ReflectionBucket {
    const inBucket = memories
      .filter((memory) => memory.visibility === visibility)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    // ? The bucket keeps everything so report counts are honest totals.
    // ? Caps apply only to what one pass sends to the model.
    return {
      visibility,
      evidence: inBucket.filter((memory) => memory.kind === 'preference' || memory.kind === 'episode'),
      facts: inBucket.filter((memory) => memory.kind === 'fact'),
      existing: inBucket.filter((memory) => memory.kind === 'reflection'),
    };
  }

  private report(bucket: ReflectionBucket, skippedReason: ReflectionBucketReport['skippedReason']): ReflectionBucketReport {
    return {
      visibility: bucket.visibility,
      evidenceCount: bucket.evidence.length,
      factCount: bucket.facts.length,
      existingReflectionCount: bucket.existing.length,
      created: 0,
      updated: 0,
      rejected: 0,
      skippedReason,
      error: null,
    };
  }

  private async reflectBucket(bucket: ReflectionBucket): Promise<ReflectionBucketReport> {
    const report = this.report(bucket, null);

    const evidence = bucket.evidence.slice(0, REFLECTION_MAX_EVIDENCE);
    const facts = bucket.facts.slice(0, REFLECTION_MAX_FACTS);
    const existing = bucket.existing.slice(0, REFLECTION_MAX_EXISTING_REFLECTIONS);

    // ? Instructions in system, material in user. A system-only request made
    // ? the model continue the prompt instead of answering it, which showed
    // ? up as empty or fragment responses that never parsed as JSON.
    const systemPrompt = [
      `You are the reflective memory of ${this.characterName}, an AI character.`,
      'Read the evidence memories in the user message and look for a pattern that spans several of them: a recurring preference, habit, tension or way of deciding. A reflection is an interpretation, not a summary of one memory.',
      '',
      'Rules:',
      `- Cite at least ${REFLECTION_MIN_EVIDENCE} evidence ids for every reflection, and only cite ids from the evidence list. Facts are context to read, never evidence.`,
      '- Do not invent anything the evidence does not support. If no pattern honestly spans the evidence, return zero operations. Empty is a good answer.',
      '- Write each reflection as one or two short standalone sentences, in the language most of the evidence uses, with tentative wording. It is a guess about a pattern, not a fact.',
      '- If an existing reflection already covers the pattern, update it instead of adding a second one. Raise importance and confidence when new evidence strengthens it.',
      '- If the evidence now contradicts an existing reflection, update it with lower importance and confidence and wording that reflects the doubt. Never delete.',
      '- importance: how much this pattern should shape future conversations, 0 to 1. confidence: how sure you are the pattern is real, 0 to 1.',
      '',
      'Respond with JSON only, no markdown, in this shape:',
      '{"operations":[{"action":"add","text":string,"evidenceIds":[string],"importance":number,"confidence":number}]}',
      'For update, also include the existing reflection id.',
    ].join('\n');

    const userPrompt = [
      `Evidence memories (${bucket.visibility} visibility):`,
      ...evidence.map((memory) => `- id=${memory.id} [${memory.kind}, ${memory.createdAt.toISOString().slice(0, 10)}] ${memory.text}`),
      '',
      'Facts, context only, do not cite:',
      ...(facts.length ? facts.map((memory) => `- [fact] ${memory.text}`) : ['- none']),
      '',
      'Existing reflections:',
      ...(existing.length
        ? existing.map(
            (memory) =>
              `- id=${memory.id} [importance ${memory.importance.toFixed(2)}, confidence ${memory.confidence.toFixed(2)}] ${memory.text}`,
          )
        : ['- none']),
    ].join('\n');

    const parsed = await this.requestOperations(systemPrompt, userPrompt);

    const evidenceIds = new Set(evidence.map((memory) => memory.id));
    const existingIds = new Set(existing.map((memory) => memory.id));
    const knownTexts = new Set(bucket.existing.map((memory) => this.normalize(memory.text)));

    for (const operation of parsed.operations) {
      const cited = [...new Set(operation.evidenceIds)];

      // ? The model proposes, the code decides. An operation that cites too
      // ? little evidence, a fact, or a memory from another visibility
      // ? bucket is rejected whole, never partially applied.
      if (cited.length < REFLECTION_MIN_EVIDENCE || cited.some((id) => !evidenceIds.has(id))) {
        report.rejected += 1;

        continue;
      }

      if (operation.action === 'update' && !existingIds.has(operation.id)) {
        report.rejected += 1;

        continue;
      }

      if (operation.action === 'add' && knownTexts.has(this.normalize(operation.text))) {
        report.rejected += 1;

        continue;
      }

      if (operation.action === 'add') {
        await this.store.add({
          text: operation.text,
          kind: 'reflection',
          visibility: bucket.visibility,
          authorId: null,
          importance: operation.importance,
          confidence: operation.confidence,
        });

        knownTexts.add(this.normalize(operation.text));
        report.created += 1;
      } else {
        await this.store.update(operation.id, {
          text: operation.text,
          kind: 'reflection',
          importance: operation.importance,
          confidence: operation.confidence,
        });

        report.updated += 1;
      }
    }

    logger.debug(
      `Reflection bucket ${bucket.visibility}: ${report.created} created, ${report.updated} updated, ${report.rejected} rejected`,
      { tag: 'memory' },
    );

    return report;
  }

  // ? One retry on an empty or unparseable answer. The raw snippet is logged
  // ? so a model that keeps breaking the JSON contract is visible in the log
  // ? instead of hiding behind a parse error.
  private async requestOperations(systemPrompt: string, userPrompt: string): Promise<z.infer<typeof reflectionSchema>> {
    let lastError: unknown = null;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const result = await this.llm.complete(
        [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        { model: this.model, temperature: 0.3 },
      );

      const start = result.text.indexOf('{');
      const end = result.text.lastIndexOf('}');
      const raw = start >= 0 && end > start ? result.text.slice(start, end + 1) : result.text;

      try {
        return reflectionSchema.parse(JSON.parse(raw));
      } catch (error) {
        lastError = error;

        logger.warn(`Reflection answer did not parse (attempt ${attempt + 1}): ${result.text.slice(0, 200) || '(empty)'}`, {
          tag: 'memory',
        });
      }
    }

    throw lastError;
  }

  private normalize(text: string): string {
    return text.trim().toLowerCase().replace(/\s+/g, ' ');
  }

  private async loadState(): Promise<ReflectionState> {
    try {
      const raw = await readFile(this.stateFilePath, 'utf-8');

      return stateSchema.parse(JSON.parse(raw));
    } catch (error) {
      const code = error instanceof Error && 'code' in error ? error.code : null;

      if (code !== 'ENOENT') {
        logger.warn('Could not load reflection state, treating every memory as new', {
          tag: 'memory',
          data: error,
        });
      }

      return { lastReflectionAt: null };
    }
  }

  private async saveState(state: ReflectionState): Promise<void> {
    await mkdir(dirname(this.stateFilePath), { recursive: true });

    const temporaryPath = `${this.stateFilePath}.tmp`;

    await writeFile(temporaryPath, JSON.stringify(state, null, 2), 'utf-8');
    await rename(temporaryPath, this.stateFilePath);
  }
}
