# Architecture

Project Tsuki runs one character across three modes. The soul is shared. Memory visibility and action rights are not.

## Modes

| Mode     | Where                           | Memory               | Tools                                         |
| -------- | ------------------------------- | -------------------- | --------------------------------------------- |
| Personal | Private chat and voice          | Everything           | Full, with approval for consequential actions |
| Live     | Stream chat and streamer voice  | Live and public only | Off or a short read-only allowlist            |
| Public   | Social presence between streams | Public only          | Minimum, human approval first                 |

A memory is born with the mode where it was learned. Personal mode can recall personal, live and public memories. Live mode can recall live and public. Public mode can recall public only. The store filters by visibility before ranking, so a private memory is never a candidate on stream.

## Surfaces

A surface is where the character appears: Discord today, Twitch and Telegram next. Surfaces normalize incoming messages into one internal shape with author, mode and conversation id, and render her replies back. The brain never talks to a platform API directly.

Live surfaces carry extra safety rules: input filtering, a kill switch and mute, barge-in only for the streamer, and graceful failure that never freezes the stream.

## Providers

Providers supply capabilities the engine consumes, behind small contracts:

- **LLM**: OpenRouter today, with a router that can fall back between models.
- **Embedding**: local by default, so long-term memory costs nothing to run.
- **Speech-to-text and text-to-speech**: next, pluggable, with free and local options first.
- **Tools**: planned as an MCP client, so any MCP server the owner configures (media generation, database, deployment platform, and so on) becomes available to the character in personal mode, gated by the permission model below.

## Character

A character is a folder with two files:

- `soul.md`: who she is, how she talks, what she values. Written by the owner, stable, sent whole in the prompt. Keep it lean.
- `character.json`: structured config such as language, voice and expression mapping, validated at load.

The engine ships a sample character. A real character lives outside the repository, gitignored, so the engine can be open source while the show stays private. Learned tastes and traits do not go in the soul. They live in memory, with weight, and can change over time.

## Memory

Two layers:

- **Short-term memory**: recent turns per surface, conversation and mode, with a turn limit and a TTL. Persisted to `runtime/memory/short-term.json` so context survives restarts.
- **Long-term memory**: an embedded vector store in `runtime/memory/long-term/`, with local embeddings. Each memory has a kind (fact, episode, preference, reflection), a visibility mode, importance and confidence weights, and access tracking for reinforcement and decay.

Retrieval filters by mode visibility first, then ranks by similarity combined with importance, confidence and recency. Extraction, where the character decides what from a conversation becomes a long-term memory, is the next step. Reflection, where she consolidates patterns into tastes and traits, follows it.

## Permissions

Tools are where a companion becomes an assistant, and where the risk lives. The model, still being refined before tools land:

- Personal mode gets real tools, including configured MCP servers and sub-agent delegation.
- Consequential actions need owner approval first: merging, deploying, spending money, contacting people, destructive writes.
- Live mode gets no tools or a short read-only allowlist. Public mode gets the minimum, with drafts approved by a human before anything is posted.

## Runtime state

Everything the character accumulates lives in a gitignored `runtime/` directory: short-term memory, long-term memory and downloaded models. State is portable by design, so moving from a personal machine to an always-on host later is a copy, not a migration.
