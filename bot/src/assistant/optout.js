import fs from 'node:fs/promises';
import path from 'node:path';
import { writeFileAtomic } from '../fs-atomic.js';

/** Opted-out Discord user ids, persisted to assistant-optout.json (ids only). */
export async function createOptOutStore(dataDir) {
  await fs.mkdir(dataDir, { recursive: true });
  const file = path.join(dataDir, 'assistant-optout.json');
  let ids = new Set();
  let raw = null;
  try {
    raw = await fs.readFile(file, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  if (raw !== null) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) ids = new Set(parsed.map(String));
    } catch {
      // A corrupt file must not stop the assistant: start empty and keep the bad file for inspection.
      const aside = `${file}.corrupt-${Date.now()}`;
      await fs.rename(file, aside).catch(() => {});
      console.warn(`[squire] assistant: assistant-optout.json was unreadable; starting with no opt-outs (moved to ${path.basename(aside)})`);
    }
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
