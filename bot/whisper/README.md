# Local Whisper transcriber (optional)

A small OpenAI-compatible speech-to-text server for the live GM assistant, built on
[faster-whisper](https://github.com/SYSTRAN/faster-whisper). Use it if you do not want to send
audio to a cloud transcriber. The bot calls `POST /v1/audio/transcriptions` (multipart: `file` WAV,
`model`, optional `language`) and reads `{ "text": "..." }`. `GET /health` reports readiness.
The server never logs transcript text or audio, only clip lengths and timings.

Point the bot at it in `bot/.env`:

```
ASSISTANT_STT_URL=http://127.0.0.1:8790
```

## Windows (NVIDIA GPU)

Python 3.10 to 3.12:

```
cd bot\whisper
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
.venv\Scripts\python server.py --model large-v3-turbo --lang he
```

The first start downloads the model (about 1.5 GB). Wait for `listening on 127.0.0.1:8790`.
Omit `--lang` to detect the language per clip. Fixing the language is more accurate when the table mostly speaks one language (detection on short clips can guess wrong).

**Hebrew tables:** use ivrit-ai's Hebrew-trained model, same speed, much better Hebrew:

```
.venv\Scripts\python server.py --model ivrit-ai/whisper-large-v3-turbo-ct2 --lang he
```

When the GM presses Listen, the Foundry window sends campaign names (PCs, tokens, scenes, NPCs, journal titles); the server uses them as hotwords so names come out spelled right.

## Docker (NVIDIA GPU)

```
cd bot/whisper
docker build -t squire-whisper .
docker run --gpus all -p 127.0.0.1:8790:8790 squire-whisper
```

Add `-v whisper-cache:/root/.cache/huggingface` to keep the downloaded model between runs.

## CPU fallback

```
.venv\Scripts\python server.py --device cpu --model small
```

## Flags

| Flag | Default | Meaning |
| --- | --- | --- |
| `--model` | `large-v3-turbo` | faster-whisper model name |
| `--host` | `127.0.0.1` | bind address (the Docker image uses `0.0.0.0`) |
| `--port` | `8790` | port |
| `--device` | `cuda` | `cuda` or `cpu` |
| `--lang` | detect | default language, e.g. `he`, `en` |

There is no authentication. Keep it bound to localhost or a private network.
