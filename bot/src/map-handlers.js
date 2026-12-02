// /map: the active scene as an image in the channel, with buttons to move tokens (walls, creatures and
// the scene's diagonal rule respected). Moves are queued for Foundry, like damage.
import { cellLabel, cellToXY, findPath, parseCell, stepMove, tokenCell, diagonalsIn, DIRECTIONS } from './map-geometry.js';
import { renderMap } from './map-render.js';

const NO_MAP = 'No map yet for this campaign. The GM needs **Share scenes with Discord** on in Foundry, then opens the world.';
const ERRORS = {
  wall: 'A wall is in the way.',
  occupied: 'Someone is already there.',
  outside: "That's off the map.",
  unreachable: 'No way to get there: walls or enemies block every path.',
  'no-diagonals': "This scene doesn't allow diagonal moves.",
  'no-token': "That token isn't on the map anymore. Press 🔄 to refresh.",
};
const ARROWS = { nw: '↖️', n: '⬆️', ne: '↗️', w: '⬅️', e: '➡️', sw: '↙️', s: '⬇️', se: '↘️' };
const PF2E = new Set(['pf2e', 'sf2e']);

const btn = (custom_id, { emoji, label, style = 2, disabled = false } = {}) => ({ type: 2, style, custom_id, disabled, ...(label ? { label } : {}), ...(emoji ? { emoji: { name: emoji } } : {}) });
const row = (...components) => ({ type: 1, components });

function ago(iso) {
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (!Number.isFinite(min) || min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 48 * 60) return `${Math.round(min / 60)} h ago`;
  return `${Math.round(min / 1440)} days ago`;
}

/** "This turn: 30 ft of 25 ft Speed (2 Strides)". */
function turnText(map, system) {
  const s = map.streak;
  const t = map.tokens?.find((tok) => tok.tokenId === s?.tokenId);
  if (!s || !t) return '';
  const speed = t.speed;
  if (!speed) return `This turn: ${s.feet} ft.`;
  const strides = Math.ceil(s.feet / speed);
  const extra = s.feet > speed ? (PF2E.has(system) ? ` (${strides} Strides)` : ' (over Speed)') : '';
  return `This turn: ${s.feet} ft of ${speed} ft Speed${extra}.`;
}

export function mapComponents(map, view, scenes = []) {
  const options = (map.tokens ?? []).slice(0, 25).map((t) => ({
    label: `${t.name} (${cellLabel(tokenCell(map, t).col, tokenCell(map, t).row)})`.slice(0, 100),
    value: t.tokenId,
    description: t.pc ? 'Player character' : t.disposition === -1 ? 'Hostile' : t.disposition === 1 ? 'Friendly' : 'Neutral',
  }));
  const rows = [];
  if (scenes.length > 1) {
    const sceneOptions = scenes.slice(0, 25).map((sc) => ({ label: sc.name.slice(0, 100), value: sc.sceneId, ...(sc.sceneId === map.sceneId ? { default: true } : {}) }));
    rows.push(row({ type: 3, custom_id: 'dr:mapscene', placeholder: 'GM: switch scene', options: sceneOptions }));
  }
  if (options.length) rows.push(row({ type: 3, custom_id: 'dr:mapsel', placeholder: 'GM: pick the token to move', options }));
  rows.push(row(btn('dr:map:nw', { emoji: ARROWS.nw }), btn('dr:map:n', { emoji: ARROWS.n }), btn('dr:map:ne', { emoji: ARROWS.ne }), btn('dr:map:goto', { emoji: '📍', label: 'Go to…', style: 1 })));
  rows.push(row(btn('dr:map:w', { emoji: ARROWS.w }), btn('dr:map:refresh', { emoji: '🔄' }), btn('dr:map:e', { emoji: ARROWS.e }), btn('dr:map:undo', { emoji: '↩️', label: 'Undo' })));
  rows.push(row(btn('dr:map:sw', { emoji: ARROWS.sw }), btn('dr:map:s', { emoji: ARROWS.s }), btn('dr:map:se', { emoji: ARROWS.se }), btn('dr:map:zoom', { emoji: '🔍', label: view.zoom === 'all' ? 'Close up' : 'Whole map' })));
  return rows;
}

