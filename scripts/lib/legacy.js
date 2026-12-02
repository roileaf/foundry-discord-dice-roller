// The module was renamed twice: pf2e-discord-roller → discord-roller → squire. Settings and chat-message flags
// saved under an older id are still read, newest older id first.

export const LEGACY_IDS = ['discord-roller', 'pf2e-discord-roller'];

/** The first stored value of `key` under an older id, as { id, value }, or null. `get(fullKey)` returns the raw value. */
export function firstLegacy(get, key, ids = LEGACY_IDS) {
  for (const id of ids) {
    const value = get(`${id}.${key}`);
    if (value !== undefined && value !== null) return { id, value };
  }
  return null;
}

/** A chat message's flags for this module, under the current id or an older one. */
export function moduleFlags(message, currentId, ids = LEGACY_IDS) {
  const flags = message?.flags;
  if (!flags) return null;
  for (const id of [currentId, ...ids]) if (flags[id]) return flags[id];
  return null;
}
