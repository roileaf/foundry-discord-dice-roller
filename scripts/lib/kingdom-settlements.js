// Settlement and structure evaluation, ported from Kingmaker Tools (EvaluateStructures.kt,
// Settlement.kt, SettlementSize.kt, Scenes.kt parseSettlement, Consumption.kt, Storage.kt,
// CalculateIncome.kt getResourceDiceAmount, Ruler/StructureEvent/LeaderEvent bonuses).
// Pure: no Foundry globals. The Foundry adapter passes the scene/token data in as `sceneInfo`.

import { SKILLS } from './kingdom.js';

const SIZES = [
  { type: 'village', from: 1, to: 1, consumption: 1, maxItemBonus: 1 },
  { type: 'town', from: 2, to: 4, consumption: 2, maxItemBonus: 1 },
  { type: 'city', from: 5, to: 9, consumption: 4, maxItemBonus: 2 },
  { type: 'metropolis', from: 10, to: Infinity, consumption: 6, maxItemBonus: 3 },
];

// KMT findSettlementSize: the first size whose band holds the level, else village
const sizeData = (level) => SIZES.find((s) => s.from <= level && level <= s.to) ?? SIZES[0];

// KMT findSettlementMaxItemBonusLevel
const kingdomItemCap = (kingdomLevel) => (kingdomLevel <= 4 ? 1 : kingdomLevel <= 9 ? 2 : 3);

const settingsOf = (kingdom) => kingdom?.settings ?? {};

function maxItemBonus(settlement, kingdom) {
  const base = sizeData(settlement.level).maxItemBonus;
  return settingsOf(kingdom).capStructureBonusAtKingdomLevel
    ? Math.min(base, kingdomItemCap(kingdom?.level ?? 1))
    : base;
}

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const groupBy = (list, keyFn) => {
  const map = new Map();
  for (const item of list) {
    const key = keyFn(item);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }
  return map;
};
const slug = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const groupKey = (s) => s.stacksWith ?? s.id;

// ---------------------------------------------------------------------------
// settlementsOf

/** Raw structure data of a scene token, or null when the actor is gone/unusable. */
function resolveData(entry, structuresById) {
  const data = entry?.data;
  if (!data || typeof data !== 'object') return null;
  if (typeof data.ref === 'string') return structuresById?.[data.ref] ?? null;
  return data;
}

// KMT: !slowed && rpPaid (hit points are RP; paid when current >= max)
function isBuilt(entry) {
  if (entry.slowed) return false;
  const hp = entry.hp;
  return !hp || (hp.value ?? 0) >= (hp.max ?? 0);
}

