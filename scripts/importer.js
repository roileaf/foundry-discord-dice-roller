import { MODULE_ID, getSetting, setSetting, isPrimaryGM } from './settings.js';
import { botRequest, notifyOnce } from './api.js';
import { rollChatData, findExisting } from './lib/chat.js';

const INTERVAL_MS = 60_000;
let running = false;

async function upsertMessage(roll) {
  const actor = roll.actorId ? game.actors.get(roll.actorId) : null;
  const { flavor, content } = rollChatData(roll, actor?.name ?? null);
  const existing = findExisting(game.messages.contents, roll.id);
  if (existing) {
    await existing.update({ flavor, content });
    return;
  }
  const data = {
    flavor,
    content,
    speaker: actor ? ChatMessage.getSpeaker({ actor }) : { alias: roll.userName ?? 'Discord' },
    flags: { [MODULE_ID]: { rollId: roll.id } },
  };
  if (roll.secret) {
    data.whisper = ChatMessage.getWhisperRecipients('GM').map((u) => u.id);
    data.blind = true;
  }
  await ChatMessage.create(data);
}

/** Pull rolls made in Discord into chat. Returns how many were imported or updated. */
export async function importRolls() {
  if (running) return 0;
  running = true;
  try {
    const after = getSetting('lastImportedId') ?? 0;
    const { rolls } = await botRequest('GET', `/api/rolls?after=${after}`);
    if (!rolls?.length) return 0;
    for (const roll of rolls) await upsertMessage(roll);
    const upToId = Math.max(after, ...rolls.map((r) => r.id));
    await botRequest('POST', '/api/rolls/ack', { upToId });
    await setSetting('lastImportedId', upToId);
    return rolls.length;
  } finally {
    running = false;
  }
}

async function tick() {
  if (!isPrimaryGM() || !getSetting('importRolls') || !getSetting('botUrl')) return;
  try {
    await importRolls();
  } catch (err) {
    notifyOnce(err.message);
  }
}

export function initImporter() {
  tick();
  setInterval(tick, INTERVAL_MS);
}
