import { skillActionRollables } from './skill-actions.js';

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
  return rollablesOf(actor).find((r) => r.key === key) ?? null;
}

/** A dying PC's recovery check: flat check against DC 10 + dying (PF2e). */
function recoveryRollable(actor) {
  const dying = Number(actor?.dying) || 0;
  if (dying <= 0) return null;
  return {
    key: 'recovery',
    label: `Recovery Check (Dying ${dying})`,
    group: 'Other',
    dice: 'd20',
    mod: 0,
    rule: 'pf2e-degrees',
    modes: [],
    dc: 10 + dying,
    recovery: { dying, max: Number(actor.dyingMax) || 4 },
  };
}

/** The actor's synced rolls plus derived ones: PF2e skill actions, recovery check while dying. */
export function rollablesOf(actor) {
  const base = actor?.rollables ?? [];
  const extra = recoveryRollable(actor);
  const synced = new Set(base.map((r) => r.key));
  const actions = skillActionRollables(base, actor).filter((r) => !synced.has(r.key));
  return [...base, ...actions, ...(extra ? [extra] : [])];
}

const cap100 = (s) => (s.length > 100 ? `${s.slice(0, 99)}…` : s);

/** Autocomplete choices: { key, name: "Group: Label" } (Discord limits names to 100 chars). */
export function listRollables(actor) {
  return rollablesOf(actor).filter((r) => String(r.key).length <= 100).map((r) => ({ key: r.key, name: cap100(`${r.group}: ${r.label}`) }));
}

/**
 * Discord shows at most `max` autocomplete choices. With nothing typed yet, take them round-robin from
 * each group ("Skill: …", "Skill Action: …") so every kind of roll shows up, keeping the list's order.
 */
export function previewChoices(choices, max = 25) {
  if (choices.length <= max) return choices;
  const groupOf = (c) => String(c.name).split(': ')[0];
  const groups = new Map();
  for (const c of choices) {
    if (!groups.has(groupOf(c))) groups.set(groupOf(c), []);
    groups.get(groupOf(c)).push(c);
  }
  const picked = new Set();
  for (let round = 0; picked.size < max; round++) {
    let any = false;
    for (const list of groups.values()) {
      if (round < list.length && picked.size < max) {
        picked.add(list[round]);
        any = true;
      }
    }
    if (!any) break;
  }
  return choices.filter((c) => picked.has(c));
}

export function snapshotAgeDays(snapshot, now = Date.now()) {
  if (!snapshot?.syncedAt) return null;
  return Math.floor((now - Date.parse(snapshot.syncedAt)) / 86400000);
}
