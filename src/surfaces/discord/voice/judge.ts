import { z } from 'zod';

import type { EndpointJudge, EndpointJudgeOptions } from '@/surfaces/discord/voice/types';

const JUDGE_TIMEOUT_MS = 2_500;

const decisionSchema = z.object({
  complete: z.boolean(),
});

// ? The endpoint judge: one cheap LLM call that decides whether the
// ? speaker finished their thought or is likely to continue. A closed
// ? question or command is complete. A trailing conjunction, an open
// ? list, or a clause that clearly needs its second half is not. The
// ? prompt is generic and language aware; no character or owner names,
// ? so the sample character gets the same behavior. Any failure
// ? throws, and the aggregator falls back to flushing on the timer.
export function createEndpointJudge(options: EndpointJudgeOptions): EndpointJudge {
  const llm = options.llm;

  return async (text: string): Promise<boolean> => {
    const completion = llm.complete(
      [
        {
          role: 'system',
          content: [
            'You judge whether a speaker has finished their thought in a voice conversation.',
            `The speech is in ${options.language}.`,
            'Complete: a closed question, a command, or a statement that stands on its own.',
            'Incomplete: a trailing conjunction or preposition, an open list, a clause missing its second half, or wording that clearly announces more detail coming.',
            'When unsure, answer complete: a slightly early answer beats a long silence.',
            'Reply with only a JSON object: {"complete": true} or {"complete": false}.',
          ].join('\n'),
        },
        {
          role: 'user',
          content: text,
        },
      ],
      { model: options.model, temperature: 0, maxTokens: 300, reasoningEffort: 'none' },
    );

    const timeout = new Promise<never>((_resolve, reject) => {
      setTimeout(() => reject(new Error(`Endpoint judge timed out after ${JUDGE_TIMEOUT_MS}ms`)), JUDGE_TIMEOUT_MS);
    });

    const result = await Promise.race([completion, timeout]);

    const start = result.text.indexOf('{');
    const end = result.text.lastIndexOf('}');

    if (start === -1 || end <= start) {
      // ! Thinking models can spend the budget reasoning and answer in
      // ! prose. A plain true/false still counts as a decision.
      const plain = result.text.match(/\b(true|false)\b/i);

      if (plain?.[1]) return plain[1].toLowerCase() === 'true';

      throw new Error(`Endpoint judge returned no decision: ${result.text.slice(0, 120)}`);
    }

    const decision = decisionSchema.parse(JSON.parse(result.text.slice(start, end + 1)));

    return decision.complete;
  };
}
