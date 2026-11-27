/**
 * System adapters turn a character into neutral "rollables" for the Discord bot.
 * Each adapter module exports: { pcTypes: string[], rollables(actor): Promise<Rollable[]> }.
 */
const LOADERS = {
  pf2e: () => import('./pf2e.js'),
  sf2e: () => import('./pf2e.js'),
  dnd5e: () => import('./dnd5e.js'),
  'draw-steel': () => import('./draw-steel.js'),
  daggerheart: () => import('./daggerheart.js'),
};

export const SUPPORTED_SYSTEMS = Object.keys(LOADERS);

const cache = new Map();

/** Adapter for a system id, or null when unsupported. */
export async function getAdapter(systemId) {
  if (!LOADERS[systemId]) return null;
  if (!cache.has(systemId)) cache.set(systemId, await LOADERS[systemId]());
  return cache.get(systemId);
}
