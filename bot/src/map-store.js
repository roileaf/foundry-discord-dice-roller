import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { unionExplored } from './map-vision.js';

const folderName = (worldId) => Buffer.from(String(worldId)).toString('base64url');
const hashName = (key) => `${createHash('sha1').update(String(key)).digest('hex')}.img`;
const HISTORY = 30;

async function writeAtomic(file, data) {
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
  await fs.writeFile(tmp, data);
  for (let attempt = 0; ; attempt++) {
    try {
      return await fs.rename(tmp, file);
    } catch (err) {
      if (attempt >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err;
      await new Promise((r) => setTimeout(r, 20 * (attempt + 1)));
    }
  }
}

/**
 * The scenes each world shares for /map, and which one /map shows (current). A scene is
 * { sceneId, name, grid, rect, walls, tokens, bgKey, syncedAt, history, streak }. Files live under
 * data/maps/<world>/: world.json, bg/<scene>.img, tokens/<image>.img.
 */
export async function createMapStore(dataDir) {
  const root = path.join(dataDir, 'maps');
  await fs.mkdir(root, { recursive: true });
  const worlds = new Map(); // worldId -> { current, scenes: { [sceneId]: scene } }
  const views = new Map(); // messageId -> { zoom, picks: { userId: tokenId } } (not saved)

  for (const dir of await fs.readdir(root)) {
    const read = (f) => fs.readFile(path.join(root, dir, f), 'utf8').then(JSON.parse, () => null);
    const data = await read('world.json');
    if (data?.worldId) {
      worlds.set(data.worldId, { current: data.current ?? null, scenes: data.scenes ?? {} });
      continue;
    }
    // 0.7.0 kept one scene per world in scene.json.
    const old = await read('scene.json');
    if (old?.worldId && old.sceneId) {
      worlds.set(old.worldId, { current: old.sceneId, scenes: { [old.sceneId]: old } });
      await fs.mkdir(path.join(root, dir, 'bg'), { recursive: true });
      await fs.rename(path.join(root, dir, 'background.img'), path.join(root, dir, 'bg', hashName(old.sceneId))).catch(() => {});
    }
  }

  const dirOf = async (worldId) => {
    const d = path.join(root, folderName(worldId));
    await fs.mkdir(path.join(d, 'tokens'), { recursive: true });
    await fs.mkdir(path.join(d, 'bg'), { recursive: true });
    return d;
  };
  let chain = Promise.resolve();
  const save = (worldId) => {
    const w = worlds.get(worldId);
    const json = w ? JSON.stringify({ worldId, ...w }) : null;
    const next = chain.then(async () => {
      if (json) await writeAtomic(path.join(await dirOf(worldId), 'world.json'), json);
    });
    chain = next.catch(() => {});
    return next;
  };
  const exists = (file) => fs.access(file).then(() => true, () => false);
  const world = (worldId) => {
    if (!worlds.has(worldId)) worlds.set(worldId, { current: null, scenes: {} });
    return worlds.get(worldId);
  };
  const sceneOf = (worldId, sceneId) => {
    const w = worlds.get(worldId);
    return w?.scenes[sceneId ?? w.current] ?? null;
  };

  return {
    /** The scene /map shows (or a given one), with its worldId. */
    get: (worldId, sceneId = null) => sceneOf(worldId, sceneId),

    /** Shared scenes: [{ sceneId, name, current }]. */
    list(worldId) {
      const w = worlds.get(worldId);
      return Object.values(w?.scenes ?? {}).map((s) => ({ sceneId: s.sceneId, name: s.name, current: s.sceneId === w.current }));
    },

    /**
     * A scene upload. `current: true` (the scene is active in Foundry) makes /map show it; so does being the
     * only scene. Keeps Discord's move history for the scene. Says which images the bot is missing.
     */
    async setScene(worldId, scene, { current = false } = {}) {
      const w = world(worldId);
      const old = w.scenes[scene.sceneId];
      w.scenes[scene.sceneId] = { ...scene, worldId, syncedAt: new Date().toISOString(), history: old?.history ?? [], streak: old?.streak ?? null, importedFog: old?.importedFog ?? null };
      if (current || !w.current || !w.scenes[w.current]) w.current = scene.sceneId;
      await save(worldId);
      const dir = await dirOf(worldId);
      const needBackground = !!scene.bgKey && (old?.bgKey !== scene.bgKey || !(await exists(path.join(dir, 'bg', hashName(scene.sceneId)))));
      const keys = [...new Set((scene.tokens ?? []).map((t) => t.imgKey).filter(Boolean))];
      const needImages = [];
      for (const k of keys) if (!(await exists(path.join(dir, 'tokens', hashName(k))))) needImages.push(k);
      const needFog = !!scene.vision?.fog && !!scene.fogKey && scene.fogKey !== old?.importedFog;
      return { needBackground, needImages, needFog };
    },

    /** Show another shared scene in /map. */
    async setCurrent(worldId, sceneId) {
      const w = worlds.get(worldId);
      if (!w?.scenes[sceneId]) return false;
      w.current = sceneId;
      await save(worldId);
      return true;
    },

    /** Forget scenes Foundry no longer shares. */
    async keepScenes(worldId, sceneIds) {
      const w = worlds.get(worldId);
      if (!w) return;
      const keep = new Set(sceneIds);
      const dir = await dirOf(worldId);
      for (const id of Object.keys(w.scenes)) {
        if (keep.has(id)) continue;
        delete w.scenes[id];
        await fs.rm(path.join(dir, 'bg', hashName(id)), { force: true });
      }
      if (!w.scenes[w.current]) w.current = Object.keys(w.scenes)[0] ?? null;
      await save(worldId);
    },

    async setBackground(worldId, sceneId, bgKey, buffer) {
      await writeAtomic(path.join(await dirOf(worldId), 'bg', hashName(sceneId)), buffer);
      const scene = sceneOf(worldId, sceneId);
      if (scene) {
        scene.bgKey = bgKey;
        await save(worldId);
      }
    },

    async addTokenImages(worldId, images) {
      const dir = await dirOf(worldId);
      for (const { key, buffer } of images) await writeAtomic(path.join(dir, 'tokens', hashName(key)), buffer);
    },

    /** Images for the renderer: { background, tokenImages: Map(imgKey → Buffer) }. */
    async assets(worldId, sceneId = null) {
      const scene = sceneOf(worldId, sceneId);
      const dir = path.join(root, folderName(worldId));
      const read = (f) => fs.readFile(f).catch(() => null);
      const tokenImages = new Map();
      for (const k of new Set((scene?.tokens ?? []).map((t) => t.imgKey).filter(Boolean))) {
        const buf = await read(path.join(dir, 'tokens', hashName(k)));
        if (buf) tokenImages.set(k, buf);
      }
      return { background: scene?.bgKey ? await read(path.join(dir, 'bg', hashName(scene.sceneId))) : null, tokenImages };
    },

    /** Put a token somewhere (a Discord move, or a queued move re-applied over a fresh upload). */
    async placeToken(worldId, tokenId, x, y, sceneId = null) {
      const t = sceneOf(worldId, sceneId)?.tokens?.find((tok) => tok.tokenId === tokenId);
      if (!t) return false;
      t.x = x;
      t.y = y;
      await save(worldId);
      return true;
    },

    /** Record a Discord move on the current scene (for Undo) and the mover's running total for this turn. */
    async recordMove(worldId, move) {
      const map = sceneOf(worldId);
      if (!map) return null;
      const streak = map.streak?.tokenId === move.tokenId ? map.streak : { tokenId: move.tokenId, feet: 0, diagonals: 0 };
      map.streak = { tokenId: move.tokenId, feet: streak.feet + move.feet, diagonals: streak.diagonals + (move.diagonals ?? 0), path: move.path ?? null };
      map.history = [...(map.history ?? []), move].slice(-HISTORY);
      await save(worldId);
      return map.streak;
    },

    /** Take back a move on the current scene (the newest one this user may undo). */
    async popMove(worldId, canUndo) {
      const map = sceneOf(worldId);
      const history = map?.history ?? [];
      const at = history.map(canUndo).lastIndexOf(true);
      if (at < 0) return null;
      const [move] = history.splice(at, 1);
      if (map.streak?.tokenId === move.tokenId) {
        map.streak = { ...map.streak, feet: Math.max(0, map.streak.feet - move.feet), diagonals: Math.max(0, map.streak.diagonals - (move.diagonals ?? 0)), path: null };
      }
      await save(worldId);
      return move;
    },

    /** The explored-area image of a scene (PNG, white = explored), or null. */
    async explored(worldId, sceneId) {
      return fs.readFile(path.join(root, folderName(worldId), 'fog', hashName(sceneId))).catch(() => null);
    },

    async setExplored(worldId, sceneId, png) {
      const dir = await dirOf(worldId);
      await fs.mkdir(path.join(dir, 'fog'), { recursive: true });
      await writeAtomic(path.join(dir, 'fog', hashName(sceneId)), png);
    },

    /** Add the players' explored areas from Foundry. False when the scene isn't known. */
    async importFog(worldId, sceneId, fogKey, png) {
      const scene = sceneOf(worldId, sceneId);
      if (!scene) return false;
      await this.setExplored(worldId, sceneId, await unionExplored(scene, await this.explored(worldId, sceneId), png));
      scene.importedFog = fogKey;
      await save(worldId);
      return true;
    },

    view(messageId) {
      if (!views.has(messageId)) views.set(messageId, { zoom: 'near', picks: {} });
      return views.get(messageId);
    },

    async remove(worldId) {
      if (!worlds.delete(worldId)) return false;
      await fs.rm(path.join(root, folderName(worldId)), { recursive: true, force: true });
      return true;
    },
  };
}
