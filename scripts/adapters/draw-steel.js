import { drawSteelRollables } from './draw-steel-build.js';

export const pcTypes = ['hero'];

const loc = (s) => (s ? game.i18n.localize(s) : '');
const plain = (html) => {
  const div = document.createElement('div');
  div.innerHTML = String(html ?? '');
  return div.textContent.replace(/\s+/g, ' ').trim();
};

export async function rollables(actor) {
  const sys = actor.system;
  const cfg = globalThis.ds?.CONFIG ?? CONFIG.DRAW_STEEL ?? {};
  const characteristics = {};
  for (const [key, c] of Object.entries(sys.characteristics ?? {})) {
    characteristics[key] = { label: loc(cfg.characteristics?.[key]?.label) || key, value: Number(c.value) || 0 };
  }
  const skills = [...(sys.skills?.value ?? [])].map((key) => ({ key, label: loc(cfg.skills?.list?.[key]?.label) || key }));

  const abilities = [];
  for (const item of actor.itemTypes?.ability ?? actor.items.filter((i) => i.type === 'ability')) {
    const power = item.system.power;
    if (!power?.roll?.enabled) continue;
    const chars = [...(power.roll.characteristics ?? [])];
    const mod = chars.length ? Math.max(...chars.map((k) => characteristics[k]?.value ?? 0)) : 0;
    const tiers = [1, 2, 3].map((t) =>
      [...(power.effects ?? [])]
        .map((e) => {
          try {
            return plain(e.toText?.(t));
          } catch {
            return '';
          }
        })
        .filter(Boolean)
        .join('; '),
    );
    abilities.push({ id: item.id, name: item.name, mod, tiers });
  }
  return drawSteelRollables({ characteristics, skills, abilities });
}
