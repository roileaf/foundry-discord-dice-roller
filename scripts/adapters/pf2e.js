import { pf2eRollables } from './pf2e-build.js';

// PF2e and SF2e share the same engine and data model.
export const pcTypes = ['character'];

const SAVES = ['fortitude', 'reflex', 'will'];

async function formula(fn) {
  try {
    const roll = await fn?.({ getFormula: true });
    return roll ? String(roll) : '';
  } catch (err) {
    console.warn('discord-roller | could not read damage formula', err);
    return '';
  }
}

async function strikesOf(actor) {
  const actions = (actor.system.actions ?? []).filter((a) => a.type === 'strike' && a.visible !== false);
  const out = [];
  const seen = new Map();
  for (const action of actions) {
    const base = action.totalModifier ?? 0;
    let slug = action.slug ?? action.item?.slug ?? action.label;
    const n = seen.get(slug) ?? 0;
    seen.set(slug, n + 1);
    if (n) slug = `${slug}-${n + 1}`;
    out.push({
      slug,
      label: action.label,
      attack: (action.variants ?? [{}]).map((v) => base + (v?.penalty ?? 0)),
      agile: !!action.item?.traits?.has?.('agile'),
      damage: await formula(action.damage),
      critDamage: await formula(action.critical),
    });
  }
  return out;
}

function spellcastingOf(actor) {
  return (actor.itemTypes?.spellcastingEntry ?? [])
    .map((entry) => entry.statistic && { id: entry.id, name: entry.name, attack: entry.statistic.check?.mod ?? entry.statistic.mod, dc: entry.statistic.dc?.value })
    .filter((e) => e && Number.isFinite(e.attack) && Number.isFinite(e.dc));
}

/** Spells that deal damage, with their base damage formula (no heightening). */
async function damageSpellsOf(actor) {
  const out = [];
  for (const spell of actor.itemTypes?.spell ?? []) {
    if (spell.isRitual || !Object.keys(spell.system?.damage ?? {}).length) continue;
    try {
      const dmg = await spell.getDamage?.();
      const text = dmg?.template?.damage?.roll?.formula ?? dmg?.roll?.formula ?? (dmg?.roll ? String(dmg.roll) : '');
      if (text) out.push({ id: spell.id, name: spell.name, damage: text });
    } catch (err) {
      console.warn(`discord-roller | could not read damage for spell ${spell.name}`, err);
    }
  }
  return out;
}

/** Ranger Hunter's Edge that changes MAP against hunted prey. */
function hunterEdgeOf(actor) {
  const slugs = new Set(actor.items.map((i) => i.slug));
  if (!slugs.has('flurry')) return null;
  return slugs.has('masterful-hunter') ? 'flurry-masterful' : 'flurry';
}

export async function rollables(actor) {
  const skills = {};
  for (const [slug, stat] of Object.entries(actor.skills ?? {})) skills[slug] = { label: stat.label, mod: stat.mod };
  const saves = {};
  for (const key of SAVES) {
    const save = actor.saves?.[key];
    if (save) saves[key] = { label: save.label, mod: save.mod };
  }
  return pf2eRollables({
    perception: actor.perception ? { label: actor.perception.label ?? 'Perception', mod: actor.perception.mod } : null,
    saves,
    skills,
    strikes: await strikesOf(actor),
    hunterEdge: hunterEdgeOf(actor),
    spellcasting: spellcastingOf(actor),
    classDC: actor.classDC?.dc?.value ?? null,
    damageSpells: await damageSpellsOf(actor),
  });
}
