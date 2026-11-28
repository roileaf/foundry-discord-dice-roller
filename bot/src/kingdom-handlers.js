// /kingdom command, its GM buttons (Apply effects, Fame reroll) and Foundry acks for kingdom actions.
import { activityChoices, skillChoices, kingdomRoll, effectsOf, effectOps, statusLines, notAppliedText, collectPartial, upkeepPartial, eventPartial, endTurnPartial } from './kingdom.js';
import { judge } from './rules.js';
import { manualEffect } from './embeds.js';

const NO_KINGDOM = 'No kingdom synced for this campaign. The GM needs Kingmaker Tools active and **Sync the Kingmaker kingdom** on, then open the world.';
const QUEUED = 'Queued — Foundry applies it within a minute while the world is open in your GM browser.';
const TURN_STEPS = { collect: collectPartial, upkeep: upkeepPartial, event: eventPartial, endturn: endTurnPartial };

const button = (custom_id, label, style, emoji) => ({ type: 2, style, label, custom_id, ...(emoji ? { emoji: { name: emoji } } : {}) });
const row = (...components) => ({ type: 1, components });
/** Activities with a check (the module already drops dc:'none', this is a safety net). */
const hasCheck = (a) => a.dc !== null && a.dc !== undefined && a.dc !== 'none';
const sentToFoundry = (s) => s?.state === 'queued' || s?.state === 'applied';
const LEADER_ORDER = ['ruler', 'counselor', 'emissary', 'general', 'magister', 'treasurer', 'viceroy', 'warden'];
const roleLabel = (role) => role.charAt(0).toUpperCase() + role.slice(1);
const leaderText = (kingdom, role) => {
  const name = kingdom.leaders?.[role]?.name;
  return name ? `${roleLabel(role)}: ${name}` : roleLabel(role);
};

