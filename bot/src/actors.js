/**
 * Find which PC a Discord user may roll as within one world's snapshot.
 * GMs may pass pcActorId to roll as any synced PC.
 */
export function resolveActor(snapshot, discordId, { gmIds, pcActorId } = {}) {
  if (!snapshot) return { error: 'no-snapshot' };
  const actors = snapshot.actors ?? [];
  if (pcActorId) {
    if (!gmIds?.has(discordId)) return { error: 'not-gm' };
    const actor = actors.find((a) => a.actorId === pcActorId);
    return actor ? { actor } : { error: 'unknown-pc' };
  }
  const actor = actors.find((a) => a.ownerDiscordId === discordId);
  return actor ? { actor } : { error: 'not-linked' };
}

export function findRollable(actor, key) {
  return (actor?.rollables ?? []).find((r) => r.key === key) ?? null;
}

/** Autocomplete choices: { key, name: "Group: Label" }. */
export function listRollables(actor) {
  return (actor?.rollables ?? []).map((r) => ({ key: r.key, name: `${r.group}: ${r.label}` }));
}

export function snapshotAgeDays(snapshot, now = Date.now()) {
  if (!snapshot?.syncedAt) return null;
  return Math.floor((now - Date.parse(snapshot.syncedAt)) / 86400000);
}
