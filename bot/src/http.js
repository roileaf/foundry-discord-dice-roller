import Fastify from 'fastify';
import cors from '@fastify/cors';
import { timingSafeEqual } from 'node:crypto';
import { snapshotAgeDays } from './actors.js';

const SNAPSHOT_LIMIT = 1_048_576;

function tokenMatches(header, token) {
  const expected = Buffer.from(`Bearer ${token}`);
  const given = Buffer.from(String(header ?? ''));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** HTTP API used by the Foundry module. Not listening; caller calls .listen(). */
export function buildServer({ store, token, origin, logger = false }) {
  const app = Fastify({ logger, bodyLimit: SNAPSHOT_LIMIT });
  const origins = String(origin ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  app.register(cors, { origin: origins, methods: ['GET', 'POST'], allowedHeaders: ['authorization', 'content-type'] });

  const requireAuth = async (req, reply) => {
    if (!tokenMatches(req.headers.authorization, token)) return reply.code(401).send({ error: 'unauthorized' });
  };

  app.get('/api/health', async () => ({ ok: true, snapshotAgeDays: snapshotAgeDays(store.getSnapshot()) }));

  app.post('/api/snapshot', { preHandler: requireAuth, bodyLimit: SNAPSHOT_LIMIT }, async (req, reply) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || !Array.isArray(body.actors)) {
      return reply.code(400).send({ error: 'snapshot must have an actors array' });
    }
    await store.setSnapshot(body);
    return { ok: true };
  });

  app.get('/api/rolls', { preHandler: requireAuth }, async (req) => ({ rolls: store.rollsForImport(Number(req.query.after) || 0) }));

  app.post('/api/rolls/ack', { preHandler: requireAuth }, async (req, reply) => {
    const upToId = Number(req.body?.upToId);
    if (!Number.isInteger(upToId)) return reply.code(400).send({ error: 'upToId must be an integer' });
    await store.ack(upToId, Array.isArray(req.body?.rolls) ? req.body.rolls : undefined);
    return { ok: true };
  });

  return app;
}
