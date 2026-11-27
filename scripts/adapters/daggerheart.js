import { daggerheartRollables } from './daggerheart-build.js';

export const pcTypes = ['character'];

const traitValue = (t) => Number(t?.value ?? t?.data?.value ?? t?.total ?? 0) || 0;
const traitLabel = (key) => game.i18n.localize(`DAGGERHEART.CONFIG.Traits.${key}.name`) || key;

export async function rollables(actor) {
  const sys = actor.system;
  const traits = {};
  for (const [key, t] of Object.entries(sys.traits ?? {})) traits[key] = { label: traitLabel(key), value: traitValue(t) };

  const experiences = Object.entries(sys.experiences ?? {}).map(([id, e]) => ({ id, name: e.name ?? id, value: Number(e.value ?? e.total ?? 0) || 0 }));

  const attacks = [];
  for (const item of actor.items.filter((i) => i.type === 'weapon' && (i.system.equipped ?? true))) {
    const atk = item.system.attack;
    const trait = atk?.roll?.trait;
    if (!trait) continue;
    // 2.13: damage lives in damage.main (damage.parts was migrated away); value.getFormula() may use @prof etc.
    const main = atk.damage?.main;
    let damage = '';
    try {
      const raw = main?.value?.getFormula?.() ?? '';
      const resolved = raw ? Roll.replaceFormulaData(raw, item.getRollData?.() ?? actor.getRollData()) : '';
      damage = resolved.replace(/\s+/g, '').replace(/(^|[+\-*])1(?=d)/g, '$1');
    } catch (err) {
      console.warn(`pf2e-discord-roller | could not read damage for ${item.name}`, err);
    }
    const type = main?.type ? [...main.type].join('/') : '';
    attacks.push({ id: item.id, name: item.name, mod: traits[trait]?.value ?? 0, damage, type });
  }

  const sc = sys.spellcastModifierTrait;
  const spellcast = sc?.key ? { label: `Spellcast (${traitLabel(sc.key)})`, value: traitValue(sc) } : null;

  return daggerheartRollables({ traits, experiences, attacks, spellcast });
}
