import Fastify from 'fastify';
import { completeImage } from './image-check.js';
import cors from '@fastify/cors';
import { timingSafeEqual } from 'node:crypto';
import { snapshotAgeDays } from './actors.js';
import { RULES } from './rules.js';
import { registerAssistantRoutes } from './assistant/routes.js';

const SNAPSHOT_LIMIT = 1_048_576;
const SEARCH_PART_LIMIT = 4 * 1_048_576;

const str = (v, n) => (typeof v === 'string' && v.trim() ? v.slice(0, n) : undefined);
/** Keep only the fields /search shows, with sane lengths. Null when the entry has no id or name. */
function cleanEntry(e) {
  const id = str(e?.id, 100);
  const name = str(e?.name, 200);
  if (!id || !name) return null;
  const entry = { id, name };
  for (const [k, n] of [['pack', 100], ['subtitle', 100], ['rarity', 30], ['img', 500], ['source', 200], ['type', 50]]) {
    const v = str(e[k], n);
    if (v) entry[k] = v;
  }
  if (Array.isArray(e.traits)) entry.traits = e.traits.map((t) => str(t, 40)).filter(Boolean).slice(0, 20);
  if (Array.isArray(e.meta)) {
    entry.meta = e.meta
      .filter((m) => Array.isArray(m) && str(m[0], 40) && str(m[1], 300))
      .map(([k, v]) => [k.slice(0, 40), v.slice(0, 300)])
      .slice(0, 12);
  }
  const text = str(e.text, 6000);
  if (text) entry.text = text;
  return entry;
}

function tokenMatches(header, token) {
  const expected = Buffer.from(`Bearer ${token}`);
  const given = Buffer.from(String(header ?? ''));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** HTTP API used by the Foundry module. Not listening; caller calls .listen(). */
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

const angleOf = (v) => (num(v) !== null && v > 0 && v < 360 ? v : 360);
const colorOf = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : null);

/** The scene fields /map uses, checked. Null when it isn't a usable square-grid scene. */
function cleanScene(s) {
  const size = num(s?.grid?.size);
  const rect = s?.rect ?? {};
  if (!str(s?.sceneId, 100) || !size || size < 10 || [rect.x, rect.y, rect.width, rect.height].some((v) => num(v) === null) || rect.width <= 0 || rect.height <= 0) return null;
  if ((rect.width / size) * (rect.height / size) > 250_000) return null;
  return {
    sceneId: s.sceneId.slice(0, 100),
    name: str(s.name, 200) ?? 'Scene',
    grid: { size, distance: num(s.grid.distance) ?? 5, units: str(s.grid.units, 20) ?? 'ft', diagonals: num(s.grid.diagonals) ?? 4 },
    rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
    walls: (Array.isArray(s.walls) ? s.walls : []).filter((w) => Array.isArray(w) && w.length === 4 && w.every((v) => num(v) !== null)).slice(0, 20_000),
    senseWalls: (Array.isArray(s.senseWalls) ? s.senseWalls : [])
      .filter((w) => Array.isArray(w) && w.length === 7 && w.every((v) => num(v) !== null))
      .map((w) => [w[0], w[1], w[2], w[3], ...w.slice(4).map((v) => Math.max(0, Math.min(2, Math.round(v))))])
      .slice(0, 20_000),
    vision: s.vision && typeof s.vision === 'object'
      ? { enabled: !!s.vision.enabled, fog: !!s.vision.fog, lit: s.vision.lit !== false, darkness: Math.max(0, Math.min(1, num(s.vision.darkness) ?? 0)) }
      : { enabled: false, fog: false, lit: true, darkness: 0 },
    lights: (Array.isArray(s.lights) ? s.lights : [])
      .filter((l) => num(l?.x) !== null && num(l.y) !== null && num(l.dim) > 0)
      .slice(0, 500)
      .map((l) => ({ x: l.x, y: l.y, dim: l.dim, bright: Math.max(0, num(l.bright) ?? 0), angle: angleOf(l.angle), rotation: num(l.rotation) ?? 0, color: colorOf(l.color), negative: !!l.negative, walls: l.walls !== false })),
    fogKey: str(s.fogKey, 100) ?? null,
    tokens: (Array.isArray(s.tokens) ? s.tokens : [])
      .filter((t) => str(t?.tokenId, 100) && num(t.x) !== null && num(t.y) !== null)
      .slice(0, 300)
      .map((t) => ({
        tokenId: t.tokenId,
        actorId: str(t.actorId, 100) ?? null,
        name: str(t.name, 100) ?? '?',
        x: t.x,
        y: t.y,
        w: Math.min(10, Math.max(0.5, num(t.w) ?? 1)),
        h: Math.min(10, Math.max(0.5, num(t.h) ?? 1)),
        disposition: Math.max(-2, Math.min(1, Math.round(num(t.disposition) ?? 0))),
        imgKey: str(t.imgKey, 500) ?? null,
        speed: num(t.speed),
        pc: !!t.pc,
        gmName: str(t.gmName, 100) ?? null,
        sees: !!t.sees,
        visionR: num(t.visionR) === -1 ? -1 : Math.max(0, num(t.visionR) ?? 0),
        sightAngle: angleOf(t.sightAngle),
        rotation: num(t.rotation) ?? 0,
        light: num(t.light?.dim) > 0 ? { dim: t.light.dim, bright: Math.max(0, num(t.light.bright) ?? 0), angle: angleOf(t.light.angle), color: colorOf(t.light.color) } : null,
        senses: (Array.isArray(t.senses) ? t.senses : [])
          .filter((m) => typeof m?.id === 'string' && m.id.length <= 50 && (num(m.range) === -1 || num(m.range) > 0))
          .slice(0, 8)
          .map((m) => ({ id: m.id, range: m.range })),
        owners: (Array.isArray(t.owners) ? t.owners : []).filter((id) => typeof id === 'string' && /^\d{17,20}$/.test(id)).slice(0, 20),
      })),
    bgKey: str(s.bgKey, 500) ?? null,
  };
}

