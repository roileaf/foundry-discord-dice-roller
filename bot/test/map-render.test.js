import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { renderMap, viewport } from '../src/map-render.js';
import { DIAGONALS } from '../src/map-geometry.js';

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

test('fog: unseen squares are dark, explored ones dimmed, unseen tokens not drawn', async () => {
  const assets = { background: await png(400, 300, '#40c040'), tokenImages: new Map([['red', await png(64, 64, '#ff0000')]]) };
  const m = map(4, 3, [tok('pc', 0, 0), tok('orc', 3, 0, { imgKey: 'red', disposition: -1 })]);
  const visible = new Uint8Array(12);
  visible[0] = 1;
  const explored = new Uint8Array(12);
  explored[0] = explored[1] = explored[3] = 1;
  const pixel = async (buf, col, row, off = 8) => {
    const img = await loadImage(buf);
    const c = createCanvas(img.width, img.height);
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const cell = 72;
    return [...ctx.getImageData(30 + col * cell + off, 22 + row * cell + off, 1, 1).data].slice(0, 3);
  };
  const open = await renderMap(m, assets, {});
  const orcOpen = await pixel(open, 3, 0, 36);
  const fogged = await renderMap(m, assets, { fog: { visible, explored }, hidden: new Set(['orc']) });
  const brightness = (p) => p[0] + p[1] + p[2];
  const seen = await pixel(fogged, 0, 0);
  const dim = await pixel(fogged, 1, 0);
  const dark = await pixel(fogged, 2, 2);
  assert.ok(seen[1] > 150, `seen square shows the map: ${seen}`);
  assert.ok(brightness(dim) < brightness(seen) && brightness(dim) > brightness(dark), `explored is dimmed: ${dim}`);
  assert.ok(brightness(dark) < 60, `unexplored is dark: ${dark}`);
  assert.ok(orcOpen[0] > 150, 'the orc shows without fog');
  const orcFog = await pixel(fogged, 3, 0, 36);
  assert.ok(orcFog[0] < 100, `the orc is not drawn under fog: ${orcFog}`);
});
