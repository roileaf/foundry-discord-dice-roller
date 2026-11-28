const ADV = ['advantage', 'disadvantage'];
const d20 = (key, label, group, mod, extra = {}) => ({ key, label, group, dice: 'd20', mod, rule: 'pass-fail', modes: ADV, ...extra });

/** A creature on the active scene that attacks can target (null if it has no AC). */
export function dnd5eTarget({ tokenId, sceneId = null, name, img = null, ac }) {
  if (!Number.isFinite(ac)) return null;
  return { tokenId, sceneId, name, img, ac, offGuard: false, weaknesses: [] };
}

/** Double every die count in a formula ("1d8 + 3" → "2d8 + 3"): 5e critical damage. */
export function doubleDice(formula) {
  return String(formula).replace(/(\d*)d(\d+)/g, (_, n, faces) => `${(Number(n) || 1) * 2}d${faces}`);
}

const damageText = (parts, transform = (f) => f) => parts.map((p) => `${transform(p.formula)}${p.type ? ` ${p.type}` : ''}`).join(' + ');

/**
 * Pure: build rollables from the plain data dnd5e.js extracts from a D&D 5e character.
 * data: { abilities, skills, tools, init, attacks, saveDamage, hitDice, spellDC }
 */
export function dnd5eRollables(data) {
  const out = [];
  for (const [id, a] of Object.entries(data.abilities ?? {})) out.push(d20(`check:${id}`, `${a.label} Check`, 'Ability Check', a.check));
  for (const [id, a] of Object.entries(data.abilities ?? {})) out.push(d20(`save:${id}`, `${a.label} Save`, 'Save', a.save));
  for (const [id, s] of Object.entries(data.skills ?? {})) out.push(d20(`skill:${id}`, s.label, 'Skill', s.total));
  for (const [id, t] of Object.entries(data.tools ?? {})) out.push(d20(`tool:${id}`, t.label, 'Tool', t.total));
  if (Number.isFinite(data.init)) out.push(d20('initiative', 'Initiative', 'Other', data.init));
  out.push({ key: 'death', label: 'Death Saving Throw', group: 'Save', dice: 'd20', mod: 0, rule: 'dnd5e-death-save', modes: ADV, dc: 10 });

  for (const atk of data.attacks ?? []) {
    const r = d20(`attack:${atk.id}`, atk.name, 'Attack', atk.toHit, { critOnNat: true });
    if (atk.damage?.length) r.damage = { normal: damageText(atk.damage), critical: damageText(atk.damage, doubleDice) };
    out.push(r);
  }
  for (const sp of data.saveDamage ?? []) {
    // Spells with a save: the caster picks the creatures, the bot rolls their saves.
    if (sp.save?.stat && Number.isFinite(sp.save.dc)) {
      const stat = sp.save.stat[0].toUpperCase() + sp.save.stat.slice(1);
      out.push({
        key: `spellsave:${sp.id}`,
        label: `${sp.name} (${stat} save, DC ${sp.save.dc})`,
        group: 'Spell',
        dice: '',
        mod: 0,
        rule: 'spell-save',
        modes: [],
        save: { stat: sp.save.stat, dc: sp.save.dc, onSave: sp.save.onSave ?? 'half' },
        ...(sp.damage?.length ? { damage: { normal: damageText(sp.damage) } } : {}),
      });
      continue;
    }
    if (!sp.damage?.length) continue;
    const types = [...new Set(sp.damage.map((p) => p.type).filter(Boolean))];
    out.push({
      key: `spelldmg:${sp.id}`,
      label: `${sp.name} Damage${types.length ? ` (${types.join(', ')})` : ''}`,
      group: 'Spell',
      dice: sp.damage.map((p) => p.formula.replace(/\s+/g, '')).join('+'),
      mod: 0,
      rule: 'damage',
      modes: [],
    });
  }
  for (const hd of data.hitDice ?? []) {
    out.push({ key: `hd:${hd.id}`, label: `Hit Die (${hd.name})`, group: 'Other', dice: `1d${hd.denomination}`, mod: hd.conMod, rule: 'total', modes: [] });
  }
  if (Number.isFinite(data.spellDC)) out.push({ key: 'spelldc', label: 'Spell Save DC', group: 'Spell', dice: '', mod: data.spellDC, rule: 'info', modes: [] });
  return out;
}
