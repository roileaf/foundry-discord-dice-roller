import Fastify from 'fastify';
import cors from '@fastify/cors';
import { timingSafeEqual } from 'node:crypto';
import { snapshotAgeDays } from './actors.js';
import { RULES } from './rules.js';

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
export function buildServer({ store, search = null, token, origin, logger = false, onActionsDone = () => {} }) {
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
    return { ok: true, removed: await store.removeSnapshot(req.params.world) };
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

  return app;
}
