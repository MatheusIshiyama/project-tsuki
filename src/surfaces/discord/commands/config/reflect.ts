import { MessageFlags, SlashCommandSubcommandBuilder } from 'discord.js';

import { REFLECTION_MIN_EVIDENCE } from '@/memory/reflection/config';

import type { ReflectionBucketReport } from '@/memory/reflection/types';
import type { DiscordSubcommand } from '@/surfaces/discord/types';

function bucketLine(bucket: ReflectionBucketReport): string {
  const counts = `${bucket.evidenceCount} evidence, ${bucket.factCount} facts, ${bucket.existingReflectionCount} existing reflections`;

  if (bucket.error) return `${bucket.visibility}: failed (${bucket.error}) (${counts})`;

  if (bucket.skippedReason === 'below-threshold') return `${bucket.visibility}: skipped, below the automatic trigger (${counts})`;

  if (bucket.skippedReason === 'insufficient-evidence') {
    return `${bucket.visibility}: skipped, needs at least ${REFLECTION_MIN_EVIDENCE} preference/episode memories (${counts})`;
  }

  const rejected = bucket.rejected > 0 ? `, ${bucket.rejected} rejected` : '';

  return `${bucket.visibility}: ${bucket.created} created, ${bucket.updated} updated${rejected} (${counts})`;
}

export const configReflectSubcommand: DiscordSubcommand = {
  data: new SlashCommandSubcommandBuilder().setName('reflect').setDescription('Run a memory reflection pass now'),

  async execute(context, interaction) {
    // ? A reflection pass calls the model per bucket, so it outlives the
    // ? first reply window. Defer first, answer when it is done.
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const report = await context.onReflectRequest();

      const lines = [
        report.ran
          ? `Reflection done: ${report.created} created, ${report.updated} updated.`
          : 'Reflection did not run: no visibility bucket has enough evidence yet.',
        ...report.buckets.map(bucketLine),
      ];

      await interaction.editReply({ content: lines.join('\n'), allowedMentions: { parse: [] } });
    } catch (error) {
      await interaction.editReply({
        content: `Reflection failed: ${error instanceof Error ? error.message : 'unknown error'}`,
        allowedMentions: { parse: [] },
      });
    }
  },
};
