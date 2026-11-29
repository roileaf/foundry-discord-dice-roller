import { pf2eRollables, extraDamage, situationLabel, pf2eTarget, critSpecText, actionFeats } from './pf2e-build.js';

/**
 * Creatures on the active scene that attacks can target: NPC tokens with their AC (which already
 * includes off-guard's −2), whether they're off-guard by condition, and their weaknesses.
 */
export async function targets(scene = game.scenes.active) {
  const out = [];
  for (const token of scene?.tokens ?? []) {
    const actor = token.actor;
    if (!actor || actor.type !== 'npc') continue;
    // The creature's own rolls, so the GM can roll for it from Discord.
    let creatureRolls = [];
    try {
      creatureRolls = await rollables(actor);
    } catch (err) {
      console.warn(`discord-roller | could not read rolls for ${token.name}`, err);
    }
    const t = pf2eTarget({
      tokenId: token.id,
      sceneId: scene.id,
      name: token.name,
      img: token.texture?.src ? new URL(token.texture.src, window.location.origin).href : null,
      ac: actor.attributes?.ac?.value,
      offGuard: !!actor.hasCondition?.('off-guard'),
      weaknesses: actor.attributes?.weaknesses ?? [],
    });
    if (t) out.push({ ...t, rollables: creatureRolls });
  }
  return out;
}

// PF2e and SF2e share the same engine and data model.
export const pcTypes = ['character'];

const SAVES = ['fortitude', 'reflex', 'will'];

// Situations that commonly add damage (Sneak Attack, Precision edge, …). PF2e decides what applies.
const OFF_GUARD = 'target:condition:off-guard';
const HUNTED_PREY = 'hunted-prey';
const HUNTED_PREY_MARK = 'target:mark:hunted-prey';
const SITUATIONS = [
  { kind: 'off-guard', options: [OFF_GUARD] },
  { kind: 'hunted-prey', options: [HUNTED_PREY, HUNTED_PREY_MARK] },
  { kind: 'both', options: [OFF_GUARD, HUNTED_PREY, HUNTED_PREY_MARK] },
];

/**
 * Critical specialization notes for a Strike, per situation: "always", "off-guard" target, or
 * "hunted-prey". PF2e grants them through rule elements gated on the weapon and the situation.
 */
function critSpecsOf(actor, action) {
  const fns = actor.synthetics?.criticalSpecializations?.standard ?? [];
  if (!fns.length || !action.item) return [];
  let base = [];
  try {
    base = [...actor.getRollOptions(['all', 'attack-roll', 'strike-damage']), ...(action.item.getRollOptions?.('item') ?? [])];
  } catch {
    return [];
  }
  const cases = [
    { when: 'always', extra: [] },
    { when: 'off-guard', extra: [OFF_GUARD] },
    { when: 'hunted-prey', extra: ['target:mark:hunted-prey', HUNTED_PREY] },
  ];
  const out = [];
  const seen = new Set();
  for (const c of cases) {
    const options = new Set([...base, ...c.extra]);
    for (const fn of fns) {
      let notes = null;
      try {
        notes = fn(action.item, options);
      } catch {
        notes = null;
      }
      for (const note of [notes].flat().filter(Boolean)) {
        const text = critSpecText(game.i18n.localize(note.text ?? ''));
        if (!text || seen.has(text)) continue;
        seen.add(text);
        out.push({ when: c.when, text });
      }
    }
  }
  return out;
}

/** Names of the actor's items whose damage rules depend on one of these roll options (e.g. "Sneak Attack"). */
function damageSources(actor, options) {
  const names = new Set();
  for (const item of actor.items) {
    for (const r of item.system.rules ?? []) {
      if (!['DamageDice', 'FlatModifier', 'AdjustModifier'].includes(r.key)) continue;
      const pred = JSON.stringify(r.predicate ?? []);
      if (options.some((o) => pred.includes(`"${o}"`))) names.add(item.name);
    }
  }
  return [...names];
}

