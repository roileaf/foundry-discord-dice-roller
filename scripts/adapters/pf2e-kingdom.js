import { getSetting } from '../settings.js';
import { buildKingdom } from '../lib/kingdom.js';

const KT = 'pf2e-kingmaker-tools';
const FLAG = 'kingdom-sheet';
const TEXT_CAP = 500;

const cache = {};
function loadJson(name) {
  cache[name] ??= fetch(`modules/${KT}/dist/${name}.json`)
    .then((r) => {
      if (!r.ok) throw new Error(`${name}.json: HTTP ${r.status}`);
      return r.json();
    })
    .catch((err) => {
      delete cache[name]; // retry on the next sync
      throw err;
    });
  return cache[name];
}

const localize = (key) => game.i18n.localize(`${KT}.${key}`);

/** Plain text of a localized HTML string, capped for Discord. */
export function plainText(html, cap = TEXT_CAP) {
  const text = String(html ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > cap ? `${text.slice(0, cap - 1)}…` : text;
}

/** The party actor that holds the Kingmaker Tools kingdom sheet, or null. */
export function kingdomActor() {
  return game.actors?.find((a) => a.type === 'party' && a.getFlag(KT, FLAG)) ?? null;
}

export const kingdomFlag = (actor) => actor.getFlag(KT, FLAG);
export const KINGDOM_MODULE = KT;
export const KINGDOM_FLAG = FLAG;

/** The kingdom as the bot expects it, or null when it isn't available/enabled. */
export async function kingdomSnapshot() {
  if (game.system.id !== 'pf2e' || !game.modules.get(KT)?.active || !getSetting('kingdomSync')) return null;
  const actor = kingdomActor();
  if (!actor) return null;
  const [activities, eventData] = await Promise.all([loadJson('kingdom-activities'), loadJson('events')]);
  const events = (Array.isArray(eventData) ? eventData : eventData?.events ?? []).map((e) => ({
    id: e.id,
    title: localize(e.name),
    text: plainText(localize(e.description)),
  }));
  return buildKingdom(kingdomFlag(actor), activities, { localize, events });
}
