import { dnd5eRollables } from './dnd5e-build.js';

export const pcTypes = ['character'];

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
const toHitNumber = (label) => num(String(label ?? '').replace(/\s+/g, '').replace(/^\+/, ''));

function damageParts(activity) {
  return (activity.labels?.damage ?? activity.labels?.damages ?? [])
    .map((d) => ({ formula: String(d.formula ?? '').trim(), type: CONFIG.DND5E.damageTypes?.[d.damageType]?.label ?? d.damageType ?? '' }))
    .filter((d) => d.formula);
}

function toolLabel(key) {
  try {
    return dnd5e.documents.Trait.keyLabel(key, { trait: 'tool' }) || key;
  } catch {
    return CONFIG.DND5E.tools?.[key]?.label ?? key;
  }
}

export async function rollables(actor) {
  const sys = actor.system;
  const abilities = {};
  for (const [id, a] of Object.entries(sys.abilities ?? {})) {
    abilities[id] = { label: CONFIG.DND5E.abilities[id]?.label ?? id, check: num(a.check?.value ?? a.mod) ?? 0, save: num(a.save?.value ?? a.save) ?? 0 };
  }
  const skills = {};
  for (const [id, s] of Object.entries(sys.skills ?? {})) skills[id] = { label: CONFIG.DND5E.skills[id]?.label ?? id, total: num(s.total) ?? 0 };
  const tools = {};
  for (const [id, t] of Object.entries(sys.tools ?? {})) tools[id] = { label: toolLabel(id), total: num(t.total) ?? 0 };

  const attacks = [];
  const saveDamage = [];
  for (const item of actor.items) {
    const activities = item.system.activities ? [...item.system.activities] : [];
    const multiple = activities.filter((a) => a.type === 'attack').length > 1;
    for (const act of activities) {
      if (act.type === 'attack') {
        // labels.modifier is the deterministic bonus; labels.toHit can contain dice (e.g. Bless → "+5+1d4").
        const toHit = num(parseInt(act.labels?.modifier, 10)) ?? toHitNumber(act.labels?.toHit);
        if (toHit === null) continue;
        attacks.push({ id: `${item.id}:${act.id}`, name: multiple && act.name ? `${item.name} (${act.name})` : item.name, toHit, damage: damageParts(act) });
      } else if (act.type === 'save' && item.type === 'spell') {
        const damage = damageParts(act);
        if (damage.length) saveDamage.push({ id: item.id, name: item.name, damage });
      }
    }
  }

  const conMod = num(sys.abilities?.con?.mod) ?? 0;
  const hitDice = Object.values(actor.classes ?? {}).map((cls) => ({ id: cls.identifier ?? cls.id, name: cls.name, denomination: num(String(cls.system.hd?.denomination ?? '').replace(/^d/, '')) ?? 8, conMod }));

  return dnd5eRollables({
    abilities,
    skills,
    tools,
    init: num(sys.attributes?.init?.total),
    attacks,
    saveDamage,
    hitDice,
    spellDC: actor.items.some((i) => i.type === 'spell') ? num(sys.attributes?.spell?.dc) : null,
  });
}