/** Damage formulas for each situation that changes the Strike's damage. */
async function damageVariantsOf(actor, action, normal, critical) {
  const out = [];
  const seen = new Set([`${normal}|${critical}`]);
  for (const s of SITUATIONS) {
    const n = await formula(action.damage, s.options);
    const c = await formula(action.critical, s.options);
    const sig = `${n}|${c}`;
    if (!n || seen.has(sig)) continue;
    seen.add(sig);
    const extra = extraDamage(normal, n);
    // Only the critical damage changes (e.g. a knife's bleed): that's critical specialization.
    const sources = extra ? damageSources(actor, s.options) : ['critical specialization'];
    out.push({ kind: s.kind, label: situationLabel(s.kind, sources, extra), normal: n, critical: c });
  }
  return out;
}

async function formula(fn, options = []) {
  try {
    const roll = await fn?.({ getFormula: true, options });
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
    const damage = await formula(action.damage);
    const critDamage = await formula(action.critical);
    out.push({
      slug,
      label: action.label,
      attack: (action.variants ?? [{}]).map((v) => base + (v?.penalty ?? 0)),
      agile: !!action.item?.traits?.has?.('agile'),
      damage,
      critDamage,
      damageVariants: damage ? await damageVariantsOf(actor, action, damage, critDamage) : [],
      critSpec: critSpecsOf(actor, action),
    });
  }
  return out;
}

function spellcastingOf(actor) {
  return (actor.itemTypes?.spellcastingEntry ?? [])
    .map((entry) => entry.statistic && { id: entry.id, name: entry.name, attack: entry.statistic.check?.mod ?? entry.statistic.mod, dc: entry.statistic.dc?.value })
    .filter((e) => e && Number.isFinite(e.attack) && Number.isFinite(e.dc));
}

const SAVE_STATS = new Set(SAVES);

/** The spell's save (reflex/fortitude/will, basic?) and its caster's DC, or null. */
function spellSaveOf(spell) {
  const save = spell.system?.defense?.save;
  if (!save || !SAVE_STATS.has(save.statistic)) return null;
  const dc = spell.spellcasting?.statistic?.dc?.value;
  return Number.isFinite(dc) ? { stat: save.statistic, basic: !!save.basic, dc } : null;
}

/** Spells that deal damage or need a save, with their base damage formula (no heightening). */
async function damageSpellsOf(actor) {
  const out = [];
  for (const spell of actor.itemTypes?.spell ?? []) {
    if (spell.isRitual) continue;
    const save = spellSaveOf(spell);
    const hasDamage = Object.keys(spell.system?.damage ?? {}).length > 0;
    if (!hasDamage && !save) continue;
    let text = '';
    if (hasDamage) {
      try {
        const dmg = await spell.getDamage?.();
        text = dmg?.template?.damage?.roll?.formula ?? dmg?.roll?.formula ?? (dmg?.roll ? String(dmg.roll) : '');
      } catch (err) {
        console.warn(`discord-roller | could not read damage for spell ${spell.name}`, err);
      }
    }
    if (text || save) out.push({ id: spell.id, name: spell.name, damage: text, ...(save ? { save, description: spell.system?.description?.value ?? '' } : {}) });
  }
  return out;
}

/**
 * Extra per-character data for the bot: Hero Points (reroll button), AC and spell/class DC (when a
 * creature rolls against this PC), and the dying value (recovery checks).
 */
export function actorExtras(actor) {
  const out = {};
  const hp = actor.system?.resources?.heroPoints;
  if (hp) out.heroPoints = { value: Number(hp.value) || 0, max: Number(hp.max) || 0 };
  const ac = actor.attributes?.ac?.value;
  if (Number.isFinite(ac)) out.ac = ac;
  const dcs = spellcastingOf(actor).map((e) => e.dc);
  const classDC = actor.classDC?.dc?.value;
  if (Number.isFinite(classDC)) dcs.push(classDC);
  if (dcs.length) out.defenseDC = Math.max(...dcs);
  out.dying = Number(actor.attributes?.dying?.value ?? actor.system?.attributes?.dying?.value ?? 0) || 0;
  out.dyingMax = Number(actor.attributes?.dying?.max ?? actor.system?.attributes?.dying?.max ?? 4) || 4;
  out.feats = actionFeats(actor.items.filter((i) => i.type === 'feat').map((i) => i.slug));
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
    level: actor.level,
    exploitVulnerability: actor.items.some((i) => i.slug === 'exploit-vulnerability'),
    spellcasting: spellcastingOf(actor),
    classDC: actor.classDC?.dc?.value ?? null,
    damageSpells: await damageSpellsOf(actor),
  });
}
