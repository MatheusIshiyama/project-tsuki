"""Local Qwen3-TTS voice service for Project Tsuki.

The single voice service in the repo. It binds 127.0.0.1:8765 by
default and speaks the HTTP contract the engine expects:
GET /health, POST /configure, and POST /synthesize.

The difference is inference: faster-qwen3-tts (MIT, community
project) captures the Qwen3-TTS decode step in CUDA graphs, which
removes the per-kernel Python launch overhead that makes the
official Qwen3-TTS package slower than realtime on consumer GPUs. The
project measures 1.83x realtime generation and 460ms to first
audio for the 1.7B model on an RTX 4060 Windows; numbers on other
cards are unproven until measured there.

POST /synthesize returns the whole reply as one wav. There is
no streaming endpoint: chunked generation on a consumer GPU
runs slower than speech, so playback starves and chops, while
whole synthesis starts later but plays clean.

The service starts with no model loaded. The engine configures it
at bootstrap with POST /configure, because the character decides
the mode and the wrong model should never load first:

- Default voice: the character folder has no voice reference.
  Loads the CustomVoice model and speaks with a preset speaker.
- Clone voice: the character folder has voice.mp3 plus voice.txt
  with the exact transcript. The engine sends the absolute path
  and transcript, the Base model loads in full ICL mode, and the
  library appends 0.5s of silence to the reference so the last
  phoneme does not bleed into the generated speech. A voice-model
  folder in the character folder, a merged Base-format fine-tuned
  checkpoint, replaces the stock Base model: the engine sends its
  absolute path as model_path and no environment setup is needed.

Generation uses non_streaming_mode=True, full text in the prefill,
and talker sampling at temperature 0.75, top_p 0.9 by default.
That is only half the sampling: the library code predictor runs
at a fixed temperature of 0.9 with top_p 1.0 and exposes no
setting for it. Lower talker temperature holds a fine-tuned clone
tighter; 0.5 was the value that held identity on a long reply
with a local LoRA checkpoint,
while 0.75 stays the default for a zero-shot clone, where colder
sampling can sound flat.

Requires an NVIDIA GPU with CUDA; the CUDA graph path has no CPU
fallback. For standalone testing without the engine,
QWEN_REFERENCE_PATH and QWEN_REFERENCE_TEXT configure clone mode
at startup. When the engine connects it always configures, and
its configuration wins.

Run from this folder, see README.md:

    uv run server.py

Configuration by environment, or by a .env file beside this
server.py: copy .env.example to .env and edit it, so values like
QWEN_TEMPERATURE stay set without typing them in the terminal on
every start. A variable already set in the real environment wins
over the file.
    QWEN_TTS_HOST        default 127.0.0.1
    QWEN_TTS_PORT        default 8765
    QWEN_MODEL_SIZE      1.7B (default) or 0.6B, smaller and faster
    QWEN_REFERENCE_PATH  standalone clone reference, engine overrides
    QWEN_REFERENCE_TEXT  exact transcript of the standalone reference
    QWEN_SPEAKER         preset speaker for default voice, default Serena
    QWEN_INSTRUCT        optional tone instruction for default voice
    QWEN_LANGUAGE        default language name, default Portuguese
    QWEN_ATTN            attention: sdpa (default), eager, or
                         flash_attention_2; auto is not accepted
    QWEN_TEMPERATURE     talker sampling temperature, default 0.75
    QWEN_TOP_P           talker nucleus cutoff, default 0.9
    QWEN_MODEL_ID        standalone testing only: local fine-tuned
                         Base checkpoint folder or Hugging Face
                         model id with the same architecture. The
                         normal path is a voice-model folder in
                         the character folder, sent by the engine
                         as model_path. An engine configure never
                         uses this override.
"""

import gc
import io
import json
import os
import sys
import threading
import time
import traceback

import soundfile as sf
import torch
import uvicorn
from fastapi import FastAPI
from fastapi.responses import JSONResponse, Response
from faster_qwen3_tts import FasterQwen3TTS
from pydantic import BaseModel

