import { MODULE_ID, getSetting, setSetting, isPrimaryGM } from './settings.js';
import { botRequest, notifyOnce } from './api.js';
import { rollChatData, findExisting, outcomeHtml, rollFlags } from './lib/chat.js';

const INTERVAL_MS = 60_000;
let running = false;

async function upsertMessage(roll) {
  const actor = roll.actorId ? game.actors.get(roll.actorId) : null;
  // Secret rolls are GM-only whispers, so the outcome can sit in the content.
  // Public cards leave DC/degree out; the render hook below shows them to GMs only.
  const { flavor, content } = rollChatData(roll, actor?.name ?? null, { showOutcome: !!roll.secret });
  const judged = roll.needs === 'dc' || roll.needs === 'difficulty';
  const flags = {
    [MODULE_ID]: {
      rollId: roll.id,
      group: roll.group ?? null,
      rule: roll.rule ?? null,
      dc: judged ? roll.dc ?? null : null,
      difficulty: roll.difficulty ?? null,
      outcome: roll.outcome ?? null,
      degree: roll.degree ?? null,
    },
  };
  const existing = findExisting(game.messages.contents, roll.id);
  if (existing) {
    await existing.update({ flavor, content, flags });
    return;
  }
  const data = {
    flavor,
    content,
    speaker: actor ? ChatMessage.getSpeaker({ actor }) : { alias: roll.userName ?? 'Discord' },
    flags,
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
    const world = game.world.id;
    const { rolls } = await botRequest('GET', `/api/rolls?world=${encodeURIComponent(world)}&after=${after}`);
    if (!rolls?.length) return 0;
    for (const roll of rolls) await upsertMessage(roll);
    const upToId = Math.max(after, ...rolls.map((r) => r.id));
    await botRequest('POST', '/api/rolls/ack', { world, upToId, rolls: rolls.map((r) => ({ id: r.id, version: r.version ?? 0 })) });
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

/** Show DC/degree on public Discord-roll cards to GMs only. */
export function initOutcomeForGMs() {
  Hooks.on('renderChatMessageHTML', (message, html) => {
    const f = rollFlags(message);
    if (!f || message.blind || !game.user.isGM) return;
    const card = html.querySelector('.discord-roller-chat');
    // Cards imported before group/rule were stored: read the group from the card header.
    const group = f.group ?? card?.querySelector('.dr-kind')?.textContent?.trim();
    const outcome = outcomeHtml({ ...f, group }, { gmOnly: true });
    if (!outcome) return;
    if (!card || card.querySelector('.dr-outcome')) return;
    card.querySelector('.dr-total')?.insertAdjacentHTML('afterend', outcome);
  });
}

export function initImporter() {
  tick();
  setInterval(tick, INTERVAL_MS);
}
