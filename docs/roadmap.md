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
9. Memory extraction: she decides what from a conversation becomes a long-term memory, with deduplication, updates when facts change, and removal on request.
10. Reflection: patterns consolidate into weighted tastes and traits, with evidence validated per visibility bucket. Steps 9 and 10 close the complete-memory milestone, version 0.2.0.

Landed between steps, because the boundaries needed them:

- A local reranker between vector search and the prompt, so weak matches never reach her.
- SQLite with Drizzle for structured state, and mode per Discord channel through owner-only `/config` commands. This is the prerequisite for letting anyone else talk to her.
- Vitest tests on the security boundaries: who may speak in each mode, addressing, cooldown, memory clearing and the database constraints.
- Workspace pointers in SQLite: main, topics and audit registered for the private workspace, separate from channel modes.

11. **Voice loop.** She listens and she speaks on Discord: streaming transcription, utterance aggregation with an endpoint judge, and voice replies through a local Qwen3-TTS service configured from the character folder, with a preset voice when no reference files exist. Step 11 closes the voice milestone, version 0.3.0.

Landed between steps, because the boundaries needed them:

- Multilingual e5-base embeddings with a re-embedding migration, before more memory volume arrived.

## Next

- **Latency and conversation polish.** Instrument the whole voice turn, then cut the fixed waits and serial calls the numbers point at. Barge-in belongs here too.
- **Closed beta.** A few acquaintances talk to her in a public-mode channel. Extraction stays owner-only, and the volume calibrates reflection quality.

12. **New surfaces.** Twitch as the main stage, Telegram for personal mode, and a public presence between streams with human approval.
13. **Tools, MCP and orchestration.** An MCP client so configured servers become her tools, sub-agent delegation for real work in personal mode, and the permission model reviewed before anything that writes or spends is switched on.
14. **Proactivity and continuity.** Scheduled and event-driven wake-ups so she can speak first, an always-on daemon with auto-restart, backups, and a move from a personal machine to a host when it makes sense.

## Deliberately deferred

- Core memory blocks and hybrid search, until the memory bank has the volume to need them.
- Autonomous channel creation, until tools and per-mode permissions exist.
- Docker Compose from a clean clone.
- Avatar expressions through VTube Studio, after the first test stream.
- Hosted or paid anything. The critical path runs at zero cost: free or local providers, your own machine, no card required.
