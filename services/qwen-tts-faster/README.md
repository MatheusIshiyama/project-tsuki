# Qwen3-TTS voice service

The Project Tsuki voice service, using
[faster-qwen3-tts](https://pypi.org/project/faster-qwen3-tts/)
(MIT, community project), which captures the Qwen3-TTS decode step
in CUDA graphs. The official Qwen3-TTS package spends most of its
time on Python kernel-launch overhead; CUDA graphs remove that, and
the project measures 1.83x realtime generation with 460ms to first
audio for the 1.7B model on an RTX 4060 Windows. Treat other cards
as unproven until measured there.

This is the only voice service in the repo. An earlier service on
the official package was removed by decision after live tests: the
faster path is the proven one, it serves local fine-tuned
checkpoints, and one service is one contract to maintain. Cold
subtalker sampling, only available in the official package, was
tested live and discarded, it did not fix accent drift and colder
settings robotized the voice and lost the clone.

The service binds `127.0.0.1:8765` by default. Character folder
convention: `voice.mp3` plus `voice.txt` with the exact transcript
clone the voice, an optional `voice-model/` folder with a merged
Base-format fine-tuned checkpoint replaces the stock Base model
she clones on, and no files mean the preset default voice. The
engine detects all of it in the character folder and configures
this service at startup; no environment setup is needed for a
character voice model.

Differences worth knowing:

- Requires an NVIDIA GPU with CUDA. There is no CPU path.
- Returns the whole reply as one wav, deliberately. The library
  can stream audio chunks, but chunked generation on a consumer
  GPU runs slower than speech, so streamed playback starves and
  chops. Whole synthesis starts later and plays clean.
- Clone mode is full ICL with the reference passed per synthesis;
  the library caches the extracted prompt and appends 0.5s of
  silence to the reference so the last phoneme does not bleed into
  the speech.
- Generation uses `non_streaming_mode=True` and talker sampling at
  temperature 0.75, top_p 0.9 by default. The library code
  predictor runs at a fixed 0.9 with top_p 1.0 and exposes no
  setting for it, so conservative sampling here covers the talker
  only.
- faster-qwen3-tts pulls `qwen-tts-hf`, a compatibility build
  providing the `qwen_tts` package with Transformers 5 support.
  Do not install `qwen-tts` into this environment; the two
  distributions conflict.

## Setup

With [uv](https://docs.astral.sh/uv/), from this folder:

```bat
uv sync
copy .env.example .env
uv run server.py
```

The `copy` step is optional but recommended: the service reads
`.env` in this folder at startup, so settings like
`QWEN_TEMPERATURE` stay set without typing them in the terminal
on every start. Edit `.env` after copying. A variable set in the
real environment wins over the file, so a one-off terminal
override still works. `.env` is gitignored; `.env.example` is the
committed template.

You usually do not start this service by hand: with
`TTS_PROVIDER=qwen` and `QWEN_TTS_AUTOSTART=true`, the default in
the engine `.env`, the engine runs `uv run server.py` here when
health does not answer, pipes the output into the bot log with a
`qwen-tts` tag, and stops only the child it spawned on shutdown.
A service you started manually is never killed by the bot. Set
`QWEN_TTS_AUTOSTART=false` in the engine `.env` to keep the manual
start below, and `QWEN_TTS_SERVICE_PATH` if this folder lives
elsewhere.

uv fetches the right Python (3.11 or 3.12), creates `.venv` here,
and installs the pinned dependencies, including the CUDA build of
torch. Model weights download from Hugging Face into the local
cache on first configure, and CUDA graphs are captured during
warmup, which takes a bit on first start.

Installs copy packages out of the uv cache instead of linking
them: `link-mode = "copy"` is set under `[tool.uv]` in
`pyproject.toml`. That keeps `uv sync` and `uv run` quiet when
the cache and this folder live on different filesystems, for
example cache on `C:` and the repo on `D:`, where hardlinks
cannot cross and uv would warn about falling back to a full copy
on every install. The tradeoff is a slower install and the
dependencies duplicated on disk, torch included, instead of
linked from the cache. If your cache and repo share a
filesystem and you prefer the faster default, remove that line,
or override it for one run:

```bat
uv run --link-mode=hardlink server.py
```

The same setting exists as an environment variable,
`UV_LINK_MODE=copy`, for example `setx UV_LINK_MODE copy` on
Windows to make it permanent for your user. The committed
`pyproject.toml` line already covers this service, so the
variable is only needed for other uv projects on the machine.

Without uv, the manual equivalent:

```bat
py -3.12 -m venv .venv
.venv\Scripts\activate
python -m pip install --upgrade pip
python -m pip install "torch>=2.5.1,<2.9" "torchaudio>=2.5.1,<2.9" --index-url https://download.pytorch.org/whl/cu126
python -m pip install fastapi==0.128.0 uvicorn==0.40.0 soundfile==0.13.1 numpy==2.3.5 faster-qwen3-tts==0.5.4 transformers==5.15.1
python server.py
```

Windows notes: native Windows is a supported platform for
faster-qwen3-tts (the project ships Windows setup and benchmark
scripts, and its RTX 4060 numbers were measured there). No
flash-attn and no Triton needed. If torch reports CUDA unavailable
while `nvidia-smi` shows the card, the driver is older than the
CUDA toolkit in the wheel; install a torch build matching the
driver CUDA version from the PyTorch index. Discord playback still
needs ffmpeg on PATH, for example `winget install Gyan.FFmpeg`.

## Editor setup

The dependencies live in this folder's `.venv`, created by
`uv sync`. If the editor reports missing imports for torch,
fastapi, or faster_qwen3_tts in `server.py`, its Python
interpreter is pointing somewhere else. In VS Code, run
"Python: Select Interpreter" and pick
`services/qwen-tts-faster/.venv/Scripts/python.exe` on Windows,
or set it in your local `.vscode/settings.json`, which is
gitignored:

```json
{
  "python.defaultInterpreterPath": "${workspaceFolder}/services/qwen-tts-faster/.venv/Scripts/python.exe"
}
```

`pyrightconfig.json` in this folder points the Pyright CLI at
the same `.venv`. Note that Pylance ignores `venvPath` and
`venv` in that file and always uses the VS Code interpreter
selection, so the interpreter step above is the one that clears
the editor warnings. Missing-import reporting stays on: if it
still fires after selecting the interpreter, the `.venv` is
incomplete and `uv sync` is the fix, not a suppression.

## Point the engine at it

In the engine `.env`:

```env
TTS_PROVIDER=qwen
QWEN_TTS_URL=http://127.0.0.1:8765
```

Start this service, then the bot. The bot configures the voice
from the character folder and logs which mode loaded.
`GET /health` includes `"implementation": "faster-qwen3-tts"`.

## Configuration

All optional, by environment on the service, or in the `.env`
file in this folder (copy `.env.example` to `.env` and edit):

- `QWEN_MODEL_SIZE`: `1.7B` (default, best quality) or `0.6B`
  (smaller, faster, less VRAM).
- `QWEN_SPEAKER`: preset speaker for default voice, default
  `Serena`. A character `voiceId` overrides it per request.
- `QWEN_INSTRUCT`: tone instruction for default voice. Clone mode
  carries tone from the reference clip instead.
- `QWEN_LANGUAGE`: fallback language name, default `Portuguese`.
  The engine sends the character language per request.
- `QWEN_TTS_HOST`, `QWEN_TTS_PORT`: bind address, default
  `127.0.0.1:8765`.
- `QWEN_REFERENCE_PATH`, `QWEN_REFERENCE_TEXT`: standalone clone
  testing without the engine. When the engine connects it always
  configures from the character folder, and that wins.
- `QWEN_ATTN`: attention implementation, `sdpa` (default),
  `eager`, or `flash_attention_2`. `auto` is not accepted here.
- `QWEN_TEMPERATURE`: talker sampling temperature, default
  `0.75`. With a local fine-tuned checkpoint, colder held
  identity better in live tests; see Custom checkpoint below.
- `QWEN_MODEL_ID`: standalone testing only, a local fine-tuned
  Base checkpoint folder or a Hugging Face model id with the same
  architecture. The normal path is a `voice-model/` folder in the
  character folder, which the engine sends at configure time and
  which wins over this. Default voice ignores both and always
  loads CustomVoice.
- `QWEN_TOP_P`: nucleus sampling cutoff, default `0.9`.

## Endpoints

- `GET /health` returns status (`unconfigured`, `loading`, or
  `ok`), model, device, mode (`default`, `clone`, or null),
  model_path, the active attention implementation, temperature,
  top_p, and implementation name.
- `POST /configure` with
  `{mode, reference_path, reference_text, model_path}` loads the
  model for that mode and warms up CUDA graphs. `model_path` is
  the character `voice-model/` checkpoint, clone mode only, and
  is validated as Base format before loading. The engine calls
  configure at startup; the same configuration again is a no-op,
  a changed `model_path` reloads. `GET /health` reports the
  loaded model and `model_path`.
- `POST /synthesize` with `{text, language, voice_id}` returns wav
  bytes. One synthesis at a time; parallel requests queue behind
  a lock. Before configure it answers 409. If this service
  restarts after the bot, the engine reconfigures it once on the
  next synthesis and retries, so no bot restart is needed.

## Custom checkpoint, for example a local LoRA merge

The character carries her voice model. Put the merged checkpoint
in a `voice-model/` folder inside her character folder, beside
`voice.mp3` and `voice.txt`:

```text
characters/<name>/
  soul.md
  character.json
  voice.mp3
  voice.txt
  voice-model/
    config.json
    model.safetensors
    ...the rest of the merged checkpoint files
```

The engine detects the folder at startup and sends it to this
service, which validates it and loads it instead of the stock
Base model. Nothing to set by hand. The folder is gitignored
(`characters/*/voice-model/`), so weights never enter the repo;
a private character folder stays private as a whole.

The checkpoint must be Base format, with the speaker encoder
present, or ICL cloning cannot extract the voice from the
reference. An incomplete folder, or one whose config.json
declares another tts_model_type, is refused with a clear warning
at bot startup and she clones on the stock Base model instead.
A `voice-model/` without the `voice.mp3` and `voice.txt` pair
does nothing: the model only replaces what the reference clones
on, so without a reference she speaks with the default preset
voice and the bot logs why.

`QWEN_MODEL_ID` remains only for standalone testing of this
service without the engine, pointing at a checkpoint folder or
Hugging Face model id. An engine configure never uses it: the
character voice-model wins, and without one she clones on the
stock Base model.

Temperature 0.5 is the value that held identity through a long
reply with a fine-tuned checkpoint in live tests. The default
stays 0.75 because a zero-shot clone can sound flat when colder;
tune by ear for your checkpoint. To keep 0.5 without typing it
in the terminal on every start, set `QWEN_TEMPERATURE="0.5"` in
this folder's `.env`. Never commit checkpoint weights,
datasets, or reference clips of a real person.
