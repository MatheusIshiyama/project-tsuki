# Roadmap

Tsuki is built in small steps, each one committed and working before the next starts. Dependencies, environment variables and types enter only with the feature that uses them.

## Done

1. Initial commit: README, license, gitignore.
2. TypeScript and ESLint setup, pnpm, esbuild.
3. Core types and the sample character.
4. Discord text surface with owner allowlist.
5. LLM provider, router and brain with structured, validated replies.
6. Character format and per-character language.
7. Short-term memory with persistence across restarts.
8. Long-term memory store and search, with local embeddings and visibility filtering by mode.

## Next

9. **Memory extraction.** She decides what from a conversation becomes a long-term memory, with deduplication, updates when facts change, and a relevance threshold so weak matches never reach the prompt.
10. **Reflection.** She consolidates patterns from memory into tastes and traits with weight. The soul stays the identity anchor, everything learned can evolve.
11. **Voice loop.** Speech-to-text and text-to-speech on Discord, with barge-in and a kill switch. This unlocks the first test stream and the public announcement.
12. **New surfaces.** Twitch as the main stage, Telegram for personal mode, and a public presence between streams with human approval.
13. **Tools, MCP and orchestration.** An MCP client so configured servers become her tools, sub-agent delegation for real work in personal mode, and the permission model reviewed before anything that writes or spends is switched on.
14. **Proactivity and continuity.** Scheduled and event-driven wake-ups so she can speak first, an always-on daemon with auto-restart, backups, and a move from a personal machine to a host when it makes sense.

## Deliberately deferred

- Docker Compose from a clean clone, once the voice loop works.
- Avatar expressions through VTube Studio, after the first test stream.
- Hosted or paid anything. The critical path runs at zero cost: free or local providers, your own machine, no card required.
