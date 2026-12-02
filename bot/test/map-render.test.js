import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { renderMap, viewport } from '../src/map-render.js';
import { DIAGONALS } from '../src/map-geometry.js';
import { partyVision } from '../src/map-vision.js';

const map = (cols, rows, tokens = []) => ({
  name: 'Warrens',
  grid: { size: 100, distance: 5, units: 'ft', diagonals: DIAGONALS.ALTERNATING_1 },
  rect: { x: 0, y: 0, width: cols * 100, height: rows * 100 },
  walls: [],
  tokens,
});
const tok = (tokenId, col, row, extra = {}) => ({ tokenId, name: tokenId, x: col * 100, y: row * 100, w: 1, h: 1, disposition: 1, ...extra });

async function png(w, h, color) {
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, h);
  return c.encode('png');
}

test('a small map is shown whole; a big one zooms around the token', () => {
  assert.deepEqual(viewport(map(10, 8), { zoom: 'near' }), { col: 0, row: 0, cols: 10, rows: 8 });
  const big = map(60, 40, [tok('pc', 50, 35)]);
  assert.deepEqual(viewport(big, { zoom: 'all' }), { col: 0, row: 0, cols: 60, rows: 40 });
  const near = viewport(big, { zoom: 'near', focusTokenId: 'pc' });
  assert.ok(near.cols < 60 && near.rows < 40);
  assert.ok(near.col <= 50 && near.col + near.cols > 50 && near.row + near.rows === 40, JSON.stringify(near));
});

test('renders a JPEG with the background, tokens (with and without images) and a path', async () => {
  const assets = { background: await png(500, 400, '#335'), tokenImages: new Map([['img/pc.webp', await png(64, 64, '#c33')]]) };
  const m = map(10, 8, [tok('pc', 2, 2, { imgKey: 'img/pc.webp' }), tok('orc', 5, 5, { disposition: -1 }), tok('ogre', 7, 1, { w: 2, h: 2, disposition: -1 })]);
  const buf = await renderMap(m, assets, { focusTokenId: 'pc', path: [{ col: 0, row: 0 }, { col: 1, row: 1 }, { col: 2, row: 2 }] });
  assert.equal(buf[0], 0xff);
  assert.equal(buf[1], 0xd8);
  const img = await loadImage(buf);
  assert.ok(img.width > 500 && img.width <= 1500, `width ${img.width}`);
  assert.ok(img.height > 300);
});

test('renders without a background (plain grid)', async () => {
  const buf = await renderMap(map(4, 3, [tok('pc', 1, 1)]), { background: null, tokenImages: new Map() }, {});
  assert.ok((await loadImage(buf)).width > 0);
});

test('vision: unseen areas are black, explored ones dimmed, lamps light the dark; unseen tokens not drawn, heard ones outlined', async () => {
  const assets = { background: await png(400, 300, '#40c040'), tokenImages: new Map([['red', await png(64, 64, '#ff0000')]]) };
  // A wall between columns C and D hides the orc (D1) from the PC (A1).
  const m = {
    ...map(4, 3, [tok('pc', 0, 0, { pc: true, sees: true, visionR: 0 }), tok('orc', 3, 0, { imgKey: 'red', disposition: -1 }), tok('rat', 1, 2, { imgKey: 'red', disposition: -1 })]),
    senseWalls: [[300, 0, 300, 300, 2, 2, 2]],
    vision: { enabled: true, fog: true, lit: true, darkness: 0 },
    lights: [],
  };
  const pixel = async (buf, col, row, off = 8) => {
    const img = await loadImage(buf);
    const c = createCanvas(img.width, img.height);
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    return [...ctx.getImageData(30 + col * 72 + off, 22 + row * 72 + off, 1, 1).data].slice(0, 3);
  };
  const light = (p) => p[0] + p[1] + p[2];
  const vis = partyVision(m);
  const hidden = new Set(['orc']);
  const fogged = await renderMap(m, assets, { vision: vis, explored: null, hidden });
  assert.ok((await pixel(fogged, 1, 1))[1] > 150, 'seen ground in daylight');
  assert.ok(light(await pixel(fogged, 3, 1)) < 40, 'behind the wall, unexplored: black');
  assert.ok((await pixel(fogged, 3, 0, 36))[0] < 60, 'the orc is not drawn');
  const all = await png(400, 300, '#ffffff');
  const remembered = await renderMap(m, assets, { vision: vis, explored: all, hidden });
  const dim = light(await pixel(remembered, 3, 1));
  assert.ok(dim > 40 && dim < light(await pixel(fogged, 1, 1)), `explored: dimmed (${dim})`);

  // Night: only the lamp's area (and the PC's own space) is seen.
  const night = { ...m, vision: { ...m.vision, lit: false, darkness: 1 }, lights: [{ x: 150, y: 250, dim: 120, bright: 60, angle: 360, rotation: 0, color: '#ff8800', negative: false, walls: true }] };
  const nv = partyVision(night);
  const dark = await renderMap(night, assets, { vision: nv, explored: null, hidden: new Set(['orc', 'rat']), detected: new Set(['rat']) });
  assert.ok(light(await pixel(dark, 1, 2, 30)) > 120, 'lit by the lamp');
  assert.ok(light(await pixel(dark, 2, 0)) < 40, 'dark and unexplored');
  // The rat (B3) is in the lamp light but marked heard-only here: an outline, not its red picture.
  assert.ok((await pixel(dark, 1, 2, 36))[0] < 200 || (await pixel(dark, 1, 2, 36))[1] > 60, 'no red picture');
});