export function gotoModal() {
  return {
    title: 'Move to a square',
    custom_id: 'dr:mapgo',
    components: [{ type: 18, label: 'Square', description: 'Letter and number from the map edges, e.g. F7', component: { type: 4, custom_id: 'cell', style: 1, required: true, max_length: 8, placeholder: 'F7' } }],
  };
}

export function createMapHandlers({ store, maps, isGm, worldFor, snapshotOf, resolveActor, gmIds, UserError, ephemeral, log = console }) {
  function mapOf(worldId) {
    const map = maps?.get(worldId);
    if (!map) throw new UserError(NO_MAP);
    return map;
  }

  /** The user's own character's token on this map, if any. */
  function ownToken(i, worldId, map) {
    const actor = resolveActor(snapshotOf(worldId), i.user.id, { gmIds }).actor;
    return actor ? map.tokens.find((t) => t.actorId === actor.actorId && t.pc) ?? map.tokens.find((t) => t.actorId === actor.actorId) ?? null : null;
  }

  /** Which token a button press moves: a GM's pick (or their own), a player's own character. */
  function moverOf(i, worldId, map, view) {
    if (isGm(i.user.id)) {
      const picked = view.picks[i.user.id];
      const t = map.tokens.find((tok) => tok.tokenId === picked) ?? ownToken(i, worldId, map);
      if (!t) throw new UserError('Pick the token to move in the menu first.');
      return t;
    }
    const t = ownToken(i, worldId, map);
    if (!t) throw new UserError("Your character isn't on this map.");
    return t;
  }

  async function payload(worldId, map, view, { focus = null, status = '' } = {}) {
    const assets = await maps.assets(worldId);
    const path = map.streak?.tokenId === focus ? map.streak.path : null;
    const image = await renderMap(map, assets, { zoom: view.zoom, focusTokenId: focus, path });
    const system = snapshotOf(worldId)?.system;
    const lines = [status, focus && map.streak?.tokenId === focus ? turnText(map, system) : ''].filter(Boolean);
    return {
      embeds: [
        {
          title: `🗺️ ${map.name}`,
          description: lines.join('\n') || 'Move with the arrows, or **Go to…** a square (e.g. F7).',
          image: { url: 'attachment://map.jpg' },
          color: 0x5865f2,
          footer: { text: `Moves reach Foundry when the GM opens the world · scene synced ${ago(map.syncedAt)}` },
        },
      ],
      components: mapComponents(map, view, maps.list(worldId)),
      files: [{ attachment: image, name: 'map.jpg' }],
      attachments: [],
      allowedMentions: { parse: [] },
    };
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
    return `**${token.name}** moved ${res.feet} ft to **${cellLabel(res.to.col, res.to.row)}**.`;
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
        return i.update(await payload(worldId, map, view, { focus: token.tokenId, status: `↩️ Took back **${token.name}**'s last move.` }));
      }
      if (!DIRECTIONS[action]) return;
      const token = moverOf(i, worldId, map, view);
      const diagonalsSoFar = map.streak?.tokenId === token.tokenId ? map.streak.diagonals : 0;
      const res = stepMove(map, token.tokenId, action, diagonalsSoFar);
      if (res.error) throw new UserError(ERRORS[res.error] ?? "Can't move there.");
      const status = await applyMove(i, worldId, map, token, res);
      return i.update(await payload(worldId, map, view, { focus: token.tokenId, status }));
    },

    async modal(i) {
      const worldId = worldFor(i);
      const map = mapOf(worldId);
      const view = maps.view(i.message?.id ?? 'none');
      const raw = String(i.fields.getTextInputValue('cell') ?? '');
      const target = parseCell(raw);
      if (!target) throw new UserError(`"${raw.slice(0, 10)}" isn't a square. Use a letter and a number from the map edges, e.g. F7.`);
      const token = moverOf(i, worldId, map, view);
      const res = findPath(map, token.tokenId, target);
      if (res.error) throw new UserError(res.error === 'occupied' ? 'That square is taken.' : ERRORS[res.error] ?? "Can't move there.");
      if (!res.feet) throw new UserError(`${token.name} is already there.`);
      const status = await applyMove(i, worldId, map, token, res);
      return i.update(await payload(worldId, map, view, { focus: token.tokenId, status }));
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
  };
}
