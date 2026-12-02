import { MODULE_ID, getSetting, setSetting, isPrimaryGM } from './settings.js';
import { botRequest, notifyOnce } from './api.js';
import { INDEX_FIELDS, entryFromIndex, searchable, chunkEntries, defaultPackIds } from './lib/search-index.js';

const STARTUP_DELAY_MS = 20_000;
export const searchState = { running: false, progress: null };

/** Item packs a GM can make searchable: [{ collection, label, packageLabel, documentName, packageType, name }]. */
export function itemPacks() {
  return game.packs
    .filter((p) => p.documentName === 'Item')
    .map((p) => {
      const { packageType, packageName, name, label } = p.metadata;
      const pkg = packageType === 'system' ? game.system : packageType === 'world' ? game.world : game.modules.get(packageName);
      return { collection: p.collection, label, name, packageType, packageName, documentName: p.documentName, packageLabel: pkg?.title ?? packageName, version: pkg?.version ?? '' };
    });
}

/** The packs chosen in Searchable compendiums (the defaults until the GM saves a choice). */
export function selectedPacks() {
  const setting = getSetting('searchPacks') ?? {};
  const all = itemPacks();
  const ids = setting.chosen ? setting.packs ?? [] : defaultPackIds(all);
  const known = new Set(all.map((p) => p.collection));
  return ids.filter((id) => known.has(id));
}

/** Changes when the system, a chosen pack's package or the choice changes: time to upload again. */
function signature(ids) {
  const byId = new Map(itemPacks().map((p) => [p.collection, p]));
  return JSON.stringify([game.system.id, game.system.version, ...ids.map((id) => `${id}@${byId.get(id)?.version ?? ''}`)]);
}

/** Upload the chosen packs' entries to the bot. Returns { ok, entries } or { ok: false, error }. */
export async function uploadSearchIndex({ quiet = false } = {}) {
  if (searchState.running) return { ok: false, error: game.i18n.localize('DISCORD_ROLLER.Search.Busy') };
  searchState.running = true;
  const ids = selectedPacks();
  const world = game.world.id;
  try {
    if (!quiet) ui.notifications.info(game.i18n.format('DISCORD_ROLLER.Search.Uploading', { packs: ids.length }));
    for (const [n, id] of ids.entries()) {
      const pack = game.packs.get(id);
      searchState.progress = { done: n, total: ids.length, label: pack.metadata.label };
      Hooks.callAll(`${MODULE_ID}.searchProgress`, searchState);
      const index = await pack.getIndex({ fields: INDEX_FIELDS });
      const entries = [...index].filter(searchable).map((doc) => entryFromIndex(doc, { systemId: game.system.id, packLabel: pack.metadata.label, origin: window.location.origin }));
      for (const [part, chunk] of chunkEntries(entries).entries()) {
        await botRequest('POST', '/api/search/part', { world, pack: id, part, entries: chunk });
      }
    }
    const res = await botRequest('POST', '/api/search/finish', { world, packs: ids });
    await setSetting('searchSignature', signature(ids));
    await setSetting('searchLast', { entries: res.entries ?? 0, packs: ids.length, at: new Date().toISOString() });
    if (!quiet) ui.notifications.info(game.i18n.format('DISCORD_ROLLER.Search.Uploaded', { entries: res.entries ?? 0 }));
    return { ok: true, entries: res.entries ?? 0 };
  } catch (err) {
    console.error(`${MODULE_ID} | search upload failed`, err);
    return { ok: false, error: err.message };
  } finally {
    searchState.running = false;
    searchState.progress = null;
    Hooks.callAll(`${MODULE_ID}.searchProgress`, searchState);
  }
}

/** On world load: upload in the background when the system, a pack or the choice changed. */
export function initSearchSync() {
  if (!isPrimaryGM() || !getSetting('searchSync') || !getSetting('botUrl')) return;
  setTimeout(async () => {
    if (getSetting('searchSignature') === signature(selectedPacks())) return;
    const res = await uploadSearchIndex({ quiet: true });
    if (!res.ok) notifyOnce(res.error);
  }, STARTUP_DELAY_MS);
}
