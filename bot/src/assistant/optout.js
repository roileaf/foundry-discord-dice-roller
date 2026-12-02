import fs from 'node:fs/promises';
import path from 'node:path';
import { writeFileAtomic } from '../fs-atomic.js';

/** Opted-out Discord user ids, persisted to assistant-optout.json (ids only). */
export async function createOptOutStore(dataDir) {
  await fs.mkdir(dataDir, { recursive: true });
  const file = path.join(dataDir, 'assistant-optout.json');
  let ids = new Set();
  try {
    const parsed = JSON.parse(await fs.readFile(file, 'utf8'));
    if (Array.isArray(parsed)) ids = new Set(parsed.map(String));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }

  let chain = Promise.resolve();
  function persist() {
    const json = JSON.stringify([...ids]);
    const next = chain.then(async () => {
      await writeFileAtomic(file, json);
    });
    chain = next.catch(() => {});
    return next;
  }

  return {
    has: (userId) => ids.has(String(userId)),
    async set(userId, optedOut) {
      if (optedOut) ids.add(String(userId));
      else ids.delete(String(userId));
      await persist();
    },
    list: () => [...ids],
  };
}
