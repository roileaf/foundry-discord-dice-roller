import { DiceError } from './dice.js';
import { degreeOf, DEGREE_LABELS } from './degree.js';
import { resolveActor, getStat, listStats, snapshotAgeDays } from './actors.js';
import { checkRoll, strikeRoll, damageRoll, spellAttackRoll, freeRoll } from './rolls.js';
import { publicRollEmbed, gmDmEmbed, revealText } from './embeds.js';

export const EPHEMERAL = 64; // MessageFlags.Ephemeral

const SECRET_TEXT = '🤫 Rolled secretly; the GM has the result.';
const ERRORS = {
  'no-snapshot': 'No character data yet — your GM needs to open Foundry once with the Discord Roller module enabled.',
  'not-gm': 'Only GMs can do that.',
  'unknown-pc': "That PC isn't in the synced data.",
  'unknown-stat': "Your character doesn't have that stat. Pick one from the list.",
  'unknown-strike': "Your character doesn't have that weapon. Pick one from the list.",
  'no-spellcasting': "Your character doesn't have that spellcasting.",
  'no-damage': 'That weapon has no damage formula.',
  'channel': "Rolling isn't enabled in this channel.",
};

class UserError extends Error {}

const BUTTON = 2;
const ROW = 1;
const button = (custom_id, label, style = 1, emoji) => ({ type: BUTTON, style, label, custom_id, ...(emoji ? { emoji: { name: emoji } } : {}) });
const row = (...buttons) => ({ type: ROW, components: buttons });
const isD20 = (roll) => roll.natural !== undefined;

