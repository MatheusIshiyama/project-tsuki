import { join } from 'node:path';

import { reembedMemories } from '@/memory/long-term/reembed';
import { LocalEmbeddingProvider } from '@/providers/embedding/local';

// ? One-shot migration for an embedding model change. Reads RUNTIME_PATH
// ? directly instead of the full env schema, so it runs without Discord or
// ? LLM secrets. Stop the bot first, and copy the long-term memory folder
// ? somewhere safe before running it.
async function main(): Promise<void> {
  const runtimePath = process.env.RUNTIME_PATH ?? 'runtime';

  const embedding = new LocalEmbeddingProvider({ cachePath: join(runtimePath, 'models') });

  const report = await reembedMemories({
    directoryPath: join(runtimePath, 'memory', 'long-term'),
    embedding,
    force: process.argv.includes('--force'),
  });

  console.log(JSON.stringify(report, null, 2));

  if (report.status === 'migrated' || report.status === 'recovered-swap') {
    console.log(
      `Old vectors are preserved in the ${report.backupTable} table. ` +
        'Keep it until recall looks right, then delete that table folder on purpose.',
    );
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);

  process.exit(1);
});