# ? Service output is usually a pipe into the bot log, and Python
# ? block-buffers prints to a pipe: lines would arrive in bursts
# ? minutes later, or never during a hang, which is exactly when
# ? they are needed. Line buffering once here, for every print,
# ? instead of a flush argument scattered at call sites.
sys.stdout.reconfigure(line_buffering=True)
sys.stderr.reconfigure(line_buffering=True)


def load_env_file() -> None:
    """Load KEY=value pairs from a .env beside this file.

    Standard library only, deliberately small: blank lines and
    comments are skipped, an optional export prefix and optional
    single or double quotes around the value are accepted, and a
    variable already present in the real environment wins over
    the file, so a one-off terminal override still works. A
    missing .env is fine, every setting has a default.
    """
    env_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env")

    try:
        with open(env_path, encoding="utf-8") as env_file:
            lines = env_file.readlines()
    except OSError:
        return

    for line in lines:
        line = line.strip()

        if not line or line.startswith("#") or "=" not in line:
            continue

        if line.startswith("export "):
            line = line[len("export ") :].lstrip()

        key, _, value = line.partition("=")
        key = key.strip()
        value = value.strip()

        if not key:
            continue

        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        elif " #" in value:
            value = value.split(" #", 1)[0].rstrip()

        os.environ.setdefault(key, value)


load_env_file()

# ? When the engine spawns this service it passes its own pid.
# ? Watchers like tsx watch kill the bot without running its
# ? shutdown, so the service watches the parent itself and exits
# ? instead of orphaning on the port. A manual start sets no
# ? parent and is never touched.
PARENT_PID = int(os.environ.get("TSUKI_PARENT_PID") or 0) or None

# ? The process that spawned the bot, tsx watch under pnpm dev.
# ? Ctrl+C in cmd can end the batch job and the watcher while
# ? the bot survives orphaned and its pid still alive, so the
# ? parent watchdog above never fires. Watching the watcher too
# ? closes that hole: if it is gone, the dev session is over and
# ? the voice goes with it. The poll below runs every half
# ? second, so an orphaned service outlives its bot or watcher
# ? by less than a second, never indefinitely.
WATCH_PID = int(os.environ.get("TSUKI_WATCH_PID") or 0) or None


def parent_alive(pid: int) -> bool:
    if os.name == "nt":
        import ctypes
        from ctypes import wintypes

        kernel32 = ctypes.windll.kernel32
        kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
        kernel32.OpenProcess.restype = wintypes.HANDLE
        kernel32.GetExitCodeProcess.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)]
        kernel32.GetExitCodeProcess.restype = wintypes.BOOL
        kernel32.CloseHandle.argtypes = [wintypes.HANDLE]

        # PROCESS_QUERY_LIMITED_INFORMATION
        handle = kernel32.OpenProcess(0x1000, False, pid)

        if not handle:
            return False

        try:
            exit_code = wintypes.DWORD()

            if not kernel32.GetExitCodeProcess(handle, ctypes.byref(exit_code)):
                return False

            # ? OpenProcess alone is not proof of life: a terminated
            # ? process object stays openable while any handle to it
            # ? exists, and the tsx watcher holds one to the bot it
            # ? spawned. That zombie read as alive forever and the
            # ? service orphaned on the port. STILL_ACTIVE is the
            # ? only exit code that means running.
            return exit_code.value == 259  # STILL_ACTIVE
        finally:
            kernel32.CloseHandle(handle)

    try:
        os.kill(pid, 0)
    except OSError:
        return False

    return True


def watch_parent() -> None:
    while True:
        time.sleep(0.5)

        if PARENT_PID and not parent_alive(PARENT_PID):
            print("Bot process is gone, voice service shutting down.")
            os._exit(0)

        if WATCH_PID and WATCH_PID != PARENT_PID and not parent_alive(WATCH_PID):
            print("Watcher process is gone, voice service shutting down.")
            os._exit(0)


