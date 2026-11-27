import { MODULE_ID, getSetting, isPrimaryGM } from './settings.js';
import { botRequest, notifyOnce } from './api.js';
import { buildSnapshot, mappedActorIds } from './snapshot.js';

const DEBOUNCE_MS = 10_000;
export const syncState = { lastSync: null, lastError: null };

export async function syncNow() {
  try {
    const snapshot = await buildSnapshot();
    await botRequest('POST', '/api/snapshot', snapshot);
    syncState.lastSync = new Date();
    syncState.lastError = null;
    Hooks.callAll(`${MODULE_ID}.synced`, syncState);
    return { ok: true, actors: snapshot.actors.length };
  } catch (err) {
    syncState.lastError = err.message;
    Hooks.callAll(`${MODULE_ID}.synced`, syncState);
    return { ok: false, error: err.message };
  }
}

let timer = null;
function scheduleSync() {
  if (!isPrimaryGM() || !getSetting('autoSync')) return;
  clearTimeout(timer);
  timer = setTimeout(async () => {
    const res = await syncNow();
    if (!res.ok) notifyOnce(res.error);
  }, DEBOUNCE_MS);
}

async function syncIfMapped(actor) {
  if (actor && (await mappedActorIds()).has(actor.id)) scheduleSync();
}

export function initAutoSync() {
  Hooks.on('updateActor', (actor) => syncIfMapped(actor));
  for (const hook of ['createItem', 'updateItem', 'deleteItem']) {
    Hooks.on(hook, (item) => syncIfMapped(item.parent));
  }
  // A user's assigned character changed.
  Hooks.on('updateUser', (user, changes) => 'character' in changes && scheduleSync());

  if (isPrimaryGM() && getSetting('autoSync') && getSetting('botUrl')) {
    syncNow().then((res) => !res.ok && notifyOnce(res.error));
  }
}

export { scheduleSync };
