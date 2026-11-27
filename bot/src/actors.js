const SAVES = ['fortitude', 'reflex', 'will'];

/**
 * Find which PC a Discord user may roll as.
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

export function getStat(actor, key) {
  if (!actor || !key) return null;
  let stat;
  if (key === 'perception') stat = actor.perception;
  else if (SAVES.includes(key)) stat = actor.saves?.[key];
  else stat = actor.skills?.[key];
  return stat ? { key, label: stat.label, mod: stat.mod } : null;
}

export function listStats(actor) {
  const out = [];
  if (actor.perception) out.push({ key: 'perception', label: actor.perception.label });
  for (const k of SAVES) if (actor.saves?.[k]) out.push({ key: k, label: actor.saves[k].label });
  for (const [k, s] of Object.entries(actor.skills ?? {})) out.push({ key: k, label: s.label });
  return out;
}

export function snapshotAgeDays(snapshot, now = Date.now()) {
  if (!snapshot?.syncedAt) return null;
  return Math.floor((now - Date.parse(snapshot.syncedAt)) / 86400000);
}