if PARENT_PID:
    # ? Pid watchdog only, deliberately no stdin reader: the
    # ? engine spawns this service with stdin ignored, because a
    # ? stdin pipe held open by the bot wedged the model load
    # ? chain before weights loaded, while a manual start in a
    # ? terminal configured in seconds. Nothing here may read
    # ? stdin, so nothing in the load chain can block on it.
    print(f"Watchdogs armed: bot pid {PARENT_PID}, watcher pid {WATCH_PID}.")
    threading.Thread(target=watch_parent, daemon=True).start()

HOST = os.environ.get("QWEN_TTS_HOST", "127.0.0.1")
PORT = int(os.environ.get("QWEN_TTS_PORT", "8765"))
MODEL_SIZE = os.environ.get("QWEN_MODEL_SIZE", "1.7B")
ENV_REFERENCE_PATH = os.environ.get("QWEN_REFERENCE_PATH", "")
ENV_REFERENCE_TEXT = os.environ.get("QWEN_REFERENCE_TEXT", "")
SPEAKER = os.environ.get("QWEN_SPEAKER", "Serena")
INSTRUCT = os.environ.get("QWEN_INSTRUCT", "")
DEFAULT_LANGUAGE = os.environ.get("QWEN_LANGUAGE", "Portuguese")
ATTENTION = os.environ.get("QWEN_ATTN", "sdpa")
TEMPERATURE = float(os.environ.get("QWEN_TEMPERATURE", "0.75"))
TOP_P = float(os.environ.get("QWEN_TOP_P", "0.9"))
MODEL_ID_OVERRIDE = os.environ.get("QWEN_MODEL_ID", "").strip()

if ATTENTION not in ("sdpa", "eager", "flash_attention_2"):
    raise SystemExit(
        f"QWEN_ATTN={ATTENTION!r} is not supported by this service; "
        "use sdpa, eager, or flash_attention_2"
    )

# ? The engine sends BCP-47 style codes from character config, for
# ? example pt-BR. Qwen wants full language names.
LANGUAGE_NAMES = {
    "zh": "Chinese",
    "en": "English",
    "ja": "Japanese",
    "ko": "Korean",
    "de": "German",
    "fr": "French",
    "ru": "Russian",
    "pt": "Portuguese",
    "es": "Spanish",
    "it": "Italian",
}

device = "cuda:0" if torch.cuda.is_available() else "cpu"

# One synthesis or configure at a time: the GPU is the bottleneck and
# parallel requests would only fight over VRAM.
lock = threading.Lock()

# ? status: unconfigured (no model, waiting for the engine), loading
# ? (weights downloading or loading), ok (ready to synthesize).
state = {
    "status": "unconfigured",
    "mode": None,
    "model_id": None,
    "model": None,
    "reference_path": "",
    "reference_text": "",
    "model_path": "",
    "attention": ATTENTION,
}


def model_id_for(mode: str, model_path: str = "", allow_override: bool = False) -> str:
    # ? A fine-tuned checkpoint replaces the stock Base model in
    # ? clone mode only. The character voice model sent by the
    # ? engine is the normal path. QWEN_MODEL_ID applies only to
    # ? standalone startup without the engine, never to an engine
    # ? configure, so a leftover env value cannot hijack the
    # ? character voice. Default voice always loads CustomVoice.
    if mode == "clone" and model_path:
        return model_path

    if mode == "clone" and allow_override and MODEL_ID_OVERRIDE:
        return MODEL_ID_OVERRIDE

    return f"Qwen/Qwen3-TTS-12Hz-{MODEL_SIZE}-{'Base' if mode == 'clone' else 'CustomVoice'}"


def validate_local_model(folder: str, source: str) -> None:
    """Fail early on a local checkpoint that cannot clone.

    The folder must exist and, when it carries config.json,
    declare tts_model_type base. A custom_voice checkpoint has no
    speaker encoder path for ICL cloning and would fail later
    with a worse error.
    """
    if not os.path.isdir(folder):
        raise ValueError(f"{source} folder not found: {folder}")

    config_path = os.path.join(folder, "config.json")

    if not os.path.isfile(config_path):
        return

    with open(config_path, encoding="utf-8") as config_file:
        config = json.load(config_file)

    model_type = config.get("tts_model_type")

    if model_type and model_type != "base":
        raise ValueError(
            f"{source} checkpoint is tts_model_type={model_type}, "
            "clone mode needs a Base-format checkpoint"
        )