/** Base64 image data → Buffer, only for JPEG, PNG and WebP. */
function imageBuffer(data) {
  if (typeof data !== 'string') return null;
  const buf = Buffer.from(data.replace(/^data:[^,]*,/, ''), 'base64');
  const jpeg = buf[0] === 0xff && buf[1] === 0xd8;
  const png = buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG';
  const webp = buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP';
  return (jpeg || png || webp) && completeImage(buf) ? buf : null;
}

export function buildServer({ store, search = null, maps = null, assistant = null, token, origin, logger = false, onActionsDone = () => {} }) {
  const app = Fastify({ logger, bodyLimit: SNAPSHOT_LIMIT });
  const origins = String(origin ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  app.register(cors, { origin: origins, methods: ['GET', 'POST', 'DELETE'], allowedHeaders: ['authorization', 'content-type'] });

  const requireAuth = async (req, reply) => {
    if (!tokenMatches(req.headers.authorization, token)) return reply.code(401).send({ error: 'unauthorized' });
  };

  app.get('/api/health', async () => ({
    ok: true,
    worlds: store.listSnapshots().map((s) => ({ worldId: s.worldId, worldTitle: s.worldTitle, system: s.system, snapshotAgeDays: snapshotAgeDays(s) })),
  }));

  app.post('/api/snapshot', { preHandler: requireAuth, bodyLimit: SNAPSHOT_LIMIT }, async (req, reply) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || body.version !== 2 || typeof body.worldId !== 'string' || !Array.isArray(body.actors)) {
      return reply.code(400).send({ error: 'snapshot must be version 2 with a worldId and an actors array' });
    }
    for (const actor of body.actors) {
      for (const r of actor.rollables ?? []) {
        if (!RULES.has(r.rule)) return reply.code(400).send({ error: `unknown rule "${r.rule}" on ${actor.name}: ${r.label}` });
      }
    }
    await store.setSnapshot(body);
    return { ok: true };
  });

  app.get('/api/actions', { preHandler: requireAuth }, async (req, reply) => {
    const world = req.query.world;
    if (!world) return reply.code(400).send({ error: 'world is required' });
    return { actions: store.pendingActions(String(world)) };
  });

  app.post('/api/actions/ack', { preHandler: requireAuth }, async (req, reply) => {
    const world = req.body?.world;
    if (typeof world !== 'string' || !world) return reply.code(400).send({ error: 'world is required' });
    const done = await store.ackActions(world, Array.isArray(req.body?.results) ? req.body.results : []);
    try {
      await onActionsDone(done);
    } catch (err) {
      req.log?.warn?.(err);
    }
    return { ok: true };
  });

  app.delete('/api/snapshot/:world', { preHandler: requireAuth }, async (req) => {
    await search?.remove(req.params.world);
    await maps?.remove(req.params.world);
    return { ok: true, removed: await store.removeSnapshot(req.params.world) };
  });

  // /map: the active scene (light, often), then its background and token images when the bot lacks them.
  app.post('/api/map/scene', { preHandler: requireAuth, bodyLimit: SEARCH_PART_LIMIT }, async (req, reply) => {
    const { world, scene, active } = req.body ?? {};
    if (!maps) return reply.code(404).send({ error: 'maps are not enabled' });
    const clean = cleanScene(scene);
    if (!str(world, 200) || !clean) return reply.code(400).send({ error: 'world and a square-grid scene (sceneId, grid.size, rect) are required' });
    // A scene switch made in Discord that Foundry hasn't applied yet wins over Foundry's active scene.
    const pending = store.pendingActions(world);
    const switchTo = pending.filter((a) => a.type === 'activateScene').at(-1)?.sceneId;
    const current = switchTo ? switchTo === clean.sceneId : !!active;
    const need = await maps.setScene(world, clean, { current });
    if (switchTo) await maps.setCurrent(world, switchTo);
    // Moves made in Discord that Foundry hasn't applied yet stay where Discord put them.
    for (const a of pending.filter((x) => x.type === 'moveToken' && x.sceneId === clean.sceneId)) await maps.placeToken(world, a.tokenId, a.x, a.y, clean.sceneId);
    return { ok: true, ...need };
  });

  app.post('/api/map/background', { preHandler: requireAuth, bodyLimit: 3 * SEARCH_PART_LIMIT }, async (req, reply) => {
    const { world, sceneId, bgKey, data } = req.body ?? {};
    if (!maps) return reply.code(404).send({ error: 'maps are not enabled' });
    const buf = imageBuffer(data);
    if (!str(world, 200) || !str(sceneId, 100) || !str(bgKey, 500) || !buf) return reply.code(400).send({ error: 'world, sceneId, bgKey and a JPEG, PNG or WebP image are required' });
    await maps.setBackground(world, sceneId, bgKey, buf);
    return { ok: true };
  });

  /** The players' explored areas from Foundry's fog of war (white = explored), added to the bot's. */
  app.post('/api/map/fog', { preHandler: requireAuth, bodyLimit: 3 * SEARCH_PART_LIMIT }, async (req, reply) => {
    const { world, sceneId, fogKey, data } = req.body ?? {};
    if (!maps) return reply.code(404).send({ error: 'maps are not enabled' });
    const buf = imageBuffer(data);
    if (!str(world, 200) || !str(sceneId, 100) || !str(fogKey, 100) || !buf) return reply.code(400).send({ error: 'world, sceneId, fogKey and a PNG, JPEG or WebP image are required' });
    if (!(await maps.importFog(world, sceneId, fogKey, buf))) return reply.code(404).send({ error: 'unknown scene' });
    return { ok: true };
  });

  app.post('/api/map/scenes', { preHandler: requireAuth }, async (req, reply) => {
    const { world, sceneIds } = req.body ?? {};
    if (!maps) return reply.code(404).send({ error: 'maps are not enabled' });
    if (!str(world, 200) || !Array.isArray(sceneIds)) return reply.code(400).send({ error: 'world and a sceneIds array are required' });
    await maps.keepScenes(world, sceneIds.filter((id) => typeof id === 'string'));
    return { ok: true, scenes: maps.list(world).length };
  });

  app.post('/api/map/images', { preHandler: requireAuth, bodyLimit: SEARCH_PART_LIMIT }, async (req, reply) => {
    const { world, images } = req.body ?? {};
    if (!maps) return reply.code(404).send({ error: 'maps are not enabled' });
    if (!str(world, 200) || !Array.isArray(images)) return reply.code(400).send({ error: 'world and an images array are required' });
    const ok = images.map((i) => ({ key: str(i?.key, 500), buffer: imageBuffer(i?.data) })).filter((i) => i.key && i.buffer);
    await maps.addTokenImages(world, ok);
    return { ok: true, stored: ok.length };
  });

  // /search: Foundry uploads the searchable compendiums pack by pack, in parts, then calls finish.
  app.post('/api/search/part', { preHandler: requireAuth, bodyLimit: SEARCH_PART_LIMIT }, async (req, reply) => {
    const { world, pack, part, entries } = req.body ?? {};
    if (!search) return reply.code(404).send({ error: 'search is not enabled' });
    if (!str(world, 200) || !str(pack, 200) || !Number.isInteger(part) || part < 0 || !Array.isArray(entries)) {
      return reply.code(400).send({ error: 'world, pack, part (0, 1, …) and an entries array are required' });
    }
    await search.putPart(world, { pack, part, entries: entries.map(cleanEntry).filter(Boolean) });
    return { ok: true };
  });

  app.post('/api/search/finish', { preHandler: requireAuth }, async (req, reply) => {
    const { world, packs } = req.body ?? {};
    if (!search) return reply.code(404).send({ error: 'search is not enabled' });
    if (!str(world, 200) || !Array.isArray(packs)) return reply.code(400).send({ error: 'world and a packs array are required' });
    return { ok: true, ...(await search.finish(world, packs.filter((p) => typeof p === 'string'))) };
  });

  app.get('/api/rolls', { preHandler: requireAuth }, async (req, reply) => {
    const world = req.query.world;
    if (!world) return reply.code(400).send({ error: 'world is required' });
    return { rolls: store.rollsForImport(String(world), Number(req.query.after) || 0) };
  });

  app.post('/api/rolls/ack', { preHandler: requireAuth }, async (req, reply) => {
    const world = req.body?.world;
    const upToId = Number(req.body?.upToId);
    if (typeof world !== 'string' || !world) return reply.code(400).send({ error: 'world is required' });
    if (!Number.isInteger(upToId)) return reply.code(400).send({ error: 'upToId must be an integer' });
    await store.ack(world, upToId, Array.isArray(req.body?.rolls) ? req.body.rolls : undefined);
    return { ok: true };
  });

  if (assistant) registerAssistantRoutes(app, { assistant, requireAuth });

  return app;
}
