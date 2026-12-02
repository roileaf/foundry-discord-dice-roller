import { getSetting } from './settings.js';

export class BotError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/** Sends one request with the GM's configured URL and token; throws BotError on auth or HTTP failure. */
async function send(method, path, body, signal) {
  const base = String(getSetting('botUrl') ?? '').trim().replace(/\/+$/, '');
  const token = String(getSetting('botToken') ?? '').trim();
  if (!base || !token) throw new BotError(game.i18n.localize('SQUIRE.Errors.NotConfigured'), 0);
  let res;
  try {
    res = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new BotError(game.i18n.format('SQUIRE.Errors.Unreachable', { url: base }), 0);
  }
  if (res.status === 401) throw new BotError(game.i18n.localize('SQUIRE.Errors.TokenRejected'), 401);
  if (!res.ok) {
    // The bot answers errors as JSON { error }; fall back to the generic message.
    let error = null;
    try {
      error = (await res.json())?.error ?? null;
    } catch {
      // not JSON
    }
    throw new BotError(typeof error === 'string' && error ? error : game.i18n.format('SQUIRE.Errors.Http', { status: res.status }), res.status);
  }
  return res;
}

/** Call the bot's HTTP API with the GM's configured URL and token. */
export async function botRequest(method, path, body) {
  const res = await send(method, path, body);
  return res.json();
}

/** POST to a streaming bot route; calls onChunk(text) as the reply arrives. Abort with signal. */
export async function botStream(path, body, { onChunk, onResponse, signal } = {}) {
  const res = await send('POST', path, body, signal);
  onResponse?.(res);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const text = decoder.decode(value, { stream: true });
      if (text) onChunk?.(text);
    }
    const rest = decoder.decode();
    if (rest) onChunk?.(rest);
  } finally {
    reader.releaseLock?.();
  }
}

const notified = new Set();
/** Show a GM warning at most once per session per message. */
export function notifyOnce(message) {
  if (notified.has(message)) return;
  notified.add(message);
  ui.notifications.warn(`Squire: ${message}`);
}
