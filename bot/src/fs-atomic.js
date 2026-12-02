import fs from 'node:fs/promises';

let tmpCounter = 0;

export async function renameWithRetry(from, to) {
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

/** Write a file atomically: temp file in the same directory, then rename over the target. */
export async function writeFileAtomic(file, data) {
  const tmp = `${file}.${process.pid}.${tmpCounter++}.tmp`;
  await fs.writeFile(tmp, data);
  await renameWithRetry(tmp, file);
}
