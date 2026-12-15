# Project Tsuki

An open-source, self-hostable AI companion engine with a VTuber soul. One character, three modes: your personal assistant in private, your co-host on stream, and a public presence that talks to your community between lives.

> Status: early development, version 0.3.0. The Discord surface, character format, layered memory with extraction and reflection, mode per channel, workspace pointers and the Discord voice loop are working, with tests on the boundaries that matter. She listens and she speaks. Nothing here is ready for production yet.

## The idea

Most AI assistants have no presence. Most AI VTubers have no life outside the stream. Tsuki is built for both: the same character who helps you in the morning goes on stage with you at night, with the same soul, the same voice, and layered memory that knows what each mode is allowed to see and do.

- **Personal mode**: private conversation, voice and text, real tools, full memory. Just you and her.
- **Live mode**: stream chat and your voice, avatar expressions driven by emotion and intensity, input filtering, barge-in only for the streamer, and a kill switch that is always within reach.
- **Public mode**: social presence between streams, personality in full, permissions at minimum. Drafts first, autonomy later.

The long-term goal is a character who is also a real assistant: proactive instead of only reactive, always on, able to use tools through MCP servers you configure, and able to delegate work to sub-agents in personal mode. Personality first, tools behind it.

## How it works

- **Surfaces are adapters**: Discord today, Twitch and Telegram on the roadmap. A surface normalizes messages into one internal shape, so the character does not care where she is.
- **Providers sit behind contracts**: LLM, embedding, speech-to-text and text-to-speech today. Free and local options are the default path, paid providers are opt-in.
- **Voice loop on Discord**: she follows you into voice, transcribes with streaming speech-to-text, aggregates utterances with an endpoint judge so she does not answer mid-thought, and replies in voice through a local Qwen3-TTS service. Text replies always land first, leaving voice stops playback, and without the voice service she answers in text only.
- **Memory is layered**: short-term conversation memory per surface, conversation and mode, plus long-term memory in an embedded vector store with local embeddings and a local reranker. She extracts what is worth keeping from conversation, and reflection consolidates patterns into tastes and traits with weight. Every long-term memory carries a visibility mode, and search filters by mode before ranking, so private memories cannot leak into a stream.
- **Mode belongs to the channel**: on Discord the owner sets personal, live or public per channel with `/config`, persisted in SQLite. Unconfigured channels stay silent, threads inherit their parent mode, and a private workspace can be registered with main, topics and audit pointers so she wakes up knowing where home is.
- **Your character stays yours**: the engine ships with a sample character. Your own persona, voice and show live in local files outside the repository, gitignored by default.
- **Self-hostable**: runs on your own machine, state in a portable `runtime/` directory. Docker support is on the roadmap.

## Getting started

Requirements: Node.js 22.14 or newer and pnpm.

```bash
pnpm install
cp .env.example .env
```

Fill `.env` with your OpenRouter API key, a persona model, and a Discord bot token plus your Discord user id. Then:

```bash
pnpm dev
```

The first long-term memory search downloads the local embedding and reranker models into `runtime/models`, so the first reply can take a while. Once she is online, use `/config channel` to set a channel mode, or `/config workspace` to register your private workspace. Run `pnpm test` for the test suite and `pnpm memory:inspect` to look at what she remembers.

## Voice

Voice is optional. Text works without it. Listening needs an OpenAI API key for streaming transcription. Speaking runs locally and needs an NVIDIA GPU with CUDA, there is no CPU path.

Set `TTS_PROVIDER=qwen` in `.env` and start the bot. With `QWEN_TTS_AUTOSTART=true`, the default, the engine starts the local service itself when it does not answer health, and stops only the child it spawned on shutdown, so one command runs bot and voice. A service you started manually is left alone. Set `QWEN_TTS_AUTOSTART=false` to keep starting it yourself:

```bat
cd services\qwen-tts-faster
copy .env.example .env
uv run server.py
```

The `copy` step is still worth doing once, so service settings like temperature stay set in its own `.env`. If the service restarts after the bot, the next synthesis reconfigures it once automatically instead of failing until a bot restart.

The service starts with no model loaded. The engine configures it in the background at bootstrap from your character folder, so the bot answers in text right away and voice joins when warmup ends. Add `voice.mp3` plus `voice.txt` with the exact transcript of the clip to clone her voice. An optional `voice-model/` folder with a merged Base-format fine-tuned checkpoint replaces the stock model she clones on. With no voice files she uses a preset voice, so a fresh clone talks out of the box. Reference clips and checkpoint weights are gitignored and never enter the repository. See [services/qwen-tts-faster/README.md](services/qwen-tts-faster/README.md) for service options.

## Documentation

- [Architecture](docs/architecture.md): modes, surfaces, providers, memory, storage and the permission model.
- [Roadmap](docs/roadmap.md): what is done, what is next, and what is deliberately deferred.

## License

MIT. The engine is open. The character is yours.
