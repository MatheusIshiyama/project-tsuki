import { AutoModelForSequenceClassification, AutoTokenizer, env } from '@huggingface/transformers';
import { z } from 'zod';

import { logger } from '@/core/logger';

import type { LocalRerankerOptions } from '@/providers/reranker/local/types';
import type { RerankerProvider, RerankerResult } from '@/providers/reranker/types';
import type { PreTrainedModel, PreTrainedTokenizer } from '@huggingface/transformers';

const DEFAULT_MODEL = 'Horizon-Labs/multilingual-reranker-small';

const outputSchema = z.object({
  logits: z.object({
    data: z.instanceof(Float32Array),
  }),
});

export class LocalRerankerProvider implements RerankerProvider {
  name = 'local';

  private cachePath: string;
  private modelName: string;
  private tokenizer: PreTrainedTokenizer | null = null;
  private model: PreTrainedModel | null = null;

  constructor(options: LocalRerankerOptions) {
    this.cachePath = options.cachePath;
    this.modelName = options.model ?? DEFAULT_MODEL;
  }

  async score(query: string, passages: string[]): Promise<RerankerResult> {
    if (!passages.length) return { scores: [], latencyMs: 0 };

    const startedAt = Date.now();

    const { tokenizer, model } = await this.load();

    const inputs = tokenizer(new Array(passages.length).fill(query), {
      text_pair: passages,
      padding: true,
      truncation: true,
    });

    const output = outputSchema.parse(await model(inputs));

    const scores = Array.from(output.logits.data).map((logit) => 1 / (1 + Math.exp(-logit)));

    if (scores.length !== passages.length) {
      throw new Error(`Reranker returned ${scores.length} scores for ${passages.length} passages`);
    }

    return {
      scores,
      latencyMs: Date.now() - startedAt,
    };
  }

  private async load(): Promise<{ tokenizer: PreTrainedTokenizer; model: PreTrainedModel }> {
    if (this.tokenizer && this.model) return { tokenizer: this.tokenizer, model: this.model };

    env.cacheDir = this.cachePath;

    logger.info(`Loading reranker model ${this.modelName}`, { tag: 'reranker' });

    this.tokenizer = await AutoTokenizer.from_pretrained(this.modelName);

    this.model = await AutoModelForSequenceClassification.from_pretrained(this.modelName, { dtype: 'q8' });

    logger.success('Reranker model ready', { tag: 'reranker' });

    return { tokenizer: this.tokenizer, model: this.model };
  }
}
