import { env, pipeline, type FeatureExtractionPipeline } from '@huggingface/transformers';

import { logger } from '@/core/logger';

import type { LocalEmbeddingOptions } from '@/providers/embedding/local/types';
import type { EmbeddingProvider, EmbeddingResult } from '@/providers/embedding/types';

// ? e5-base over e5-small: same query:/passage: prefixes and 512 token
// ? limit, wider 768 dimension vectors and better multilingual retrieval.
// ? Vectors are model specific, so existing memories must be re-embedded
// ? from their text (pnpm memory:reembed) before this model serves recall.
const DEFAULT_MODEL = 'Xenova/multilingual-e5-base';
const DEFAULT_DIMENSIONS = 768;

export class LocalEmbeddingProvider implements EmbeddingProvider {
  name = 'local';
  dimensions = DEFAULT_DIMENSIONS;

  private cachePath: string;
  private model: string;
  private extractor: FeatureExtractionPipeline | null = null;

  constructor(options: LocalEmbeddingOptions) {
    this.cachePath = options.cachePath;
    this.model = options.model ?? DEFAULT_MODEL;
    this.dimensions = options.dimensions ?? DEFAULT_DIMENSIONS;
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

    // ! A wrong sized vector must fail here, loudly. LanceDB truncates an
    // ! oversized vector on add instead of erroring, which would store a
    // ! silently corrupted memory.
    if (output.data.length !== this.dimensions) {
      throw new Error(
        `Embedding model ${this.model} returned ${output.data.length} dimensions, expected ${this.dimensions}. ` +
          'If the model was overridden, pass its dimensions too.',
      );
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

    // ? q8 quantized weights: about 266 MB on disk instead of 1.1 GB fp32,
    // ? with calibration similarities unchanged within 0.01. Changing the
    // ? dtype later changes the vectors without changing their size, so it
    // ? needs pnpm memory:reembed -- --force, the dimension guard cannot
    // ? see it.
    this.extractor = await pipeline('feature-extraction', this.model, { dtype: 'q8' });

    logger.success('Embedding model ready', { tag: 'embedding' });

    return this.extractor;
  }
}
