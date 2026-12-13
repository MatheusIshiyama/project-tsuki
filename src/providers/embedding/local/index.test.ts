import { describe, expect, it } from 'vitest';

import { LocalEmbeddingProvider } from '@/providers/embedding/local';

describe('LocalEmbeddingProvider', () => {
  it('defaults to the 768 dimensions of multilingual-e5-base', () => {
    const provider = new LocalEmbeddingProvider({ cachePath: 'runtime/models' });

    expect(provider.dimensions).toBe(768);
  });

  it('lets a model override carry its own dimensions', () => {
    const provider = new LocalEmbeddingProvider({ cachePath: 'runtime/models', model: 'example/model', dimensions: 384 });

    expect(provider.dimensions).toBe(384);
  });
});
