import { splitDamageText } from './damage-text.js';

const SAVES = ['fortitude', 'reflex', 'will'];
// Hunter's Edge: Flurry MAP vs hunted prey (2nd, 3rd+ attack), normal / agile.
const PREY_MAP = {
  flurry: { normal: [3, 6], agile: [2, 4] },
  'flurry-masterful': { normal: [2, 4], agile: [1, 2] },
};
const termsOf = (formula) =>
  String(formula ?? '')
    .replace(/\b[a-z]{2,}\b/gi, ' ') // damage-type words, not the "d" in "2d4"
    .split('+')
    .map((t) => t.replace(/\s+/g, ''))
    .filter(Boolean);

/** Terms a situation's damage adds over the normal damage, e.g. "1d4" (simple "a + b" formulas). */
export function extraDamage(base, variant) {
  const remaining = termsOf(base);
  const extra = [];
  for (const t of termsOf(variant)) {
    const at = remaining.indexOf(t);
    if (at >= 0) remaining.splice(at, 1);
    else extra.push(t);
  }
  return extra.join(' + ');
}

const SITUATION_NAMES = { 'off-guard': 'Target off-guard', 'hunted-prey': 'Hunted prey', both: 'Off-guard hunted prey' };

/** "Target off-guard: +1d4 Sneak Attack" */
export function situationLabel(kind, sources, extra) {
  const what = [extra ? `+${extra}` : '', sources.join(', ')].filter(Boolean).join(' ');
  return what ? `${SITUATION_NAMES[kind]}: ${what}` : SITUATION_NAMES[kind];
}

/** PF2e enriched note text → plain text ("[[/r 1d6[bleed]]]" → "1d6", "@UUID[…]{Prone}" → "Prone"). */
export function critSpecText(html) {
  return String(html ?? '')
    .replace(/\[\[\/r\s*([^\s[\]]+)(?:\[[^\]]*\])?[^\]]*\]\]/g, '$1')
    .replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, '$1')
    .replace(/@\w+\[[^\]]*\]/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:])/g, '$1')
    .trim();
}

/** A creature on the active scene that attacks can target (null if it has no AC). */
export function pf2eTarget({ tokenId, sceneId = null, name, img = null, ac, offGuard = false, weaknesses = [] }) {
  if (!Number.isFinite(ac)) return null;
  return { tokenId, sceneId, name, img, ac, offGuard: !!offGuard, weaknesses: weaknesses.map(({ type, value }) => ({ type, value })) };
}

const check = (key, label, group, mod) => ({ key, label, group, dice: 'd20', mod, rule: 'pf2e-degrees', modes: [] });
const info = (key, label, group, mod) => ({ key, label, group, dice: '', mod, rule: 'info', modes: [] });

/**
 * Pure: build rollables from the plain data pf2e.js extracts from a PF2e/SF2e character.
 * data: { perception, saves, skills, strikes, spellcasting, classDC, damageSpells }
 */
export function pf2eRollables(data) {
  const out = [];
  if (data.perception) out.push(check('perception', data.perception.label, 'Perception', data.perception.mod));
  for (const key of SAVES) {
    const s = data.saves?.[key];
    if (s) out.push(check(`save:${key}`, s.label, 'Save', s.mod));
  }
  for (const [slug, s] of Object.entries(data.skills ?? {})) out.push(check(`skill:${slug}`, s.label, 'Skill', s.mod));

  const prey = PREY_MAP[data.hunterEdge];
  for (const s of data.strikes ?? []) {
    const r = check(`strike:${s.slug}`, s.label, 'Attack', s.attack[0]);
    if (s.attack.length > 1) {
      r.variants = s.attack.slice(1).map((mod, i) => ({ label: `MAP ${i + 2}`, mod }));
      // Ranger Flurry edge: smaller MAP against the hunted prey (Foundry only applies it with the prey targeted).
      if (prey) {
        const [second, third] = s.agile ? prey.agile : prey.normal;
        r.variants.push({ label: 'MAP 2 vs prey', mod: s.attack[0] - second }, { label: 'MAP 3 vs prey', mod: s.attack[0] - third });
      }
    }
    if (s.damage) r.damage = { normal: s.damage, ...(s.critDamage ? { critical: s.critDamage } : {}) };
    const situations = [...(s.damageVariants ?? [])];
    // Thaumaturge Exploit Vulnerability (Personal Antithesis): the target gains weakness 2 + half level
    // to your attacks. Foundry applies it on the target; Discord has none, so offer it as a flat bonus.
    if (s.damage && data.exploitVulnerability) {
      const bonus = 2 + Math.floor((data.level ?? 0) / 2);
      situations.push({
        kind: 'antithesis',
        label: `Personal Antithesis (+${bonus})`,
        normal: `${s.damage} + ${bonus}`,
        critical: s.critDamage ? `${s.critDamage} + ${bonus}` : '',
      });
    }
    if (s.damage && situations.length) r.damageVariants = situations;
    if (s.critSpec?.length) r.critSpec = s.critSpec;
    out.push(r);
  }

  for (const e of data.spellcasting ?? []) {
    out.push(check(`spell:${e.id}`, `${e.name} Spell Attack`, 'Spell', e.attack));
    out.push(info(`spelldc:${e.id}`, `${e.name} Spell DC`, 'Spell', e.dc));
  }
  for (const sp of data.damageSpells ?? []) {
    // Spells with a save: the caster picks the creatures, the bot rolls their saves.
    if (sp.save?.stat && Number.isFinite(sp.save.dc)) {
      const stat = sp.save.stat[0].toUpperCase() + sp.save.stat.slice(1);
      out.push({
        key: `spellsave:${sp.id}`,
        label: `${sp.name} (${sp.save.basic ? `basic ${stat}` : stat}, DC ${sp.save.dc})`,
        group: 'Spell',
        dice: '',
        mod: 0,
        rule: 'spell-save',
        modes: [],
        save: { stat: sp.save.stat, basic: !!sp.save.basic, dc: sp.save.dc },
        ...(sp.damage ? { damage: { normal: sp.damage } } : {}),
      });
      continue;
    }
    const { formula, types } = splitDamageText(sp.damage);
    if (!formula) continue;
    out.push({ key: `spelldmg:${sp.id}`, label: `${sp.name} Damage${types.length ? ` (${types.join(', ')})` : ''}`, group: 'Spell', dice: formula, mod: 0, rule: 'damage', modes: [] });
  }
  if (Number.isFinite(data.classDC)) out.push(info('classdc', 'Class DC', 'Other', data.classDC));

  if (data.perception) out.push(check('initiative', 'Initiative (Perception)', 'Other', data.perception.mod));
  for (const dc of [5, 11]) out.push({ key: `flat:${dc}`, label: `Flat Check (DC ${dc})`, group: 'Other', dice: 'd20', mod: 0, rule: 'flat', modes: [], dc });
  return out;
}
