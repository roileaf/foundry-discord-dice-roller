# Optional local Whisper transcriber for the Squire live assistant.
# OpenAI-compatible: POST /v1/audio/transcriptions (multipart: file=WAV, model ignored, optional language) -> {"text": "..."}
# GET /health -> {"ok": true, "model": "..."}
# Never logs transcript text or audio.
import argparse
import io
import json
import os
import site
import sys
import time
import wave
from email.parser import BytesParser
from email.policy import HTTP
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Lock

# The CUDA libraries come from the nvidia-* pip packages; Windows needs their folders on the DLL path.
if os.name == "nt":
    for base in site.getsitepackages():
        for sub in ("nvidia/cublas/bin", "nvidia/cudnn/bin"):
            p = os.path.join(base, sub)
            if os.path.isdir(p):
                os.add_dll_directory(p)
                os.environ["PATH"] = p + os.pathsep + os.environ["PATH"]

import numpy as np
from faster_whisper import WhisperModel

MAX_BODY = 25 * 1024 * 1024


def parse_args():
    ap = argparse.ArgumentParser(description="Local Whisper transcriber (OpenAI-compatible)")
    ap.add_argument("--model", default="large-v3-turbo")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8790)
    ap.add_argument("--device", default="cuda", choices=["cuda", "cpu"])
    ap.add_argument("--lang", default=None, help="default language, e.g. he or en (default: detect per clip)")
    return ap.parse_args()


def parse_multipart(content_type, body):
    """Return {name: (filename, bytes)} using the stdlib email parser."""
    header = b"Content-Type: " + content_type.encode("latin-1") + b"\r\nMIME-Version: 1.0\r\n\r\n"
    msg = BytesParser(policy=HTTP).parsebytes(header + body)
    fields = {}
    if not msg.is_multipart():
        return fields
    for part in msg.iter_parts():
        name = part.get_param("name", header="content-disposition")
        if name:
            fields[name] = (part.get_filename(), part.get_payload(decode=True) or b"")
    return fields


def wav_to_float(data):
    """Decode a PCM16 WAV to 16 kHz mono float32."""
    with wave.open(io.BytesIO(data), "rb") as w:
        if w.getsampwidth() != 2:
            raise ValueError("only 16-bit PCM WAV is supported")
        channels, rate = w.getnchannels(), w.getframerate()
        raw = w.readframes(w.getnframes())
    pcm = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    if channels > 1:
        pcm = pcm[: len(pcm) - len(pcm) % channels].reshape(-1, channels).mean(axis=1)
    if rate != 16000 and len(pcm):
        n = int(len(pcm) * 16000 / rate)
        pcm = np.interp(np.linspace(0, len(pcm) - 1, n), np.arange(len(pcm)), pcm).astype(np.float32)
    return pcm


def main():
    args = parse_args()
    t0 = time.time()
    compute = "float16" if args.device == "cuda" else "int8"
    model = WhisperModel(args.model, device=args.device, compute_type=compute)
    print(f"model {args.model} ({args.device}) loaded in {time.time() - t0:.1f} s", flush=True)
    # Warm up so the first real clip is fast.
    # transcribe() is lazy: consume the generator, and run the VAD path too.
    warm, _ = model.transcribe(np.zeros(16000, dtype=np.float32), language=args.lang or "en", vad_filter=True, beam_size=1)
    list(warm)
    infer_lock = Lock()

    class Handler(BaseHTTPRequestHandler):
        def _json(self, status, obj):
            body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("content-type", "application/json; charset=utf-8")
            self.send_header("content-length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if self.path == "/health":
                self._json(200, {"ok": True, "model": args.model})
            else:
                self._json(404, {"error": "not found"})

        def do_POST(self):
            if self.path != "/v1/audio/transcriptions":
                self._json(404, {"error": "not found"})
                return
            try:
                length = int(self.headers.get("content-length", 0))
                if length <= 0 or length > MAX_BODY:
                    self._json(413 if length > MAX_BODY else 400, {"error": "bad body size"})
                    return
                fields = parse_multipart(self.headers.get("content-type", ""), self.rfile.read(length))
                if "file" not in fields:
                    self._json(400, {"error": "missing file"})
                    return
                audio = wav_to_float(fields["file"][1])
                lang = fields.get("language", (None, b""))[1].decode("utf-8", "ignore").strip() or args.lang
                # Campaign names to bias recognition towards (OpenAI's `prompt` field), capped.
                hotwords = fields.get("prompt", (None, b""))[1].decode("utf-8", "ignore").strip()[:600] or None
                started = time.time()
                with infer_lock:
                    segments, _info = model.transcribe(
                        audio,
                        language=lang,
                        beam_size=1,
                        vad_filter=True,
                        condition_on_previous_text=False,
                        without_timestamps=True,
                        hotwords=hotwords,
                    )
                    text = " ".join(s.text.strip() for s in segments).strip()
                # Counts and timings only, never text.
                print(f"clip {len(audio) / 16000:.1f}s -> {len(text)} chars in {(time.time() - started) * 1000:.0f} ms", flush=True)
                self._json(200, {"text": text})
            except (ValueError, wave.Error, EOFError):
                self._json(400, {"error": "invalid request"})
            except Exception as err:  # never leak content; report the type only
                print(f"transcribe error: {type(err).__name__}", file=sys.stderr, flush=True)
                self._json(500, {"error": "transcription failed"})

        def log_message(self, *a):
            pass

    print(f"listening on {args.host}:{args.port}", flush=True)
    ThreadingHTTPServer((args.host, args.port), Handler).serve_forever()


if __name__ == "__main__":
    main()
