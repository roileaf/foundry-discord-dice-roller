import fs from 'node:fs/promises';
import path from 'node:path';

async function renameWithRetry(from, to) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fs.rename(from, to);
    } catch (err) {
      // Windows can briefly lock the target (antivirus, indexer).
      if (attempt >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err;
      await new Promise((r) => setTimeout(r, 20 * (attempt + 1)));
    }
  }
}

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
  let tmpCounter = 0;
  function persist() {
    const json = JSON.stringify([...ids]);
    const next = chain.then(async () => {
      const tmp = `${file}.${process.pid}.${tmpCounter++}.tmp`;
      await fs.writeFile(tmp, json);
      await renameWithRetry(tmp, file);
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
