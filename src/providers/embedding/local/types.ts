export interface LocalEmbeddingOptions {
  cachePath: string;

  // ? Overriding the model means overriding its vector size too. The two
  // ? travel together, otherwise the store guard compares against a lie.
  model?: string;
  dimensions?: number;
}
