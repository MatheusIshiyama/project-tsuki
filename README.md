# Project Tsuki

An open-source, self-hostable AI companion engine with a VTuber soul. One character, three modes: your personal assistant in private, your co-host on stream, and a public presence that talks to your community between lives.

> Status: early development. The Discord text surface, character format, short-term memory and long-term memory store are working. Voice is next on the critical path. Nothing here is ready for production yet.

## The idea

Most AI assistants have no presence. Most AI VTubers have no life outside the stream. Tsuki is built for both: the same character who helps you in the morning goes on stage with you at night, with the same soul, the same voice, and layered memory that knows what each mode is allowed to see and do.

- **Personal mode**: private conversation, voice and text, real tools, full memory. Just you and her.
- **Live mode**: stream chat and your voice, avatar expressions driven by emotion and intensity, input filtering, barge-in only for the streamer, and a kill switch that is always within reach.
- **Public mode**: social presence between streams, personality in full, permissions at minimum. Drafts first, autonomy later.

The long-term goal is a character who is also a real assistant: proactive instead of only reactive, always on, able to use tools through MCP servers you configure, and able to delegate work to sub-agents in personal mode. Personality first, tools behind it.

## How it works

- **Surfaces are adapters**: Discord today, Twitch and Telegram on the roadmap. A surface normalizes messages into one internal shape, so the character does not care where she is.
- **Providers sit behind contracts**: LLM and embedding providers today, speech-to-text and text-to-speech next. Free and local options are the default path, paid providers are opt-in.
- **Memory is layered**: short-term conversation memory per surface, conversation and mode, plus long-term memory in an embedded vector store with local embeddings. Every long-term memory carries a visibility mode, and search filters by mode before ranking, so private memories cannot leak into a stream.
- **Your character stays yours**: the engine ships with a sample character. Your own persona, voice and show live in local files outside the repository, gitignored by default.
- **Self-hostable**: runs on your own machine, state in a portable `runtime/` directory. Docker support is on the roadmap.

## Getting started

Requirements: Node.js 20 or newer and pnpm.

```bash
pnpm install
cp .env.example .env
```

Fill `.env` with your OpenRouter API key, a persona model, and a Discord bot token plus your Discord user id. Then:

```bash
pnpm dev
```

The first long-term memory search downloads the local embedding model into `runtime/models`, so the first reply can take a while.

## Documentation

- [Architecture](docs/architecture.md): modes, surfaces, providers, memory and the permission model.
- [Roadmap](docs/roadmap.md): what is done, what is next, and what is deliberately deferred.

## License

MIT. The engine is open. The character is yours.
