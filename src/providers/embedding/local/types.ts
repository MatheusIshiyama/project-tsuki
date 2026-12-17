export interface LocalEmbeddingOptions {
  cachePath: string;

  // ? A model override must bring its dimensions, or the guard checks a lie.
  model?: string;
  dimensions?: number;
}
