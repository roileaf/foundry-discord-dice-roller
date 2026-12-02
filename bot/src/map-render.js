// Draws a /map image: the scene background, a labelled grid, the last move's path and the tokens.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { colLabel, gridSize, tokenCell } from './map-geometry.js';

const MAX_SIDE = 1400;
const NEAR = { cols: 24, rows: 16 };
const LABEL_LEFT = 30;
const LABEL_TOP = 22;
const RING = { 1: '#3ba55d', 0: '#faa61a', '-1': '#ed4245', '-2': '#99aab5' };
const FONT = 'DejaVu Sans, Arial, sans-serif';

/** The squares to draw: the whole map, or (zoom "near") a window around the focused token. */
export function viewport(map, { zoom = 'near', focusTokenId = null } = {}) {
  const { cols, rows } = gridSize(map);
  const all = { col: 0, row: 0, cols, rows };
  if (zoom === 'all' || (cols <= NEAR.cols && rows <= NEAR.rows)) return all;
  const focus = (map.tokens ?? []).find((t) => t.tokenId === focusTokenId);
  const c = focus ? tokenCell(map, focus) : { col: Math.floor(cols / 2), row: Math.floor(rows / 2) };
  const w = Math.min(cols, NEAR.cols);
  const h = Math.min(rows, NEAR.rows);
  const col = Math.max(0, Math.min(cols - w, c.col - Math.floor(w / 2)));
  const row = Math.max(0, Math.min(rows - h, c.row - Math.floor(h / 2)));
  return { col, row, cols: w, rows: h };
}

const initials = (name) =>
  String(name ?? '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');

async function imageOf(buf) {
  if (!buf) return null;
  try {
    return await loadImage(buf);
  } catch {
    return null;
  }
}

/**
 * assets: { background: Buffer|null (an image of the scene's map area), tokenImages: Map(imgKey → Buffer) }.
 * opts: { zoom, focusTokenId, path: [{col,row}…], fog: { visible, explored } (Uint8Array per square; explored may be
 * null), hidden: Set of token ids not to draw, gmNames: label tokens with their real names }. Resolves to a JPEG Buffer.
 */
