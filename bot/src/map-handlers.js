// /map: the active scene as an image in the channel, with buttons to move tokens (walls, creatures and
// the scene's diagonal rule respected). Moves are queued for Foundry, like damage.
import { cellLabel, cellToXY, findPath, parseCell, stepMove, tokenCell, diagonalsIn, bumpInto, DIRECTIONS } from './map-geometry.js';
import { partyVision, mergeExplored } from './map-vision.js';
import { renderMap } from './map-render.js';
import { movementText } from './map-turn.js';

const NO_MAP = 'No map yet for this campaign. The GM needs **Share scenes with Discord** on in Foundry, then opens the world.';
const ERRORS = {
  wall: 'A wall is in the way.',
  occupied: 'Someone is already there.',
  outside: "That's off the map.",
  unreachable: 'No way to get there: walls or enemies block every path.',
  'no-diagonals': "This scene doesn't allow diagonal moves.",
  'no-token': "That token isn't on the map anymore. Press 🔄 to refresh.",
  bumped: "Something you couldn't see is in the way.",
};
const ARROWS = { nw: '↖️', n: '⬆️', ne: '↗️', w: '⬅️', e: '➡️', sw: '↙️', s: '⬇️', se: '↘️' };
const PF2E = new Set(['pf2e', 'sf2e']);
const NOT_YOURS = "You don't own a token on this map. The GM gives you ownership of a token in Foundry.";
export const GM_TOKEN_MENU = 'dr:mapgm:token:';
export const GM_SCENE_MENU = 'dr:mapgm:scene:';
export const MY_TOKEN_MENU = 'dr:mapmine:';

const btn = (custom_id, { emoji, label, style = 2, disabled = false } = {}) => ({ type: 2, style, custom_id, disabled, ...(label ? { label } : {}), ...(emoji ? { emoji: { name: emoji } } : {}) });
const row = (...components) => ({ type: 1, components });

function ago(iso) {
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (!Number.isFinite(min) || min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 48 * 60) return `${Math.round(min / 60)} h ago`;
  return `${Math.round(min / 1440)} days ago`;
}

/** The streak's movement in the system's terms: "This turn: 30 ft = 2 Strides (2 actions), 20 ft left in this Stride." */
function turnText(map, system) {
  const s = map.streak;
  const t = map.tokens?.find((tok) => tok.tokenId === s?.tokenId);
  if (!s || !t) return '';
  return movementText(system, { feet: s.feet, speed: t.speed, grid: map.grid });
}

const kindOf = (t) => (t.pc ? 'Player character' : t.disposition === -1 ? 'Hostile' : t.disposition === 1 ? 'Friendly' : 'Neutral');
const cellOf = (map, t) => {
  const c = tokenCell(map, t);
  return cellLabel(c.col, c.row);
};

/** The public message's buttons. Token and scene menus live in the private panel (Token…), so real names never show here. */
export function mapComponents(map, view) {
  return [
    row(btn('dr:map:nw', { emoji: ARROWS.nw }), btn('dr:map:n', { emoji: ARROWS.n }), btn('dr:map:ne', { emoji: ARROWS.ne }), btn('dr:map:goto', { emoji: '📍', label: 'Go to…', style: 1 })),
    row(btn('dr:map:w', { emoji: ARROWS.w }), btn('dr:map:refresh', { emoji: '🔄' }), btn('dr:map:e', { emoji: ARROWS.e }), btn('dr:map:undo', { emoji: '↩️', label: 'Undo' })),
    row(btn('dr:map:sw', { emoji: ARROWS.sw }), btn('dr:map:s', { emoji: ARROWS.s }), btn('dr:map:se', { emoji: ARROWS.se }), btn('dr:map:zoom', { emoji: '🔍', label: view.zoom === 'all' ? 'Close up' : 'Whole map' })),
    row(btn('dr:map:token', { emoji: '👤', label: 'Token…' })),
  ];
}

