import { getSetting } from './settings.js';

const SAVES = ['fortitude', 'reflex', 'will'];

function absoluteUrl(path) {
  if (!path) return null;
  try {
    return new URL(path, window.location.origin).href;
  } catch {
    return null;
  }
}

/** The PC a mapping row points at: explicit override, else the user's assigned character. */
export function mappedActor(row) {
  const actor = row.actorId ? game.actors.get(row.actorId) : game.users.get(row.foundryUserId)?.character;
  return actor?.type === 'character' ? actor : null;
}

async function formula(fn) {
  try {
    const roll = await fn?.({ getFormula: true });
    return roll ? String(roll) : '';
  } catch (err) {
    console.warn('pf2e-discord-roller | could not read damage formula', err);
    return '';
  }
}

async function strikesOf(actor) {
  const actions = (actor.system.actions ?? []).filter((a) => a.type === 'strike' && a.visible !== false);
  const out = [];
  for (const action of actions) {
    const base = action.totalModifier ?? action.variants?.[0]?.modifier ?? 0;
    const attack = (action.variants ?? [{}]).map((v) => base + (v?.penalty ?? 0));
    out.push({
      slug: action.slug ?? action.item?.slug ?? action.label,
      label: action.label,
      attack,
      damage: await formula(action.damage),
      critDamage: await formula(action.critical),
    });
  }
  // Slugs must be unique for autocomplete; suffix duplicates (e.g. thrown vs melee copies).
  const seen = new Map();
  for (const s of out) {
    const n = seen.get(s.slug) ?? 0;
    seen.set(s.slug, n + 1);
    if (n) s.slug = `${s.slug}-${n + 1}`;
  }
  return out;
}

function spellcastingOf(actor) {
  return (actor.itemTypes?.spellcastingEntry ?? [])
    .map((entry) => entry.statistic && { name: entry.name, attack: entry.statistic.check?.mod ?? entry.statistic.mod, dc: entry.statistic.dc?.value })
    .filter((e) => e && Number.isFinite(e.attack) && Number.isFinite(e.dc));
}

async function actorSnapshot(actor, discordId) {
  const skills = {};
  for (const [slug, stat] of Object.entries(actor.skills ?? {})) {
    skills[slug] = { label: stat.label, mod: stat.mod, rank: stat.rank ?? 0 };
  }
  const saves = {};
  for (const key of SAVES) {
    const save = actor.saves?.[key];
    if (save) saves[key] = { label: save.label, mod: save.mod };
  }
  return {
    actorId: actor.id,
    name: actor.name,
    img: absoluteUrl(actor.img),
    level: actor.level,
    ownerDiscordId: discordId,
    perception: { label: actor.perception?.label ?? game.i18n.localize('PF2E.PerceptionLabel'), mod: actor.perception?.mod ?? 0 },
    saves,
    skills,
    classDC: actor.classDC?.dc?.value ?? null,
    spellcasting: spellcastingOf(actor),
    strikes: await strikesOf(actor),
  };
}

/** Build the full snapshot envelope the bot expects. */
export async function buildSnapshot() {
  const mappings = (getSetting('mappings') ?? []).filter((m) => String(m.discordId ?? '').trim());
  const actors = [];
  for (const row of mappings) {
    const actor = mappedActor(row);
    if (actor) actors.push(await actorSnapshot(actor, String(row.discordId).trim()));
  }
  return {
    worldId: game.world.id,
    worldTitle: game.world.title,
    syncedAt: new Date().toISOString(),
    mappings: mappings.map(({ discordId, foundryUserId, actorId }) => ({ discordId: String(discordId).trim(), foundryUserId, actorId: actorId || null })),
    actors,
  };
}

/** Actor ids of all currently mapped PCs. */
export function mappedActorIds() {
  return new Set((getSetting('mappings') ?? []).filter((m) => String(m.discordId ?? '').trim()).map(mappedActor).filter(Boolean).map((a) => a.id));
}
