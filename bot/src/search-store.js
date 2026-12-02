import fs from 'node:fs/promises';
import path from 'node:path';

/** A world id as a safe file name (Foundry world ids are slugs, but never trust that). */
const fileName = (worldId) => `${Buffer.from(String(worldId)).toString('base64url')}.json`;

async function renameWithRetry(from, to) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fs.rename(from, to);
    } catch (err) {
      if (attempt >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err;
      await new Promise((r) => setTimeout(r, 20 * (attempt + 1)));
    }
  }
}

/**
 * Compendium entries for /search, one JSON file per world (kept apart from store.json, which is
 * rewritten on every roll). Foundry uploads each pack in parts, then calls finish().
 */
export async function createSearchStore(dataDir) {
  const dir = path.join(dataDir, 'search');
  await fs.mkdir(dir, { recursive: true });
  const worlds = new Map(); // worldId -> { packs: { [packId]: entries[] }, updatedAt }
  for (const file of await fs.readdir(dir)) {
    if (!file.endsWith('.json')) continue;
    try {
      const data = JSON.parse(await fs.readFile(path.join(dir, file), 'utf8'));
      if (data?.worldId) worlds.set(data.worldId, { packs: data.packs ?? {}, updatedAt: data.updatedAt ?? null });
    } catch {
      /* a broken file is skipped; the next upload rewrites it */
    }
  }
  const flat = new Map(); // worldId -> entries[] (cache)
  const byId = new Map(); // worldId -> Map(id -> entry)
  const invalidate = (worldId) => {
    flat.delete(worldId);
    byId.delete(worldId);
  };
  const world = (worldId) => {
    if (!worlds.has(worldId)) worlds.set(worldId, { packs: {}, updatedAt: null });
    return worlds.get(worldId);
  };

  let chain = Promise.resolve();
  let tmpCounter = 0;
  function persist(worldId) {
    const file = path.join(dir, fileName(worldId));
    const data = worlds.get(worldId);
    const json = data ? JSON.stringify({ worldId, ...data }) : null;
    const next = chain.then(async () => {
      if (json === null) return fs.rm(file, { force: true });
      const tmp = `${file}.${process.pid}.${tmpCounter++}.tmp`;
      await fs.writeFile(tmp, json);
      await renameWithRetry(tmp, file);
    });
    chain = next.catch(() => {});
    return next;
  }

  const entries = (worldId) => {
    if (!flat.has(worldId)) flat.set(worldId, Object.values(worlds.get(worldId)?.packs ?? {}).flat());
    return flat.get(worldId);
  };

  return {
    entries,
    get(worldId, id) {
      if (!byId.has(worldId)) byId.set(worldId, new Map(entries(worldId).map((e) => [e.id, e])));
      return byId.get(worldId).get(id) ?? null;
    },
    /** Part 0 of a pack replaces it; later parts add to it. Kept in memory until finish(). */
    async putPart(worldId, { pack, part, entries: list }) {
      const w = world(worldId);
      if (!part || !w.packs[pack]) w.packs[pack] = [];
      w.packs[pack].push(...list);
      invalidate(worldId);
    },
    /** The upload is complete: drop packs that are no longer searchable, save. */
    async finish(worldId, packIds) {
      const w = world(worldId);
      const keep = new Set(packIds);
      for (const id of Object.keys(w.packs)) if (!keep.has(id)) delete w.packs[id];
      w.updatedAt = new Date().toISOString();
      invalidate(worldId);
      await persist(worldId);
      return { entries: entries(worldId).length, packs: Object.keys(w.packs).length };
    },
    async remove(worldId) {
      if (!worlds.has(worldId)) return false;
      worlds.delete(worldId);
      invalidate(worldId);
      await persist(worldId);
      return true;
    },
  };
}
