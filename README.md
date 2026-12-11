# Project Tsuki

An open-source, self-hostable AI companion engine with a VTuber soul. One character, three modes: your personal assistant in private, your co-host on stream, and a public presence that talks to your community between lives.

> Status: early development. The voice loop is being built first. Nothing here is ready for production yet.

## The idea

Most AI assistants have no presence. Most AI VTubers have no life outside the stream. Tsuki is built for both: the same character who helps you in the morning goes on stage with you at night, with the same soul, the same voice, and layered memory that knows what each mode is allowed to see and do.

- **Personal mode**: Telegram and Discord, voice and text, real tools, full memory. Just you and her.
- **Live mode**: Twitch chat and your voice, avatar expressions driven by emotion and intensity, input filtering, barge-in only for the streamer, and a kill switch that is always within reach.
- **Public mode**: social presence between streams, personality in full, permissions at minimum. Drafts first, autonomy later.

## How it works

- **Always-on gateway**: Tsuki lives on your machine, not inside a terminal session. Surfaces are adapters: Discord, Telegram, Twitch, and more over time.
- **Pluggable providers**: speech-to-text, text-to-speech and LLM providers sit behind small interfaces. Free and local options work out of the box, paid providers are opt-in.
- **Your character stays yours**: the engine ships with a sample character. Your own persona, voice and show live in local files outside the repository, gitignored by default.
- **Self-hostable**: runs on your own machine. Docker support is on the roadmap.

## Roadmap

1. Voice loop end to end on Discord (STT, LLM, TTS, barge-in, kill switch).
2. Twitch chat surface and a first test stream.
3. Telegram surface for personal mode.
4. Avatar expressions through VTube Studio.
5. Public presence with human approval.
6. Docker Compose from a clean clone.

## Getting started

Coming with the voice loop. For now, the setup notes live in the repository as the project takes shape.

## License

MIT. The engine is open. The character is yours.