export function settlementsOf(kingdom, sceneInfo, structuresById) {
  const settings = settingsOf(kingdom);
  const out = [];
  for (const rawSettlement of kingdom?.settlements ?? []) {
    const scene = sceneInfo?.[rawSettlement?.sceneId];
    if (!scene) continue; // KMT: a settlement whose scene is gone is dropped
    const auto = settings.autoCalculateSettlementLevel && rawSettlement.manualSettlementLevel !== true;
    const occupied = auto ? Math.max(0, scene.blockLevel ?? rawSettlement.lots ?? 0) : rawSettlement.lots ?? 0;
    const level = Math.max(1, occupied);
    const all = [];
    for (const entry of scene.structures ?? []) {
      const data = resolveData(entry, structuresById);
      if (data) all.push({ data, built: isBuilt(entry) });
    }
    out.push({
      sceneId: rawSettlement.sceneId,
      name: scene.name ?? '',
      type: rawSettlement.type === 'capital' ? 'capital' : 'settlement',
      level,
      size: sizeData(level).type,
      built: all.filter((s) => s.built).map((s) => s.data),
      // KMT reads the civic RD limit from every structure, slowed ones included
      maximumCivicRdLimit: Math.max(0, ...all.map((s) => s.data.maximumCivicRdLimit ?? 0)),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// structures, as KMT's Structure data class sees them

const validSkill = (skill) => SKILLS.includes(skill);

/** KMT Structure.bonuses: skill rules (known skills only) + activity-only rules, as a set. */
function bonusesOf(structure) {
  const seen = new Map();
  const add = (skill, activity, value) => {
    const key = `${skill}|${activity}|${value}`;
    if (!seen.has(key)) seen.set(key, { skill, activity, value });
  };
  for (const r of structure.skillBonusRules ?? []) if (validSkill(r.skill)) add(r.skill, r.activity ?? null, r.value ?? 0);
  for (const r of structure.activityBonusRules ?? []) add(null, r.activity ?? null, r.value ?? 0);
  return [...seen.values()];
}

const firstValue = (rules) => rules?.[0]?.value ?? 0;

// ---------------------------------------------------------------------------
// bonuses (combineBonuses + Settlement.highestUniqueBonuses + createStructureBonuses)

/** KMT combineBonuses: the grouped, capped bonuses a settlement's structures provide. */
function groupedBonuses(settlement, kingdom) {
  const structures = settlement.built ?? [];
  const max = maxItemBonus(settlement, kingdom);
  const allStack = !!settingsOf(kingdom).kingdomAllStructureItemBonusesStack;
  const byId = new Map(structures.map((s) => [s.id, s]));
  // KMT looks names up by structure id only, which drops stacksWith ids (empty names); fall back to the group's first structure
  const byGroup = new Map();
  for (const s of structures) if (!byGroup.has(groupKey(s))) byGroup.set(groupKey(s), s);
  const result = [];
  for (const group of groupBy(structures, (s) => (allStack ? '' : groupKey(s))).values()) {
    const ids = group.map(groupKey);
    const providers = new Map(); // skill|activity -> group ids of structures that have it
    const all = [];
    for (const s of group) {
      for (const bonus of bonusesOf(s)) {
        all.push(bonus);
        const idx = `${bonus.skill}|${bonus.activity}`;
        if (!providers.has(idx)) providers.set(idx, []);
        providers.get(idx).push(groupKey(s));
      }
    }
    for (const same of groupBy(all, (x) => `${x.skill}|${x.activity}|${x.value}`).values()) {
      const first = same[0];
      const idx = `${first.skill}|${first.activity}`;
      const names = new Set();
      for (const _ of ids) {
        for (const id of providers.get(idx) ?? []) {
          const name = (byId.get(id) ?? byGroup.get(id))?.name;
          if (name !== undefined && name !== null) names.add(name);
        }
      }
      result.push({
        skill: first.skill,
        activity: first.activity,
        value: clamp(same.reduce((sum, x) => sum + x.value, 0), 0, max),
        names: [...names],
        locatedIn: settlement.name,
      });
    }
  }
  return result;
}

/** KMT highestUniqueBonuses: per (skill, activity) only the highest (first on ties). */
function highestUnique(bonuses) {
  const best = [];
  for (const list of groupBy(bonuses, (b) => `${b.skill}|${b.activity}`).values()) {
    best.push(list.reduce((top, b) => (b.value > top.value ? b : top)));
  }
  return best;
}

export function structureBonuses(current, capital, kingdom) {
  if (!current) return [];
  let bonuses = groupedBonuses(current, kingdom);
  if (settingsOf(kingdom).includeCapitalItemModifier && capital) {
    bonuses = bonuses.concat(groupedBonuses(capital, kingdom));
  }
  return highestUnique(bonuses).map((b) => {
    const idParts = [b.skill, b.activity, slug(b.locatedIn), ...b.names.map(slug)].filter((x) => x);
    return {
      type: 'item',
      value: b.value,
      id: `structure-${idParts.join('-')}`,
      name: `${b.locatedIn} (${b.names.join(', ')})`,
      applyIf: [
        ...(b.skill ? [{ eq: ['@skill', b.skill] }] : []),
        ...(b.activity ? [{ eq: ['@activity', b.activity] }] : []),
      ],
    };
  });
}

/** KMT createRulerBonus: the highest leadership activity bonus among all settlements. */
export function rulerBonus(settlements) {
  return Math.max(0, ...(settlements ?? []).flatMap((s) => (s.built ?? []).map((d) => firstValue(d.leadershipActivityRules))));
}

/** KMT settlementEventBonus: summed event rules of the current settlement, capped. */
export function structureEventBonus(current, kingdom) {
  if (!current) return 0;
  const sum = (current.built ?? []).reduce((n, d) => n + firstValue(d.settlementEventRules), 0);
  return clamp(sum, 0, maxItemBonus(current, kingdom));
}

/** KMT createLeaderEventBonus. */
export function leaderEventBonus(level) {
  return level >= 15 ? 3 : level >= 9 ? 2 : 1;
}

// ---------------------------------------------------------------------------
// consumption, resource dice, storage

/** KMT calculateConsumptionReduction. */
function consumptionReduction(structures) {
  const ignored = new Set(structures.flatMap((s) => s.ignoreConsumptionReductionOf ?? []));
  const counted = structures.filter((s) => !ignored.has(s.id));
  const seen = new Set();
  const nonStacking = counted.filter((s) => {
    if (s.consumptionReductionStacks) return false;
    const key = groupKey(s);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const stacking = counted.filter((s) => s.consumptionReductionStacks);
  return [...nonStacking, ...stacking].reduce((n, s) => n + (s.consumptionReduction ?? 0), 0);
}

export function settlementConsumption(settlements) {
  let total = 0;
  let surplus = 0;
  for (const s of settlements ?? []) {
    const net = sizeData(s.level).consumption - consumptionReduction(s.built ?? []);
    total += Math.max(0, net);
    if (net < 0) surplus += -net;
  }
  return { total, surplus };
}

/** KMT getResourceDiceAmount, the settlement part. */
export function settlementResourceDice(settlements, kingdom) {
  if (!settingsOf(kingdom).settlementsGenerateRd) return 0;
  let dice = 0;
  for (const s of settlements ?? []) {
    const limit = s.maximumCivicRdLimit
      ?? Math.max(0, ...(s.built ?? []).map((d) => d.maximumCivicRdLimit ?? 0));
    switch (sizeData(s.level).type) {
      case 'town': dice += Math.min(limit, 1); break;
      case 'city': dice += Math.max(1, Math.min(limit, 2)); break;
      case 'metropolis': dice += Math.max(1, Math.min(limit, 4)); break;
      default: break;
    }
  }
  return dice;
}

/** KMT calculateStorage, the settlement part (the base storage comes from the kingdom size). */
export function settlementStorage(settlements) {
  const total = { food: 0, lumber: 0, luxuries: 0, ore: 0, stone: 0 };
  for (const s of settlements ?? []) {
    for (const d of s.built ?? []) {
      for (const key of Object.keys(total)) total[key] += d.storage?.[key] ?? 0;
    }
  }
  return total;
}