def validate_model_override() -> None:
    """Standalone QWEN_MODEL_ID check.

    A Hugging Face id cannot be checked without downloading it,
    so only values that look like local paths are validated as
    folders. A character model_path is always a local folder and
    goes through validate_local_model directly.
    """
    if not MODEL_ID_OVERRIDE:
        return

    if os.path.isdir(MODEL_ID_OVERRIDE):
        validate_local_model(MODEL_ID_OVERRIDE, "QWEN_MODEL_ID")
    elif os.path.isabs(MODEL_ID_OVERRIDE) or os.sep in MODEL_ID_OVERRIDE:
        raise ValueError(f"QWEN_MODEL_ID folder not found: {MODEL_ID_OVERRIDE}")


def unload() -> None:
    state["model"] = None
    gc.collect()

    if torch.cuda.is_available():
        torch.cuda.empty_cache()


def configure(mode: str, reference_path: str, reference_text: str, model_path: str = "", allow_override: bool = False) -> None:
    """Load the model for this mode. Caller holds the lock."""
    resolved_model_id = model_id_for(mode, model_path, allow_override)

    if (
        state["status"] == "ok"
        and state["mode"] == mode
        and state["reference_path"] == reference_path
        and state["reference_text"] == reference_text
        and state["model_path"] == (model_path if mode == "clone" else "")
        and state["model_id"] == resolved_model_id
    ):
        print(f"Already configured: {mode} voice ({state['model_id']}).")
        return

    if not torch.cuda.is_available():
        raise ValueError(
            "faster-qwen3-tts needs an NVIDIA GPU with CUDA; "
            "there is no CPU path in this service"
        )

    if mode == "clone":
        if not reference_path or not os.path.isfile(reference_path):
            raise ValueError(f"reference audio not found: {reference_path or '(empty path)'}")

        if not reference_text.strip():
            raise ValueError("reference transcript is empty; voice.txt must hold the exact transcript of voice.mp3")

        if model_path:
            validate_local_model(model_path, "character voice-model")
        elif allow_override:
            validate_model_override()

    unload()
    state["status"] = "loading"
    state["mode"] = mode
    state["model_id"] = resolved_model_id

    # ? One print per stage with elapsed time, so a configure that
    # ? never returns names the stage it died in instead of leaving
    # ? a bare Loading line. No heartbeat: stages are enough.
    started = time.time()
    print(f"Loading {state['model_id']} ({mode} voice) on {device}, attention {ATTENTION}...")
    model = FasterQwen3TTS.from_pretrained(
        state["model_id"],
        device="cuda",
        dtype=torch.bfloat16,
        attn_implementation=ATTENTION,
    )
    print(f"Model loaded in {time.time() - started:.2f}s, warming up...")

    state["model"] = model
    state["reference_path"] = reference_path
    state["reference_text"] = reference_text
    state["model_path"] = model_path if mode == "clone" else ""
    warmup()
    state["status"] = "ok"
    print(f"Ready: {mode} voice, configure took {time.time() - started:.2f}s.")


def generation_kwargs(text: str, language: str, voice_id: str = "") -> dict:
    """Generation arguments for one synthesis.

    Full ICL clone (xvec_only False) with the reference passed
    per call; the library caches the extracted prompt and appends
    0.5s of silence to the reference. non_streaming_mode True
    puts the whole text in the prefill so identity does not drift
    mid-reply, instead of feeding text step by step.
    """
    if state["mode"] == "clone":
        return {
            "text": text,
            "language": language,
            "ref_audio": state["reference_path"],
            "ref_text": state["reference_text"],
            "xvec_only": False,
            "non_streaming_mode": True,
            "temperature": TEMPERATURE,
            "top_p": TOP_P,
        }

    kwargs = {
        "text": text,
        "speaker": (voice_id or SPEAKER).lower(),
        "language": language,
        "non_streaming_mode": True,
        "temperature": TEMPERATURE,
        "top_p": TOP_P,
    }

    if INSTRUCT:
        kwargs["instruct"] = INSTRUCT

    return kwargs