/** GM panel: every token by its real name, and the shared scenes. */
export function gmPanel(map, scenes, publicId, picked) {
  const options = (map.tokens ?? []).slice(0, 25).map((t) => {
    const real = t.gmName || t.name;
    const masked = real !== t.name ? ` · players see "${t.name}"` : '';
    return { label: `${real} (${cellOf(map, t)})`.slice(0, 100), value: t.tokenId, description: `${kindOf(t)}${masked}`.slice(0, 100), ...(t.tokenId === picked ? { default: true } : {}) };
  });
  const rows = [];
  if (options.length) rows.push(row({ type: 3, custom_id: `${GM_TOKEN_MENU}${publicId}`, placeholder: 'Token to move', options }));
  if (scenes.length > 1) {
    const sceneOptions = scenes.slice(0, 25).map((sc) => ({ label: sc.name.slice(0, 100), value: sc.sceneId, ...(sc.sceneId === map.sceneId ? { default: true } : {}) }));
    rows.push(row({ type: 3, custom_id: `${GM_SCENE_MENU}${publicId}`, placeholder: 'Switch scene', options: sceneOptions }));
  }
  rows.push(row(btn('dr:map:gmview', { emoji: '👁️', label: 'Full map (only you)' })));
  const more = (map.tokens?.length ?? 0) > 25 ? ` Only the first 25 of ${map.tokens.length} tokens fit.` : '';
  return { content: `**${map.name}**: pick the token the arrows move, or switch scene.${more}`, components: rows };
}

/** Player panel: only the tokens they own. */
export function playerPanel(map, owned, publicId, picked) {
  const options = owned.slice(0, 25).map((t) => ({ label: `${t.name} (${cellOf(map, t)})`.slice(0, 100), value: t.tokenId, description: kindOf(t), ...(t.tokenId === picked ? { default: true } : {}) }));
  return { content: 'Pick which of your tokens the arrows move.', components: [row({ type: 3, custom_id: `${MY_TOKEN_MENU}${publicId}`, placeholder: 'Your token', options })] };
}

export function gotoModal() {
  return {
    title: 'Move to a square',
    custom_id: 'dr:mapgo',
    components: [{ type: 18, label: 'Square', description: 'Letter and number from the map edges, e.g. F7', component: { type: 4, custom_id: 'cell', style: 1, required: true, max_length: 8, placeholder: 'F7' } }],
  };
}

