import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

const folderName = (worldId) => Buffer.from(String(worldId)).toString('base64url');
const imageFile = (key) => `${createHash('sha1').update(String(key)).digest('hex')}.img`;
const HISTORY = 30;

async function writeAtomic(file, data) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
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
 * The active scene of each world for /map: { sceneId, name, grid, rect, walls, tokens, bgKey, syncedAt },
 * its background image and token images (files under data/maps/<world>/), and the moves made in Discord
 * since (history, for Undo, and the current mover's streak).
 */
export async function createMapStore(dataDir) {
  const root = path.join(dataDir, 'maps');
  await fs.mkdir(root, { recursive: true });
  const maps = new Map();
  const views = new Map(); // messageId -> { zoom, picks: { userId: tokenId } } (not saved)

  for (const dir of await fs.readdir(root)) {
    try {
      const map = JSON.parse(await fs.readFile(path.join(root, dir, 'scene.json'), 'utf8'));
      if (map?.worldId) maps.set(map.worldId, map);
    } catch {
      /* no scene saved there */
    }
  }

  const dirOf = async (worldId) => {
    const d = path.join(root, folderName(worldId));
    await fs.mkdir(path.join(d, 'tokens'), { recursive: true });
    return d;
  };
  let chain = Promise.resolve();
  const save = (worldId) => {
    const map = maps.get(worldId);
    const json = map ? JSON.stringify(map) : null;
    const next = chain.then(async () => {
      if (!json) return;
      await writeAtomic(path.join(await dirOf(worldId), 'scene.json'), json);
    });
    chain = next.catch(() => {});
    return next;
  };
  const exists = (file) => fs.access(file).then(() => true, () => false);

  return {
    get: (worldId) => maps.get(worldId) ?? null,

    /** A new scene upload. Keeps Discord's move history when it's the same scene. Says which images are missing. */
    async setScene(worldId, scene) {
      const old = maps.get(worldId);
      const same = old?.sceneId === scene.sceneId;
      const map = { ...scene, worldId, syncedAt: new Date().toISOString(), history: same ? old.history ?? [] : [], streak: same ? old.streak ?? null : null };
      maps.set(worldId, map);
      await save(worldId);
      const dir = await dirOf(worldId);
      const needBackground = !!scene.bgKey && (old?.bgKey !== scene.bgKey || !(await exists(path.join(dir, 'background.img'))));
      const keys = [...new Set((scene.tokens ?? []).map((t) => t.imgKey).filter(Boolean))];
      const needImages = [];
      for (const k of keys) if (!(await exists(path.join(dir, 'tokens', imageFile(k))))) needImages.push(k);
      return { needBackground, needImages };
    },

    async setBackground(worldId, bgKey, buffer) {
      await writeAtomic(path.join(await dirOf(worldId), 'background.img'), buffer);
      const map = maps.get(worldId);
      if (map) {
        map.bgKey = bgKey;
        await save(worldId);
      }
    },

    async addTokenImages(worldId, images) {
      const dir = await dirOf(worldId);
      for (const { key, buffer } of images) await writeAtomic(path.join(dir, 'tokens', imageFile(key)), buffer);
    },

    /** Images for the renderer: { background, tokenImages: Map(imgKey → Buffer) }. */
    async assets(worldId) {
      const map = maps.get(worldId);
      const dir = path.join(root, folderName(worldId));
      const read = (f) => fs.readFile(f).catch(() => null);
      const tokenImages = new Map();
      for (const k of new Set((map?.tokens ?? []).map((t) => t.imgKey).filter(Boolean))) {
        const buf = await read(path.join(dir, 'tokens', imageFile(k)));
        if (buf) tokenImages.set(k, buf);
      }
      return { background: map?.bgKey ? await read(path.join(dir, 'background.img')) : null, tokenImages };
    },

    /** Put a token somewhere (a Discord move, or a queued move re-applied over a fresh upload). */
    async placeToken(worldId, tokenId, x, y) {
      const t = maps.get(worldId)?.tokens?.find((tok) => tok.tokenId === tokenId);
      if (!t) return false;
      t.x = x;
      t.y = y;
      await save(worldId);
      return true;
    },

    /** Record a Discord move (for Undo) and the mover's running total for this turn. */
    async recordMove(worldId, move) {
      const map = maps.get(worldId);
      if (!map) return null;
      const streak = map.streak?.tokenId === move.tokenId ? map.streak : { tokenId: move.tokenId, feet: 0, diagonals: 0 };
      map.streak = { tokenId: move.tokenId, feet: streak.feet + move.feet, diagonals: streak.diagonals + (move.diagonals ?? 0), path: move.path ?? null };
      map.history = [...(map.history ?? []), move].slice(-HISTORY);
      await save(worldId);
      return map.streak;
    },

    /** Take back a move from the history (the newest one this user may undo). */
    async popMove(worldId, canUndo) {
      const map = maps.get(worldId);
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

    view(messageId) {
      if (!views.has(messageId)) views.set(messageId, { zoom: 'near', picks: {} });
      return views.get(messageId);
    },

    async remove(worldId) {
      if (!maps.delete(worldId)) return false;
      await fs.rm(path.join(root, folderName(worldId)), { recursive: true, force: true });
      return true;
    },
  };
}