export async function renderMap(map, assets, { zoom = 'near', focusTokenId = null, path = null, fog = null, hidden = null, gmNames = false } = {}) {
  const view = viewport(map, { zoom, focusTokenId });
  const cell = Math.max(12, Math.min(72, Math.floor(MAX_SIDE / Math.max(view.cols, view.rows * 1.2))));
  const width = LABEL_LEFT + view.cols * cell;
  const height = LABEL_TOP + view.rows * cell;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  const size = map.grid.size;
  const px = (col, row) => [LABEL_LEFT + (col - view.col) * cell, LABEL_TOP + (row - view.row) * cell];

  // Background (cropped to the view), or a plain dark board.
  ctx.fillStyle = '#2b2d31';
  ctx.fillRect(0, 0, width, height);
  const bg = await imageOf(assets?.background);
  if (bg) {
    const scale = bg.width / map.rect.width;
    ctx.drawImage(bg, view.col * size * scale, view.row * size * scale, view.cols * size * scale, view.rows * size * scale, LABEL_LEFT, LABEL_TOP, view.cols * cell, view.rows * cell);
  } else {
    ctx.fillStyle = '#3a3c42';
    ctx.fillRect(LABEL_LEFT, LABEL_TOP, view.cols * cell, view.rows * cell);
  }

  // Grid lines.
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let c = 0; c <= view.cols; c++) {
    ctx.moveTo(LABEL_LEFT + c * cell + 0.5, LABEL_TOP);
    ctx.lineTo(LABEL_LEFT + c * cell + 0.5, height);
  }
  for (let r = 0; r <= view.rows; r++) {
    ctx.moveTo(LABEL_LEFT, LABEL_TOP + r * cell + 0.5);
    ctx.lineTo(width, LABEL_TOP + r * cell + 0.5);
  }
  ctx.stroke();

  // Fog of war: squares the party can't see now are dimmed if explored, else dark.
  if (fog?.visible) {
    const total = gridSize(map).cols;
    for (let r = 0; r < view.rows; r++) {
      for (let c = 0; c < view.cols; c++) {
        const i = (view.row + r) * total + view.col + c;
        if (fog.visible[i]) continue;
        ctx.fillStyle = fog.explored?.[i] ? 'rgba(10,10,14,0.6)' : '#0b0c0e';
        const [x, y] = px(view.col + c, view.row + r);
        ctx.fillRect(x, y, cell, cell);
      }
    }
  }

  // Labels: letters across the top, numbers down the side (every 5th when squares are tiny).
  ctx.fillStyle = '#1e1f22';
  ctx.fillRect(0, 0, width, LABEL_TOP);
  ctx.fillRect(0, 0, LABEL_LEFT, height);
  ctx.fillStyle = '#dbdee1';
  ctx.font = `bold ${Math.min(13, Math.max(9, cell / 3))}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const every = cell >= 18 ? 1 : 5;
  for (let c = 0; c < view.cols; c++) if ((view.col + c) % every === 0) ctx.fillText(colLabel(view.col + c), LABEL_LEFT + c * cell + cell / 2, LABEL_TOP / 2);
  for (let r = 0; r < view.rows; r++) if ((view.row + r) % every === 0) ctx.fillText(String(view.row + r + 1), LABEL_LEFT / 2, LABEL_TOP + r * cell + cell / 2);

  // The last move's path.
  if (path?.length > 1) {
    const mover = (map.tokens ?? []).find((t) => t.tokenId === focusTokenId);
    const half = mover ? (Math.max(1, Math.round(mover.w ?? 1)) * cell) / 2 : cell / 2;
    ctx.strokeStyle = 'rgba(250,200,60,0.9)';
    ctx.lineWidth = Math.max(2, cell / 12);
    ctx.setLineDash([cell / 5, cell / 8]);
    ctx.beginPath();
    path.forEach(({ col, row }, n) => {
      const [x, y] = px(col, row);
      if (n === 0) ctx.moveTo(x + half, y + half);
      else ctx.lineTo(x + half, y + half);
    });
    ctx.stroke();
    ctx.setLineDash([]);
    const [sx, sy] = px(path[0].col, path[0].row);
    ctx.fillStyle = 'rgba(250,200,60,0.9)';
    ctx.beginPath();
    ctx.arc(sx + half, sy + half, Math.max(3, cell / 8), 0, Math.PI * 2);
    ctx.fill();
  }

  // Tokens, the focused one last so it sits on top.
  const tokens = [...(map.tokens ?? [])].filter((t) => !hidden?.has(t.tokenId)).sort((a, b) => (a.tokenId === focusTokenId) - (b.tokenId === focusTokenId));
  for (const t of tokens) {
    const { col, row } = tokenCell(map, t);
    const w = Math.max(1, Math.round(t.w ?? 1));
    const h = Math.max(1, Math.round(t.h ?? 1));
    if (col + w <= view.col || row + h <= view.row || col >= view.col + view.cols || row >= view.row + view.rows) continue;
    const [x, y] = px(col, row);
    const cx = x + (w * cell) / 2;
    const cy = y + (h * cell) / 2;
    const r = (Math.min(w, h) * cell) / 2 - Math.max(2, cell / 16);
    const img = await imageOf(assets?.tokenImages?.get(t.imgKey));
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = '#4e5058';
    ctx.fill();
    if (img) {
      ctx.clip();
      ctx.drawImage(img, cx - r, cy - r, r * 2, r * 2);
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${Math.max(9, r * 0.8)}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(initials((gmNames && t.gmName) || t.name), cx, cy + 1);
    }
    ctx.restore();
    const focused = t.tokenId === focusTokenId;
    ctx.lineWidth = focused ? Math.max(3, cell / 10) : Math.max(2, cell / 18);
    ctx.strokeStyle = focused ? '#ffffff' : RING[String(t.disposition ?? 0)] ?? RING[0];
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    if (focused) {
      ctx.lineWidth = Math.max(2, cell / 18);
      ctx.strokeStyle = RING[String(t.disposition ?? 0)] ?? RING[0];
      ctx.beginPath();
      ctx.arc(cx, cy, r - ctx.lineWidth * 1.5, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Name under big enough tokens.
    if (cell >= 40) {
      const label = String((gmNames && t.gmName) || t.name || '').slice(0, 18);
      ctx.font = `bold ${Math.min(12, cell / 4)}px ${FONT}`;
      const tw = ctx.measureText(label).width + 6;
      const ly = y + h * cell - 2;
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(cx - tw / 2, ly - Math.min(12, cell / 4) - 2, tw, Math.min(12, cell / 4) + 4);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(label, cx, ly + 1);
    }
  }
  return canvas.encode('jpeg', 85);
}
