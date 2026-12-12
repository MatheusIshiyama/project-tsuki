import { env, pipeline, type FeatureExtractionPipeline } from '@huggingface/transformers';

import { logger } from '@/core/logger';

import type { LocalEmbeddingOptions } from '@/providers/embedding/local/types';
import type { EmbeddingProvider, EmbeddingResult } from '@/providers/embedding/types';

const DEFAULT_MODEL = 'Xenova/multilingual-e5-small';

export class LocalEmbeddingProvider implements EmbeddingProvider {
  name = 'local';
  dimensions = 384;

  private cachePath: string;
  private model: string;
  private extractor: FeatureExtractionPipeline | null = null;

  constructor(options: LocalEmbeddingOptions) {
    this.cachePath = options.cachePath;
    this.model = options.model ?? DEFAULT_MODEL;
  }

  async embedPassage(text: string): Promise<EmbeddingResult> {
    return this.embed(`passage: ${text}`);
  }

  async embedQuery(text: string): Promise<EmbeddingResult> {
    return this.embed(`query: ${text}`);
  }

  private async embed(text: string): Promise<EmbeddingResult> {
    const startedAt = Date.now();

    const extractor = await this.load();

    const output = await extractor(text, { pooling: 'mean', normalize: true });

    if (!(output.data instanceof Float32Array)) {
      throw new Error(`Unexpected embedding output type: ${output.type}`);
    }

    return {
      vector: Array.from(output.data),
      latencyMs: Date.now() - startedAt,
    };
  }

  private async load(): Promise<FeatureExtractionPipeline> {
    if (this.extractor) return this.extractor;

    env.cacheDir = this.cachePath;

    logger.info(`Loading embedding model ${this.model}`, { tag: 'embedding' });

    this.extractor = await pipeline('feature-extraction', this.model);

    logger.success('Embedding model ready', { tag: 'embedding' });

    return this.extractor;
  }
}