def generate(text: str, language: str, voice_id: str = ""):
    """One synthesis with the configured model. Caller holds the lock."""
    model = state["model"]
    kwargs = generation_kwargs(text, language, voice_id)

    if state["mode"] == "clone":
        return model.generate_voice_clone(**kwargs)

    return model.generate_custom_voice(**kwargs)



def warmup() -> None:
    """Capture CUDA graphs and pay first-run costs at configure time.

    Graph capture happens on first generation otherwise, which
    would land on the first real reply. Failure is a warning,
    never fatal: the model is loaded either way.
    """
    started = time.time()

    try:
        state["model"].warmup(prefill_len=100)
        generate("Ready.", DEFAULT_LANGUAGE)
        print(f"Warmup synthesis in {time.time() - started:.2f}s.")
    except Exception as error:  # noqa: BLE001, warmup must not block voice
        print(f"Warmup failed, first reply may be slow: {error}")


app = FastAPI(title="tsuki-qwen-tts-faster-service")


class ConfigureRequest(BaseModel):
    mode: str
    reference_path: str = ""
    reference_text: str = ""
    model_path: str = ""


class SynthesizeRequest(BaseModel):
    text: str
    language: str = ""
    voice_id: str = ""




def language_name(code: str) -> str:
    if not code:
        return DEFAULT_LANGUAGE

    return LANGUAGE_NAMES.get(code.split("-")[0].lower(), DEFAULT_LANGUAGE)


def health_body():
    return {
        "status": state["status"],
        "model": state["model_id"],
        "device": device,
        "mode": state["mode"],
        "model_path": state["model_path"] or None,
        "attention": state["attention"],
        "temperature": TEMPERATURE,
        "top_p": TOP_P,
        "implementation": "faster-qwen3-tts",
        "parent_pid": PARENT_PID,
        "watch_pid": WATCH_PID,
    }


@app.get("/health")
def health():
    return health_body()


@app.post("/configure")
def configure_endpoint(request: ConfigureRequest):
    if request.mode not in ("default", "clone"):
        return JSONResponse(status_code=400, content={"error": f"unknown mode: {request.mode}"})

    with lock:
        try:
            configure(request.mode, request.reference_path, request.reference_text, request.model_path)
        except ValueError as error:
            state["status"] = "unconfigured" if state["model"] is None else "ok"
            return JSONResponse(status_code=400, content={"error": str(error)})
        except Exception as error:  # noqa: BLE001, report load failure, never stick in loading
            print(f"Configure failed: {error}")
            traceback.print_exc()
            unload()
            state["status"] = "unconfigured"
            state["mode"] = None
            state["model_id"] = None
            state["model_path"] = ""

            return JSONResponse(status_code=500, content={"error": f"model load failed: {error}"})

    return health_body()


@app.post("/synthesize")
def synthesize(request: SynthesizeRequest):
    text = request.text.strip()

    if not text:
        return JSONResponse(status_code=400, content={"error": "empty text"})

    language = language_name(request.language)
    started = time.time()

    with lock:
        if state["status"] != "ok" or state["model"] is None:
            return JSONResponse(
                status_code=409,
                content={"error": "service is not configured yet; the engine configures it at startup"},
            )

        wavs, sample_rate = generate(text, language, request.voice_id)

    buffer = io.BytesIO()
    sf.write(buffer, wavs[0], sample_rate, format="WAV")

    seconds = len(wavs[0]) / sample_rate
    elapsed = time.time() - started
    print(f"Synthesized {seconds:.2f}s in {elapsed:.2f}s: {text[:60]}")

    return Response(content=buffer.getvalue(), media_type="audio/wav")



if __name__ == "__main__":
    # ? Standalone clone testing only. With no env reference the
    # ? service waits unconfigured and the engine decides the mode.
    if ENV_REFERENCE_PATH:
        with lock:
            configure("clone", ENV_REFERENCE_PATH, ENV_REFERENCE_TEXT, allow_override=True)
    else:
        print("Waiting for the engine to configure the voice (POST /configure).")

    uvicorn.run(app, host=HOST, port=PORT)
