// Assistant window helpers: plain data in, strings out (no Foundry globals).

/** Search words for each quick button (the bot holds the full prompt templates). */
export const QUICK_HINTS = {
  npc: 'what would they say or do right now',
  here: 'what is here, what could the party find or notice',
  next: 'what could happen next',
  name: 'suggest a fitting name',
};

/**
 * The story-search query for an ask: the typed question, or for a quick button the
 * template words plus the target token, its actor and the scene (never the bare key).
 */
export function quickQuery({ question = '', quick, target, actorName, sceneName } = {}) {
  const typed = String(question ?? '').trim();
  const hint = quick ? QUICK_HINTS[quick] : '';
  if (quick && !hint) return typed;
  const names = [...new Set([target, actorName].map((s) => String(s ?? '').trim()).filter(Boolean))];
  return [typed, hint, ...names, sceneName]
    .map((s) => String(s ?? '').trim())
    .filter(Boolean)
    .join(' ');
}

/** A key for what the status bar shows; re-render only when it changes. */
export function statusKey({ status, error, channels, channel } = {}) {
  return JSON.stringify([
    error ?? null,
    status
      ? [status.listening, status.channel?.id, status.channel?.name, status.people, status.stt?.ok, status.lines ?? []]
      : null,
    (channels ?? []).map((c) => [c.id, c.name, c.members]),
    channel ?? '',
  ]);
}
