import { wav16k } from './audio.js';

// OpenAI-compatible transcription client. Never throws; failures are counted.
// lastError carries only a short reason (status code or error name), never audio or text.
export function createTranscriber({ url, key, model, language, fetch = globalThis.fetch, timeoutMs = 20000 }) {
  const endpoint = `${String(url).replace(/\/+$/, '')}/v1/audio/transcriptions`;
  const state = { ok: true, dropped: 0, lastError: null, lastMs: 0 };

  function fail(reason) {
    state.ok = false;
    state.dropped += 1;
    state.lastError = reason;
  }

  async function transcribe(pcm16k, { prompt } = {}) {
    const started = Date.now();
    try {
      const form = new FormData();
      form.append('file', new Blob([wav16k(pcm16k)], { type: 'audio/wav' }), 'clip.wav');
      form.append('model', model || 'whisper-1');
      form.append('response_format', 'json');
      if (language) form.append('language', language);
      // Names the transcriber should know (OpenAI-compatible `prompt`; the local server uses them as hotwords).
      if (prompt) form.append('prompt', prompt);
      const headers = {};
      if (key) headers.authorization = `Bearer ${key}`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: form,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        fail(`transcriber HTTP ${res.status}`);
        return null;
      }
      const data = await res.json();
      state.ok = true;
      state.lastError = null;
      const text = typeof data?.text === 'string' ? data.text.trim() : '';
      return text || null;
    } catch (err) {
      const name = err?.name === 'TimeoutError' || err?.name === 'AbortError' ? 'timeout' : (err?.name || 'Error');
      fail(`transcriber request failed (${name})`);
      return null;
    } finally {
      state.lastMs = Date.now() - started;
    }
  }

  return {
    transcribe,
    status: () => ({ ok: state.ok, dropped: state.dropped, lastError: state.lastError, lastMs: state.lastMs }),
  };
}
