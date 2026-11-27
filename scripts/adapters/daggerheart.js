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
    const part = atk.damage?.parts?.[0];
    const dice = part?.value?.dice ?? '';
    const flat = Number(part?.value?.bonus ?? 0) || 0;
    const multiplier = part?.value?.multiplier === 'prof' ? Number(sys.proficiency ?? 1) || 1 : Number(part?.value?.flatMultiplier ?? 1) || 1;
    const damage = dice ? `${multiplier > 1 ? `${multiplier}${dice.replace(/^1?(?=d)/, '')}` : dice}${flat ? (flat > 0 ? `+${flat}` : flat) : ''}` : '';
    attacks.push({ id: item.id, name: item.name, mod: traits[trait]?.value ?? 0, damage, type: [...(part?.type ?? [])].join('/') });
  }

  const sc = sys.spellcastModifierTrait;
  const spellcast = sc?.key ? { label: `Spellcast (${traitLabel(sc.key)})`, value: traitValue(sc) } : null;

  return daggerheartRollables({ traits, experiences, attacks, spellcast });
}
