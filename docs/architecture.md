# Architecture

Project Tsuki runs one character across three modes. The soul is shared. Memory visibility and action rights are not.

## Modes

| Mode     | Where                           | Memory               | Tools                                         |
| -------- | ------------------------------- | -------------------- | --------------------------------------------- |
| Personal | Private chat and voice          | Everything           | Full, with approval for consequential actions |
| Live     | Stream chat and streamer voice  | Live and public only | Off or a short read-only allowlist            |
| Public   | Social presence between streams | Public only          | Minimum, human approval first                 |

A memory is born with the mode where it was learned. Personal mode can recall personal, live and public memories. Live mode can recall live and public. Public mode can recall public only. The store filters by visibility before ranking, so a private memory is never a candidate on stream.

Mode belongs to the channel, not the surface. On Discord, direct messages are always personal and owner-only. Guild channels answer only when the owner configures a mode for them, threads inherit the parent channel mode, and unconfigured channels stay silent. In live and public channels she replies only when mentioned or called by name, with a per-person cooldown. Changing a channel mode clears its short-term memory, so private context cannot resurface after a channel becomes public.

## Surfaces

A surface is where the character appears: Discord today, Twitch and Telegram next. Surfaces normalize incoming messages into one internal shape with author, mode and conversation id, and render her replies back. The brain never talks to a platform API directly.

Live surfaces carry extra safety rules: input filtering, a kill switch and mute, barge-in only for the streamer, and graceful failure that never freezes the stream.

## Providers

Providers supply capabilities the engine consumes, behind small contracts:

- **LLM**: OpenRouter today, with a router that can fall back between models.
- **Embedding**: local by default, so long-term memory costs nothing to run. A local reranker judges the candidate pool against the current message before anything reaches the prompt.
- **Speech-to-text**: streaming-first session contract. The Discord surface feeds continuous audio, the provider owns turn detection, and finished utterances buffer behind an endpoint judge before they become a normal message, so one thought spoken across several sentences gets one answer.
- **Text-to-speech**: a `TTSProvider` contract with a Qwen3-TTS HTTP client. The model lives in an optional local Python service, `services/qwen-tts-faster`, installed with uv and served with CUDA graphs. It starts with no model loaded; the engine configures it at bootstrap from the character folder. Without the provider configured, or with the service down, she answers in text only.
- **Tools**: planned as an MCP client, so any MCP server the owner configures (media generation, database, deployment platform, and so on) becomes available to the character in personal mode, gated by the permission model below.

## Character

A character is a folder:

- `soul.md`: who she is, how she talks, what she values. Written by the owner, stable, sent whole as the first system message. Sections are XML-tagged (`<identity>`, `<voice>`, `<output_format>`, `<examples>`), and examples show the literal compact JSON reply, so the output contract lives in the soul once and the engine never appends a second copy. Language and recalled memory go in a separate `<context>` system message. Keep it lean.
- `character.json`: structured config such as language, voice and expression mapping, validated at load.
- `voice.mp3` plus `voice.txt`, optional: a reference clip and its exact transcript. Together they clone her voice on the Base model. Half a pair warns at bootstrap and falls back to the preset voice.
- `voice-model/`, optional: a merged Base-format fine-tuned checkpoint. When present, she clones on that model instead of the stock one. The reference pair is still required, because inference clones through the reference prompt.

The engine ships a sample character. A real character lives outside the repository, gitignored, so the engine can be open source while the show stays private. Learned tastes and traits do not go in the soul. They live in memory, with weight, and can change over time.

## Voice replies

The brain reply carries three fields: thought, private and never posted or spoken; text, the chat version posted as written, where emoji and written laughter belong; and speech, the same reply clean for text-to-speech, with no emoji, written laughter or symbols. A spoken reply is still prepared before synthesis as a safety net. Deterministic cleanup removes markdown, links, mentions and other artifacts without rewriting words. An optional LLM layer on the memory model then expands abbreviations, numbers and symbols in the character language and removes written laughter that slipped through, since a dictionary per language does not scale. Timeout or failure falls back to the cleaned text, and the text channel always keeps the original.

Replies synthesize whole in one call. Only above 600 characters do they split, into balanced large chunks that pipeline while playing, because short sentence chunks made the clone identity drift. A failed synthesis skips, and leaving voice stops playback and drops pending speech.

## Memory

Two layers:

- **Short-term memory**: recent turns per surface, conversation and mode, with a turn limit and a TTL. Persisted to `runtime/memory/short-term.json` so context survives restarts.
- **Long-term memory**: an embedded vector store in `runtime/memory/long-term/`, with local embeddings. Each memory has a kind (fact, episode, preference, reflection), a visibility mode, importance and confidence weights, and access tracking for reinforcement and decay.

Retrieval filters by mode visibility first, builds a candidate pool by similarity, then reranks it against the current message. Only survivors reach the prompt, and only survivors register access.

Extraction runs in the background after each exchange with the owner. A separate model call decides what becomes a long-term memory, with deduplication against existing memories, updates when facts change, and removal only on explicit request. Most exchanges store nothing.

Reflection consolidates patterns. After enough new memories accumulate, a background pass per visibility bucket looks for patterns across preference and episode memories and stores them as weighted reflections. Every reflection must cite validated evidence from its own bucket, so personal memories can never shape a public reflection. Contradiction updates the existing reflection with lower weight instead of deleting it. The soul stays the identity anchor, everything learned can evolve.

## Storage

Structured state lives in SQLite at `runtime/tsuki.db`, through Drizzle with migrations committed to the repository. Two kinds of tables, kept separate on purpose:

- **Channel configs** own mode, the security boundary. A wrong mode leaks memory, so the database enforces the allowed values with a check constraint.
- **Workspace pointers** own meaning: where the private workspace is, its main channel, topics forum and audit channel, plus records for channels and threads she will manage later. A wrong pointer only confuses, so bookkeeping bugs can never change memory visibility.

The audit channel deliberately has no mode, so she never talks there. Channel creation waits for the tools step and its permission model.

## Permissions

Tools are where a companion becomes an assistant, and where the risk lives. The model, still being refined before tools land:

- Personal mode gets real tools, including configured MCP servers and sub-agent delegation.
- Consequential actions need owner approval first: merging, deploying, spending money, contacting people, destructive writes.
- Live mode gets no tools or a short read-only allowlist. Public mode gets the minimum, with drafts approved by a human before anything is posted.

## Runtime state

Everything the character accumulates lives in a gitignored `runtime/` directory: short-term memory, long-term memory, the SQLite database and downloaded models. State is portable by design, so moving from a personal machine to an always-on host later is a copy, not a migration.