export function createMapHandlers({ store, maps, isGm, worldFor, snapshotOf, resolveActor, gmIds, UserError, ephemeral, client = null, log = console }) {
  function mapOf(worldId) {
    const map = maps?.get(worldId);
    if (!map) throw new UserError(NO_MAP);
    return map;
  }

  /** The user's linked character (actorId) in this campaign, if any. */
  function linkedActorId(i, worldId) {
    return resolveActor(snapshotOf(worldId), i.user.id, { gmIds }).actor?.actorId ?? null;
  }

  /** Tokens the user may move: owned in Foundry, or their linked character's. */
  function ownedTokens(i, worldId, map) {
    const actorId = linkedActorId(i, worldId);
    const mine = map.tokens.filter((t) => t.owners?.includes(i.user.id) || (actorId && t.actorId === actorId));
    // Their character first.
    return mine.sort((a, b) => Number(b.actorId === actorId && b.pc) - Number(a.actorId === actorId && a.pc));
  }

  /** The user's own character's token on this map, if any. */
  function ownToken(i, worldId, map) {
    return ownedTokens(i, worldId, map)[0] ?? null;
  }

  /** Which token a button press moves: a GM's pick (or their own); a player's pick among the tokens they own. */
  function moverOf(i, worldId, map, view) {
    const picked = view.picks[i.user.id];
    if (isGm(i.user.id)) {
      const t = map.tokens.find((tok) => tok.tokenId === picked) ?? ownToken(i, worldId, map);
      if (!t) throw new UserError('Pick the token to move with **👤 Token…** first.');
      return t;
    }
    const owned = ownedTokens(i, worldId, map);
    const t = owned.find((tok) => tok.tokenId === picked) ?? owned[0];
    if (!t) throw new UserError(NOT_YOURS);
    return t;
  }

  /** Redraw the public map message after a pick in a private panel. */
  async function editPublic(i, publicId, body) {
    try {
      const channel = await client?.channels?.fetch(i.channelId);
      await channel?.messages?.edit(publicId, body);
    } catch (err) {
      log.warn?.(`map: could not update message ${publicId}: ${err.message}`);
    }
  }

  /**
   * The public map: what the party sees (fog of war, unseen tokens left out) when the scene has token vision.
   * `about`: the token the status line is about; when the party can't see it, the status stays out of the channel
   * (hiddenAbout tells the caller to say it privately).
   */
  async function render(worldId, map, view, { focus = null, status = '', about = focus } = {}) {
    const vis = partyVision(map);
    let explored = null;
    if (!vis.all && map.vision?.fog) {
      explored = await mergeExplored(map, vis, await maps.explored(worldId, map.sceneId));
      await maps.setExplored(worldId, map.sceneId, explored);
    }
    const hidden = vis.all ? null : new Set((map.tokens ?? []).filter((t) => !vis.tokenSeen(t.tokenId)).map((t) => t.tokenId));
    const detected = vis.all ? null : new Set((map.tokens ?? []).filter((t) => vis.detected(t.tokenId)).map((t) => t.tokenId));
    const hiddenAbout = !!(about && hidden?.has(about));
    if (focus && hidden?.has(focus)) focus = null;
    if (hiddenAbout) status = '';
    const assets = await maps.assets(worldId);
    const path = focus && map.streak?.tokenId === focus ? map.streak.path : null;
    const image = await renderMap(map, assets, { zoom: view.zoom, focusTokenId: focus, path, vision: vis.all ? null : vis, explored, hidden, detected });
    const system = snapshotOf(worldId)?.system;
    const lines = [status, focus && map.streak?.tokenId === focus ? turnText(map, system) : ''].filter(Boolean);
    const body = {
      embeds: [
        {
          title: `🗺️ ${map.name}`,
          description: lines.join('\n') || 'Move with the arrows, or **Go to…** a square (e.g. F7).',
          image: { url: 'attachment://map.jpg' },
          color: 0x5865f2,
          footer: { text: `Moves reach Foundry when the GM opens the world · scene synced ${ago(map.syncedAt)}` },
        },
      ],
      components: mapComponents(map, view),
      files: [{ attachment: image, name: 'map.jpg' }],
      attachments: [],
      allowedMentions: { parse: [] },
    };
    return { body, hiddenAbout, vis };
  }

  const payload = async (...args) => (await render(...args)).body;

  /** Update the public map; a GM moving a token the party can't see hears about it privately. */
  async function updateWith(i, worldId, map, view, { focus, status, gmStatus }) {
    const { body, hiddenAbout } = await render(worldId, map, view, { focus, status });
    await i.update(body);
    if (hiddenAbout && gmStatus) await i.followUp({ content: `${gmStatus} (out of the party's sight; the channel didn't see it)`, flags: ephemeral });
  }

  /** Tokens a player can't see: they don't steer paths, and moving into one stops the move. GMs know everything. */
  function unseenBy(i, map) {
    if (isGm(i.user.id)) return null;
    const vis = partyVision(map);
    if (vis.all) return null;
    return new Set((map.tokens ?? []).filter((t) => !vis.tokenSeen(t.tokenId)).map((t) => t.tokenId));
  }

  /** Move a token in the bot's copy of the scene, remember it for Undo, and queue it for Foundry. */
  async function applyMove(i, worldId, map, token, res) {
    const from = { x: token.x, y: token.y };
    const to = cellToXY(map, res.to);
    await maps.placeToken(worldId, token.tokenId, to.x, to.y);
    const continuing = map.streak?.tokenId === token.tokenId && map.streak.path?.length;
    const path = continuing ? [...map.streak.path, ...res.path.slice(1)] : res.path;
    await maps.recordMove(worldId, { tokenId: token.tokenId, userId: i.user.id, from, to, feet: res.feet, diagonals: diagonalsIn(res.path), path });
    await store.addAction({ worldId, type: 'moveToken', sceneId: map.sceneId, tokenId: token.tokenId, x: to.x, y: to.y, name: token.name });
    const where = `moved ${res.feet} ft to **${cellLabel(res.to.col, res.to.row)}**.${res.bumped ? ' Stopped: something you couldn\'t see is in the way.' : ''}`;
    return { status: `**${token.name}** ${where}`, gmStatus: `**${token.gmName || token.name}** ${where}` };
  }

  return {
    async command(i) {
      const worldId = worldFor(i);
      const map = mapOf(worldId);
      const focus = ownToken(i, worldId, map)?.tokenId ?? null;
      const view = { zoom: 'near', picks: {} };
      await i.reply(await payload(worldId, map, view, { focus }));
      // Remember this message's zoom once Discord tells us its id.
      try {
        const msg = await i.fetchReply?.();
        if (msg?.id) Object.assign(maps.view(msg.id), view);
      } catch {
        /* the view falls back to defaults */
      }
    },

    async button(i, action) {
      const worldId = worldFor(i);
      const map = mapOf(worldId);
      const view = maps.view(i.message?.id ?? 'none');
      if (action === 'token') {
        const publicId = i.message?.id ?? 'none';
        if (isGm(i.user.id)) return i.reply({ ...gmPanel(map, maps.list(worldId), publicId, view.picks[i.user.id]), flags: ephemeral });
        const owned = ownedTokens(i, worldId, map);
        if (!owned.length) throw new UserError(NOT_YOURS);
        return i.reply({ ...playerPanel(map, owned, publicId, moverOf(i, worldId, map, view).tokenId), flags: ephemeral });
      }
      if (action === 'gmview') {
        if (!isGm(i.user.id)) throw new UserError('Only GMs see the full map.');
        const focus = view.picks[i.user.id] ?? null;
        const image = await renderMap(map, await maps.assets(worldId), { zoom: 'all', focusTokenId: focus, gmNames: true });
        return i.reply({ content: `**${map.name}** as it is: every token, real names, no fog. Only you see this.`, files: [{ attachment: image, name: 'map.jpg' }], flags: ephemeral });
      }
      if (action === 'goto') {
        moverOf(i, worldId, map, view); // fail early if there's nothing to move
        return i.showModal(gotoModal());
      }
      if (action === 'refresh') {
        const focus = view.picks[i.user.id] ?? ownToken(i, worldId, map)?.tokenId ?? null;
        return i.update(await payload(worldId, map, view, { focus }));
      }
      if (action === 'zoom') {
        view.zoom = view.zoom === 'all' ? 'near' : 'all';
        const focus = view.picks[i.user.id] ?? ownToken(i, worldId, map)?.tokenId ?? map.streak?.tokenId ?? null;
        return i.update(await payload(worldId, map, view, { focus }));
      }
      if (action === 'undo') {
        const gm = isGm(i.user.id);
        const move = await maps.popMove(worldId, (m) => gm || m.userId === i.user.id);
        if (!move) throw new UserError('Nothing of yours to undo.');
        const token = map.tokens.find((t) => t.tokenId === move.tokenId);
        if (!token) throw new UserError(ERRORS['no-token']);
        await maps.placeToken(worldId, token.tokenId, move.from.x, move.from.y);
        await store.addAction({ worldId, type: 'moveToken', sceneId: map.sceneId, tokenId: token.tokenId, x: move.from.x, y: move.from.y, name: token.name });
        return updateWith(i, worldId, map, view, { focus: token.tokenId, status: `↩️ Took back **${token.name}**'s last move.`, gmStatus: `↩️ Took back **${token.gmName || token.name}**'s last move` });
      }
      if (!DIRECTIONS[action]) return;
      const token = moverOf(i, worldId, map, view);
      const diagonalsSoFar = map.streak?.tokenId === token.tokenId ? map.streak.diagonals : 0;
      const res = stepMove(map, token.tokenId, action, diagonalsSoFar, { ignore: unseenBy(i, map) });
      if (res.error) throw new UserError(ERRORS[res.error] ?? "Can't move there.");
      return updateWith(i, worldId, map, view, { focus: token.tokenId, ...(await applyMove(i, worldId, map, token, res)) });
    },

    async modal(i) {
      const worldId = worldFor(i);
      const map = mapOf(worldId);
      const view = maps.view(i.message?.id ?? 'none');
      const raw = String(i.fields.getTextInputValue('cell') ?? '');
      const target = parseCell(raw);
      if (!target) throw new UserError(`"${raw.slice(0, 10)}" isn't a square. Use a letter and a number from the map edges, e.g. F7.`);
      const token = moverOf(i, worldId, map, view);
      const ignore = unseenBy(i, map);
      let res = findPath(map, token.tokenId, target, { ignore });
      if (res.error) throw new UserError(res.error === 'occupied' ? 'That square is taken.' : ERRORS[res.error] ?? "Can't move there.");
      if (!res.feet) throw new UserError(`${token.name} is already there.`);
      if (ignore?.size) res = bumpInto(map, token.tokenId, res.path);
      if (!res.feet) throw new UserError(ERRORS.bumped);
      return updateWith(i, worldId, map, view, { focus: token.tokenId, ...(await applyMove(i, worldId, map, token, res)) });
    },

    /** GM switches /map to another shared scene; Foundry activates it when the GM opens the world. */
    async sceneSelect(i) {
      if (!isGm(i.user.id)) throw new UserError('Only GMs switch scenes.');
      const worldId = worldFor(i);
      const sceneId = i.values?.[0];
      if (!(await maps.setCurrent(worldId, sceneId))) throw new UserError("That scene isn't shared anymore. Press 🔄 to refresh.");
      const map = mapOf(worldId);
      await store.addAction({ worldId, type: 'activateScene', sceneId, name: map.name });
      const view = maps.view(i.message?.id ?? 'none');
      view.picks = {};
      const focus = ownToken(i, worldId, map)?.tokenId ?? null;
      return i.update(await payload(worldId, map, view, { focus, status: `Switched to **${map.name}**. Foundry makes it the active scene when the GM opens the world.` }));
    },

    async select(i) {
      if (!isGm(i.user.id)) throw new UserError('Only GMs pick tokens here. The arrows move your own character.');
      const worldId = worldFor(i);
      const map = mapOf(worldId);
      const view = maps.view(i.message?.id ?? 'none');
      const tokenId = i.values?.[0];
      const token = map.tokens.find((t) => t.tokenId === tokenId);
      if (!token) throw new UserError(ERRORS['no-token']);
      view.picks[i.user.id] = tokenId;
      return i.update(await payload(worldId, map, view, { focus: tokenId, status: `Moving **${token.name}**.` }));
    },

    /** A pick in a private panel: dr:mapgm:token:<id>, dr:mapgm:scene:<id> or dr:mapmine:<id>, <id> the public map message. */
    async panelSelect(i) {
      const id = String(i.customId);
      const gmMenu = id.startsWith('dr:mapgm:');
      if (gmMenu && !isGm(i.user.id)) throw new UserError('Only GMs use this menu.');
      const publicId = id.slice(id.lastIndexOf(':') + 1);
      const worldId = worldFor(i);
      const view = maps.view(publicId);
      const value = i.values?.[0];

      if (id.startsWith(GM_SCENE_MENU)) {
        if (!(await maps.setCurrent(worldId, value))) throw new UserError("That scene isn't shared anymore. Press 🔄 to refresh.");
        const map = mapOf(worldId);
        await store.addAction({ worldId, type: 'activateScene', sceneId: value, name: map.name });
        view.picks = {};
        await editPublic(i, publicId, await payload(worldId, map, view, { status: `Switched to **${map.name}**. Foundry makes it the active scene when the GM opens the world.` }));
        return i.update({ ...gmPanel(map, maps.list(worldId), publicId, null), content: `Switched to **${map.name}**. Pick a token to move there.` });
      }

      const map = mapOf(worldId);
      const token = map.tokens.find((t) => t.tokenId === value);
      if (!token) throw new UserError(ERRORS['no-token']);
      if (!gmMenu && !ownedTokens(i, worldId, map).some((t) => t.tokenId === value)) throw new UserError(NOT_YOURS);
      view.picks[i.user.id] = token.tokenId;
      await editPublic(i, publicId, await payload(worldId, map, view, { focus: token.tokenId }));
      const shown = gmMenu ? gmPanel(map, maps.list(worldId), publicId, token.tokenId) : playerPanel(map, ownedTokens(i, worldId, map), publicId, token.tokenId);
      const turn = map.streak?.tokenId === token.tokenId ? ` ${turnText(map, snapshotOf(worldId)?.system)}` : '';
      return i.update({ ...shown, content: `The arrows now move **${gmMenu ? token.gmName || token.name : token.name}**.${turn}` });
    },
  };
}
