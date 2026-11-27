import { getSetting } from './settings.js';

export class BotError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/** Call the bot's HTTP API with the GM's configured URL and token. */
export async function botRequest(method, path, body) {
  const base = String(getSetting('botUrl') ?? '').trim().replace(/\/+$/, '');
  const token = String(getSetting('botToken') ?? '').trim();
  if (!base || !token) throw new BotError(game.i18n.localize('DISCORD_ROLLER.Errors.NotConfigured'), 0);
  let res;
  try {
    res = await fetch(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    throw new BotError(game.i18n.format('DISCORD_ROLLER.Errors.Unreachable', { url: base }), 0);
  }
  if (res.status === 401) throw new BotError(game.i18n.localize('DISCORD_ROLLER.Errors.TokenRejected'), 401);
  if (!res.ok) throw new BotError(game.i18n.format('DISCORD_ROLLER.Errors.Http', { status: res.status }), res.status);
  return res.json();
}

const notified = new Set();
/** Show a GM warning at most once per session per message. */
export function notifyOnce(message) {
  if (notified.has(message)) return;
  notified.add(message);
  ui.notifications.warn(`Discord Roller: ${message}`);
}