export function createKingdomHandlers({ store, gmIds, rng, isGm, worldFor, snapshotOf, resolveActor, postRoll, refreshGmDms, fail, UserError, ephemeral, log = console }) {
  function kingdomOf(worldId) {
    const kingdom = snapshotOf(worldId)?.kingdom;
    if (!kingdom) throw new UserError(NO_KINGDOM);
    return kingdom;
  }

  /** The linked player's character, or null for a GM without one. */
  function rollerOf(i, worldId) {
    const res = resolveActor(snapshotOf(worldId), i.user.id, { gmIds });
    if (res.actor) return res.actor;
    if (isGm(i.user.id)) return null;
    return fail(res.error, i);
  }

  /** Synced Fame plus the Fame changes Foundry hasn't applied yet (or applied after the last sync). */
  function fameLeft(worldId, kingdom) {
    const syncedAt = Date.parse(snapshotOf(worldId)?.syncedAt ?? 0);
    const change = store
      .actionsFor(worldId, 'kingdom', undefined) // kingdom actions carry no actorId
      .filter((a) => a.state === 'pending' || (a.state === 'applied' && Date.parse(a.appliedAt) > syncedAt))
      .flatMap((a) => a.ops ?? [])
      .filter((op) => op.path === 'fame.now' && typeof op.delta === 'number')
      .reduce((sum, op) => sum + op.delta, 0);
    return (Number(kingdom.fame?.now) || 0) + change;
  }

  function fameButton(worldId, kingdom, partial, secret) {
    if (secret || partial.fortune || !(fameLeft(worldId, kingdom) > 0)) return () => [];
    return (id) => [row(button(`dr:kfame:${id}`, 'Reroll (Fame)', 2, '👑'))];
  }

  /** Kingdom activity rolls since the world's last End Turn. */
  function rollsThisTurn(worldId) {
    const rolls = store.rollsFor(worldId);
    const lastEnd = Math.max(0, ...rolls.filter((r) => r.kind === 'kingdom-endturn').map((r) => r.id));
    return rolls.filter((r) => r.id > lastEnd && r.kind === 'kingdom');
  }

  /** Was this activity already rolled since the world's last End Turn? */
  const doneThisTurn = (worldId, activityId) => rollsThisTurn(worldId).some((r) => r.activityId === activityId);

  /** The leader role this roll is made as: the leader option, else the role the roller's character holds. */
  function leaderOf(i, kingdom, actor) {
    const opt = i.options.getString('leader');
    if (opt) {
      if (!kingdom.leaders?.[opt] || kingdom.leaders[opt].vacant) throw new UserError("That leader role is vacant or isn't synced. Pick a leader from the list.");
      return opt;
    }
    if (!actor) return null;
    return LEADER_ORDER.find((r) => kingdom.leaders?.[r] && !kingdom.leaders[r].vacant && kingdom.leaders[r].actorId === actor.actorId) ?? null;
  }

  /** Name the leader on the roll, and count this leader's kingdom rolls this turn (a Fame reroll keeps the count). */
  function withLeader(partial, worldId, kingdom, role, leaderRoll = null) {
    if (!role) return partial;
    const count = leaderRoll ?? rollsThisTurn(worldId).filter((r) => r.leader === role && !r.rerollOf).length + 1;
    return { ...partial, label: `${partial.label} · ${leaderText(kingdom, role)}`, leader: role, leaderName: kingdom.leaders?.[role]?.name ?? null, leaderRoll: count };
  }

  function groupIndexOf(i, kingdom) {
    const raw = i.options.getString('group');
    if (raw === null || raw === undefined || raw === '') return null;
    const idx = Number(raw);
    if (!Number.isInteger(idx) || !kingdom.groups?.[idx]) throw new UserError("That group isn't synced. Pick one from the list.");
    return idx;
  }

  /** A kingdom check, with the skill bonus shown apart from the situational modifier. */
  function activityPartial(kingdom, activityId, skill, { modifier, groupIndex, leader = null }) {
    const p = kingdomRoll(kingdom, activityId, skill, { modifier, groupIndex, leader, rng });
    const group = groupIndex === null ? null : kingdom.groups[groupIndex];
    return { ...p, baseMod: p.mod - p.modifier, groupIndex, ...(group ? { label: `${p.label} · ${group.name}` } : {}) };
  }

  async function rollActivity(i, worldId, kingdom) {
    const actor = rollerOf(i, worldId);
    const activityId = i.options.getString('activity');
    const act = (kingdom.activities ?? []).find((a) => a.id === activityId);
    if (!act || !hasCheck(act)) throw new UserError("That activity isn't synced. Pick one from the list.");
    const skill = i.options.getString('skill');
    if (!skillChoices(kingdom, activityId).some((c) => c.value === skill)) {
      throw new UserError(`The kingdom can't use that skill for ${act.title}. Pick one from the list.`);
    }
    const groupIndex = groupIndexOf(i, kingdom);
    const secret = !!i.options.getBoolean('secret');
    const role = leaderOf(i, kingdom, actor);
    const partial = withLeader(activityPartial(kingdom, activityId, skill, { modifier: i.options.getInteger('modifier') ?? 0, groupIndex, leader: role }), worldId, kingdom, role);
    if (partial.oncePerRound && doneThisTurn(worldId, activityId)) partial.repeat = true;
    await postRoll(i, partial, { worldId, actorId: actor?.actorId ?? null, secret, components: fameButton(worldId, kingdom, partial, secret) });
  }

  async function command(i) {
    const worldId = worldFor(i);
    const kingdom = kingdomOf(worldId);
    const sub = i.options.getSubcommand();
    if (sub === 'status') {
      // anyone in a linked channel
      const fields = [{ name: 'Not applied by Discord', value: notAppliedText(kingdom), inline: false }];
      await i.reply({ embeds: [{ title: `👑 ${kingdom.name ?? 'Kingdom'}`, description: statusLines(kingdom).join('\n'), color: 0x5865f2, fields }] });
      return;
    }
    if (sub === 'roll') return rollActivity(i, worldId, kingdom);
    const step = TURN_STEPS[sub];
    if (!step) throw new UserError('Unknown kingdom command.');
    if (!isGm(i.user.id)) fail('not-gm');
    let partial = step(kingdom, rng);
    // No dice to show: the card lists what the step will do.
    if (partial.rule === 'info' && !partial.publicResult) partial = { ...partial, publicResult: partial.effects.map((e) => e.label).join(' · ') || 'Nothing to do' };
    await postRoll(i, partial, { worldId, actorId: null });
  }

  function kingdomRollOf(id) {
    const roll = store.getRoll(id);
    if (!roll || !String(roll.kind ?? '').startsWith('kingdom')) throw new UserError('That roll no longer exists.');
    if (roll.rerolled) throw new UserError("This roll was rerolled; apply the new roll's effects.");
    return roll;
  }

  /** Queue the effects at `indices` for Foundry and mark them queued with their rolled labels. */
  async function queueEffects(i, roll, indices) {
    const kingdom = kingdomOf(roll.worldId);
    const effects = effectsOf(roll);
    const states = effects.map((_, idx) => roll.effectStates?.[idx] ?? null);
    for (const idx of indices) {
      let done;
      try {
        done = effectOps(effects[idx], kingdom, rng);
      } catch (err) {
        if (err.message === 'manual-effect') throw new UserError('That effect has to be applied in Foundry.');
        throw err;
      }
      await store.addAction({ worldId: roll.worldId, type: 'kingdom', rollId: roll.id, effectIndex: idx, ops: done.ops });
      states[idx] = { state: 'queued', label: done.label };
    }
    const updated = await store.updateRoll(roll.id, { effectStates: states });
    await i.reply({ content: indices.length > 1 ? `${indices.length} effects queued — Foundry applies them within a minute while the world is open in your GM browser.` : QUEUED, flags: ephemeral });
    await refreshGmDms(updated);
  }

  const buttons = {
    async kapply(i, id, extra) {
      if (!isGm(i.user.id)) fail('not-gm');
      const roll = kingdomRollOf(id);
      const idx = Number(extra);
      const effect = effectsOf(roll)[idx];
      if (!effect) throw new UserError('That effect no longer exists.');
      if (manualEffect(effect)) throw new UserError('That effect has to be applied in Foundry.');
      if (sentToFoundry(roll.effectStates?.[idx])) throw new UserError('Already sent to Foundry.');
      await queueEffects(i, roll, [idx]);
    },

    async kapplyall(i, id) {
      if (!isGm(i.user.id)) fail('not-gm');
      const roll = kingdomRollOf(id);
      const todo = effectsOf(roll)
        .map((effect, idx) => ({ effect, idx }))
        .filter(({ effect, idx }) => !manualEffect(effect) && !sentToFoundry(roll.effectStates?.[idx]))
        .map(({ idx }) => idx);
      if (!todo.length) throw new UserError('Nothing left to apply.');
      await queueEffects(i, roll, todo);
    },

    /** Spend 1 Fame to reroll a kingdom check; the new result is the one that counts. */
    async kfame(i, id) {
      const old = store.getRoll(id);
      if (!old || old.kind !== 'kingdom') throw new UserError('That roll no longer exists.');
      const owner = snapshotOf(old.worldId)?.actors?.find((a) => a.actorId === old.actorId)?.ownerDiscordId;
      if (old.discordId !== i.user.id && owner !== i.user.id && !isGm(i.user.id)) throw new UserError('Only the person who rolled this (or a GM) can reroll it.');
      if (old.fortune) throw new UserError(`${old.label} is a fortune activity, so it can't be rerolled.`);
      if (old.rerollOf) throw new UserError("A reroll can't be rerolled.");
      if (old.rerolled) throw new UserError('This roll was already rerolled.');
      if ((old.effectStates ?? []).some(sentToFoundry)) throw new UserError('Its effects were already sent to Foundry, so it can no longer be rerolled.');
      const kingdom = kingdomOf(old.worldId);
      if (!(kingdom.activities ?? []).some((a) => a.id === old.activityId)) throw new UserError("That activity isn't synced anymore.");
      if (!(fameLeft(old.worldId, kingdom) > 0)) throw new UserError('The kingdom has no Fame left.');

      await store.updateRoll(id, { rerolled: true }); // claim first: blocks double clicks
      await store.addAction({ worldId: old.worldId, type: 'kingdom', rollId: id, ops: [{ path: 'fame.now', delta: -1 }] });
      const fresh = withLeader(activityPartial(kingdom, old.activityId, old.skill, { modifier: old.modifier ?? 0, groupIndex: old.groupIndex ?? null, leader: old.leader ?? null }), old.worldId, kingdom, old.leader ?? null, old.leaderRoll ?? null);
      // Same DC as before (preset, from the group, or set by the GM), judged again.
      const { dc: _dc, presetDc: _preset, degree: _degree, outcome: _outcome, success: _success, ...base } = fresh;
      const partial =
        old.dc === null || old.dc === undefined
          ? { ...base, needs: 'dc' }
          : { ...base, dc: old.dc, needs: null, ...(old.presetDc ? { presetDc: true } : {}), ...judge(base, old.dc) };
      await postRoll(i, { ...partial, rerollOf: id, rerollLabel: 'Fame', ...(old.repeat ? { repeat: true } : {}) },{ worldId: old.worldId, actorId: old.actorId ?? null });
      try {
        await i.message?.edit({ components: [] });
      } catch (err) {
        log.warn?.('[discord-roller] could not remove Fame reroll button', err?.message);
      }
      await refreshGmDms(store.getRoll(id));
    },
  };

  return {
    command,
    buttons,

    /** Choices for a /kingdom option, or null when the option isn't a kingdom one. */
    autocomplete(i, focused) {
      if (!['activity', 'skill', 'group', 'leader'].includes(focused.name)) return null;
      const kingdom = snapshotOf(worldFor(i, { optional: true }))?.kingdom;
      if (!kingdom) return [];
      if (focused.name === 'activity') return activityChoices({ ...kingdom, activities: (kingdom.activities ?? []).filter(hasCheck) }, focused.value);
      if (focused.name === 'skill') return skillChoices(kingdom, i.options.getString('activity'));
      if (focused.name === 'leader') return LEADER_ORDER.filter((r) => kingdom.leaders?.[r] && !kingdom.leaders[r].vacant).map((r) => ({ name: leaderText(kingdom, r).slice(0, 100), value: r }));
      return (kingdom.groups ?? []).map((g, idx) => ({ name: String(g.name).slice(0, 100), value: String(idx) }));
    },

    /** Foundry finished a kingdom action: mark its effect applied/failed on the GM DM. */
    async onAction(a) {
      if (a.effectIndex === undefined || a.effectIndex === null) return; // e.g. a Fame spend
      const roll = store.getRoll(a.rollId);
      if (!roll) return;
      const states = [...(roll.effectStates ?? [])];
      states[a.effectIndex] = { ...(states[a.effectIndex] ?? {}), state: a.state, error: a.error ?? null };
      await refreshGmDms(await store.updateRoll(a.rollId, { effectStates: states }));
    },
  };
}
