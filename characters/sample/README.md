# Sample character

Copy this folder to make your own character, for example
`characters/private/`, which is gitignored, and edit `soul.md`
and `character.json`. The character folder carries her voice
too, by convention, with no extra configuration:

- `voice.mp3` plus `voice.txt` holding the exact transcript of
  the clip: she clones that voice. Neither file means the
  preset default voice. Half a pair logs a warning at startup
  and falls back to the default voice.
- `voice-model/`: an optional merged Base-format fine-tuned
  checkpoint, for example a local LoRA merged back into Base,
  that replaces the stock Base model she clones on. It only
  applies together with the reference pair. An incomplete
  folder logs a warning at startup and she clones on the stock
  model instead.

`voice-model/` is gitignored (`characters/*/voice-model/`), so
checkpoint weights never enter the repo. Keep reference clips
of a real person out of git too; a private character folder
stays private as a whole.