export function createHandlers({ store, gmIds, allowedChannels = null, rng = Math.random, client, log = console }) {
  const isGm = (id) => gmIds.has(id);
  const ageDays = () => snapshotAgeDays(store.getSnapshot());
  const actorById = (actorId) => store.getSnapshot()?.actors?.find((a) => a.actorId === actorId) ?? null;
  const userName = (i) => i.user.displayName ?? i.user.globalName ?? i.user.username;
  const messageUrl = (roll) => (roll.messageId ? `https://discord.com/channels/${roll.guildId}/${roll.channelId}/${roll.messageId}` : null);

  function fail(code, userId) {
    if (code === 'not-linked') throw new UserError(`You're not linked to a character. Ask your GM to link Discord ID \`${userId}\`.`);
    throw new UserError(ERRORS[code] ?? 'Something went wrong.');
  }

  function actorFor(i, { allowPc = true } = {}) {
    const pcActorId = allowPc ? i.options.getString('pc') : null;
    const res = resolveActor(store.getSnapshot(), i.user.id, { gmIds, pcActorId: pcActorId || undefined });
    if (res.error) fail(res.error, i.user.id);
    return res.actor;
  }

  function attempt(fn) {
    try {
      return fn();
    } catch (err) {
      if (err instanceof DiceError) throw new UserError(`Bad formula: ${err.message}`);
      if (ERRORS[err.message]) fail(err.message);
      throw err;
    }
  }

  function gmDmPayload(roll) {
    const actor = actorById(roll.actorId);
    const buttons = [];
    if (isD20(roll) && (roll.dc === undefined || roll.dc === null)) buttons.push(button(`dr:setdc:${roll.id}`, 'Set DC', 1, '🎯'));
    if (isD20(roll) && !roll.secret && !roll.revealed) buttons.push(button(`dr:reveal:${roll.id}`, 'Reveal outcome', 2, '📢'));
    return { embeds: [gmDmEmbed(roll, actor, messageUrl(roll), { userName: roll.userName })], components: buttons.length ? [row(...buttons)] : [] };
  }

  async function sendGmDms(roll) {
    const payload = gmDmPayload(roll);
    const results = await Promise.allSettled(
      [...gmIds].map(async (userId) => {
        const user = await client.users.fetch(userId);
        const msg = await user.send(payload);
        return { userId, channelId: msg.channelId, messageId: msg.id };
      }),
    );
    const gmDms = [];
    for (const r of results) {
      if (r.status === 'fulfilled') gmDms.push(r.value);
      else log.warn?.(`[discord-roller] GM DM failed: ${r.reason?.message ?? r.reason}`);
    }
    await store.updateRoll(roll.id, { gmDms });
  }

  async function refreshGmDms(roll) {
    const payload = gmDmPayload(roll);
    await Promise.allSettled(
      (roll.gmDms ?? []).map(async (dm) => {
        const channel = await client.channels.fetch(dm.channelId);
        await channel.messages.edit(dm.messageId, payload);
      }),
    );
  }

  /** Store a roll, post it (public or secret), DM GMs when relevant. */
  async function postRoll(i, partial, { secret = false, components = (/* id */) => [], dmGms = true } = {}) {
    const roll = await store.addRoll({ ...partial, secret, discordId: i.user.id, userName: userName(i), guildId: i.guildId, channelId: i.channelId });
    if (secret) {
      await i.reply({ content: SECRET_TEXT, flags: EPHEMERAL });
    } else {
      const actor = actorById(roll.actorId);
      const embed = publicRollEmbed(roll, actor, actor ? ageDays() : null, { userName: roll.userName });
      const comps = components(roll.id);
      await i.reply({ embeds: [embed], ...(comps.length ? { components: comps } : {}) });
      const msg = await i.fetchReply();
      await store.updateRoll(roll.id, { messageId: msg.id });
    }
    if (dmGms || secret) await sendGmDms(store.getRoll(roll.id));
    return store.getRoll(roll.id);
  }

  function inAllowedChannel(i) {
    if (!allowedChannels) return true;
    return allowedChannels.has(i.channelId) || (i.channel?.parentId && allowedChannels.has(i.channel.parentId));
  }

  const commandHandlers = {
    async check(i) {
      const actor = actorFor(i);
      const partial = attempt(() => checkRoll(actor, i.options.getString('stat'), { modifier: i.options.getInteger('modifier') ?? 0, rng }));
      await postRoll(i, partial, { secret: !!i.options.getBoolean('secret') });
    },
    async strike(i) {
      const actor = actorFor(i);
      const partial = attempt(() => strikeRoll(actor, i.options.getString('weapon'), { map: i.options.getInteger('map') ?? 1, modifier: i.options.getInteger('modifier') ?? 0, rng }));
      await postRoll(i, partial, { components: (id) => [row(button(`dr:dmg:${id}`, 'Damage', 1, '🩸'), button(`dr:crit:${id}`, 'Critical', 4, '💥'))] });
    },
    async spell(i) {
      const actor = actorFor(i);
      const entryName = i.options.getString('entry');
      if (i.options.getString('mode') === 'dc') {
        const entries = actor.spellcasting ?? [];
        const entry = entryName ? entries.find((e) => e.name === entryName) : entries[0];
        if (!entry) fail('no-spellcasting');
        await i.reply({ embeds: [{ title: `${actor.name} — ${entry.name}`, description: `Spell DC **${entry.dc}**` }] });
        return;
      }
      const partial = attempt(() => spellAttackRoll(actor, { entry: entryName || undefined, modifier: i.options.getInteger('modifier') ?? 0, rng }));
      await postRoll(i, partial);
    },
    async r(i) {
      const partial = attempt(() => freeRoll(i.options.getString('formula'), { rng }));
      await postRoll(i, partial, { secret: !!i.options.getBoolean('secret'), dmGms: false });
    },
    async request(i) {
      if (!isGm(i.user.id)) fail('not-gm');
      const target = i.options.getUser('player');
      const res = resolveActor(store.getSnapshot(), target.id, { gmIds });
      if (res.error === 'not-linked') throw new UserError(`<@${target.id}> isn't linked to a character.`);
      if (res.error) fail(res.error);
      const stat = getStat(res.actor, i.options.getString('stat'));
      if (!stat) throw new UserError(`${res.actor.name} doesn't have that stat.`);
      const dc = i.options.getInteger('dc');
      const request = await store.addRequest({
        gmDiscordId: i.user.id,
        targetDiscordId: target.id,
        actorId: res.actor.actorId,
        stat: stat.key,
        dc: dc ?? null,
        secret: !!i.options.getBoolean('secret'),
        guildId: i.guildId,
        channelId: i.channelId,
      });
      await i.reply({
        content: `🎲 <@${target.id}>, roll **${stat.label}**`,
        components: [row(button(`dr:req:${request.id}`, `Roll ${stat.label}`, 3, '🎲'))],
        allowedMentions: { users: [target.id] },
      });
      const msg = await i.fetchReply();
      await store.updateRequest(request.id, { messageId: msg.id });
    },
    async link(i) {
      const res = resolveActor(store.getSnapshot(), i.user.id, { gmIds });
      const pc = res.actor ? `You're linked to **${res.actor.name}**.` : "You're not linked to a character yet — give this ID to your GM.";
      await i.reply({ content: `Your Discord ID is \`${i.user.id}\`. ${pc}`, flags: EPHEMERAL });
    },
  };

  const buttonHandlers = {
    async dmg(i, id) {
      return rollDamage(i, id, false);
    },
    async crit(i, id) {
      return rollDamage(i, id, true);
    },
    async req(i, id) {
      const request = store.getRequest(id);
      if (!request) throw new UserError('That request no longer exists.');
      if (request.targetDiscordId !== i.user.id && !isGm(i.user.id)) throw new UserError('This roll is for someone else.');
      if (request.rolledRollId) throw new UserError('You already rolled this one.');
      const actor = actorById(request.actorId);
      if (!actor) fail('unknown-pc');
      await store.updateRequest(id, { rolledRollId: -1 }); // claim before awaiting, blocks double clicks
      let roll;
      try {
        const partial = attempt(() => checkRoll(actor, request.stat, { dc: request.dc ?? undefined, rng }));
        roll = await postRoll(i, { ...partial, requestId: request.id }, { secret: request.secret });
      } catch (err) {
        await store.updateRequest(id, { rolledRollId: null });
        throw err;
      }
      await store.updateRequest(id, { rolledRollId: roll.id });
      try {
        await i.message?.edit({ components: [] });
      } catch (err) {
        log.warn?.('[discord-roller] could not remove request button', err?.message);
      }
    },
    async setdc(i, id) {
      if (!isGm(i.user.id)) fail('not-gm');
      if (!store.getRoll(id)) throw new UserError('That roll no longer exists.');
      await i.showModal({
        title: 'Set DC',
        custom_id: `dr:dc:${id}`,
        components: [row({ type: 4, custom_id: 'dc', label: 'DC', style: 1, required: true, max_length: 3 })],
      });
    },
    async reveal(i, id) {
      if (!isGm(i.user.id)) fail('not-gm');
      const roll = store.getRoll(id);
      if (!roll) throw new UserError('That roll no longer exists.');
      if (roll.secret) throw new UserError("Secret rolls can't be revealed in the thread.");
      if (roll.degree === undefined || roll.degree === null) throw new UserError('Set a DC first.');
      if (roll.revealed) throw new UserError('Already revealed.');
      await i.deferReply({ flags: EPHEMERAL });
      // Claim before awaiting Discord so a second click (or second GM) can't post twice.
      const updated = await store.updateRoll(id, { revealed: true });
      try {
        const channel = await client.channels.fetch(roll.channelId);
        await channel.send({ content: revealText(roll), reply: { messageReference: roll.messageId, failIfNotExists: false } });
      } catch (err) {
        await store.updateRoll(id, { revealed: false });
        if (err?.code === 50001 || err?.code === 50013) {
          log.warn?.(`[discord-roller] reveal blocked by permissions in channel ${roll.channelId}: ${err.message}`);
          throw new UserError(
            "I can't post in that channel. Give the bot View Channel, Send Messages, Send Messages in Threads and Read Message History there " +
              '(re-invite it with the link in the bot README, or edit the channel/role permissions). For a private thread, add the bot to the thread.',
          );
        }
        throw err;
      }
      await i.editReply({ content: `Posted: ${revealText(roll)}` });
      await refreshGmDms(updated);
    },
  };

  async function rollDamage(i, id, critical) {
    const strike = store.getRoll(id);
    if (!strike) throw new UserError('That roll no longer exists.');
    if (strike.discordId !== i.user.id && !isGm(i.user.id)) throw new UserError('Only the person who rolled the Strike (or a GM) can roll its damage.');
    const actor = actorById(strike.actorId);
    if (!actor) fail('unknown-pc');
    const partial = attempt(() => damageRoll(actor, strike.strikeSlug, { critical, rng }));
    await postRoll(i, partial, { dmGms: false });
  }

  async function guard(i, fn) {
    try {
      await fn();
    } catch (err) {
      const content = err instanceof UserError ? err.message : 'Something went wrong.';
      if (!(err instanceof UserError)) log.error?.('[discord-roller]', err);
      const payload = { content, flags: EPHEMERAL };
      try {
        if (i.deferred && !i.replied) await i.editReply({ content });
        else if (i.replied) await i.followUp(payload);
        else await i.reply(payload);
      } catch (replyErr) {
        log.error?.('[discord-roller] could not report error', replyErr);
      }
    }
  }

  return {
    onCommand: (i) =>
      guard(i, async () => {
        const handler = commandHandlers[i.commandName];
        if (!handler) return;
        if (!inAllowedChannel(i)) fail('channel');
        await handler(i);
      }),

    onButton: (i) =>
      guard(i, async () => {
        const [prefix, action, id] = String(i.customId).split(':');
        if (prefix !== 'dr' || !buttonHandlers[action]) return;
        await buttonHandlers[action](i, Number(id));
      }),

    onModal: (i) =>
      guard(i, async () => {
        const [prefix, action, id] = String(i.customId).split(':');
        if (prefix !== 'dr' || action !== 'dc') return;
        if (!isGm(i.user.id)) fail('not-gm');
        const roll = store.getRoll(Number(id));
        if (!roll) throw new UserError('That roll no longer exists.');
        const raw = String(i.fields.getTextInputValue('dc') ?? '').trim();
        if (!/^\d{1,2}$/.test(raw)) throw new UserError('DC must be a number from 0 to 99.');
        await i.deferReply({ flags: EPHEMERAL });
        const dc = Number(raw);
        const degree = degreeOf(roll.total, dc, roll.natural);
        const updated = await store.updateRoll(roll.id, { dc, degree });
        await i.editReply({ content: `DC ${dc}: **${DEGREE_LABELS[degree]}**` });
        await refreshGmDms(updated);
      }),

    onAutocomplete: async (i) => {
      try {
        const focused = i.options.getFocused(true);
        const query = String(focused.value ?? '').toLowerCase();
        const snapshot = store.getSnapshot();
        let choices = [];
        const own = () => resolveActor(snapshot, i.user.id, { gmIds }).actor;
        if (focused.name === 'pc') {
          if (isGm(i.user.id)) choices = (snapshot?.actors ?? []).map((a) => ({ name: a.name, value: a.actorId }));
        } else if (focused.name === 'stat') {
          let actor;
          if (i.commandName === 'request') actor = resolveActor(snapshot, String(i.options.get('player')?.value ?? ''), { gmIds }).actor;
          else {
            const pc = i.options.getString('pc');
            actor = pc && isGm(i.user.id) ? actorById(pc) : own();
          }
          choices = actor ? listStats(actor).map((s) => ({ name: s.label, value: s.key })) : [];
        } else if (focused.name === 'weapon') {
          const pc = i.options.getString('pc');
          const actor = pc && isGm(i.user.id) ? actorById(pc) : own();
          choices = (actor?.strikes ?? []).map((s) => ({ name: s.label, value: s.slug }));
        } else if (focused.name === 'entry') {
          const pc = i.options.getString('pc');
          const actor = pc && isGm(i.user.id) ? actorById(pc) : own();
          choices = (actor?.spellcasting ?? []).map((e) => ({ name: e.name, value: e.name }));
        }
        await i.respond(choices.filter((c) => c.name.toLowerCase().includes(query)).slice(0, 25));
      } catch (err) {
        log.error?.('[discord-roller] autocomplete failed', err);
      }
    },
  };
}
