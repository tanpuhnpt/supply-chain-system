/* Vẽ "hình đánh dấu" (标记图示) ra canvas: thước toạ độ + lưới + bản vẽ + marker.
   Dùng cho nút "Ảnh chụp". */
import { MAP_MAX_SIZE } from './config';
import { colName, pad2, loadImage } from './utils';
import { catById, imageOf } from './model';
import type { BomState } from './types';

const COLORS = {
  stage: '#dde3ea',
  ruler: '#ffffff',
  rulerLine: '#d3dae3',
  rulerText: '#5a6878',
  grid: 'rgba(22,32,44,.18)',
  gridMajor: 'rgba(22,32,44,.38)',
};
const RULER_TOP = 28;
const RULER_LEFT = 38;
const MARGIN_CELLS = 1;

function drawRulers(ctx: CanvasRenderingContext2D, cols: number, rows: number, cs: number) {
  const width = RULER_LEFT + cols * cs;
  const height = RULER_TOP + rows * cs;

  ctx.fillStyle = COLORS.ruler;
  ctx.fillRect(0, 0, width, RULER_TOP);
  ctx.fillRect(0, 0, RULER_LEFT, height);

  ctx.strokeStyle = COLORS.rulerLine;
  ctx.lineWidth = 1;
  ctx.fillStyle = COLORS.rulerText;
  ctx.font = '600 12px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const colStep = Math.max(1, Math.ceil(26 / cs));
  for (let i = 0; i < cols; i += colStep) {
    const x = RULER_LEFT + i * cs;
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, RULER_TOP);
    ctx.stroke();
    ctx.fillText(colName(i), x + (cs * colStep) / 2, RULER_TOP / 2);
  }
  const rowStep = Math.max(1, Math.ceil(16 / cs));
  for (let r = 0; r < rows; r += rowStep) {
    const y = RULER_TOP + r * cs;
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(RULER_LEFT, y + 0.5);
    ctx.stroke();
    ctx.fillText(pad2(r + 1), RULER_LEFT / 2, y + (cs * rowStep) / 2);
  }
  ctx.beginPath();
  ctx.moveTo(0, RULER_TOP + 0.5);
  ctx.lineTo(width, RULER_TOP + 0.5);
  ctx.moveTo(RULER_LEFT + 0.5, 0);
  ctx.lineTo(RULER_LEFT + 0.5, height);
  ctx.stroke();
}

function drawGrid(ctx: CanvasRenderingContext2D, cols: number, rows: number, cs: number) {
  const step = Math.max(1, Math.ceil(5 / cs));
  const right = RULER_LEFT + cols * cs;
  const bottom = RULER_TOP + rows * cs;
  ctx.lineWidth = 1;
  for (let i = 0; i <= cols; i += step) {
    const x = Math.round(RULER_LEFT + i * cs) + 0.5;
    ctx.strokeStyle = i === 0 ? COLORS.gridMajor : COLORS.grid;
    ctx.beginPath();
    ctx.moveTo(x, RULER_TOP);
    ctx.lineTo(x, bottom);
    ctx.stroke();
  }
  for (let r = 0; r <= rows; r += step) {
    const y = Math.round(RULER_TOP + r * cs) + 0.5;
    ctx.strokeStyle = r === 0 ? COLORS.gridMajor : COLORS.grid;
    ctx.beginPath();
    ctx.moveTo(RULER_LEFT, y);
    ctx.lineTo(right, y);
    ctx.stroke();
  }
}

function drawMarker(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, text: string) {
  const r = 11;
  const cy = y - r - 7;
  ctx.fillStyle = color;
  ctx.fillRect(x - 1, cy + r - 1, 2, 8);
  ctx.font = '600 11px ui-sans-serif, system-ui, sans-serif';
  const w = Math.max(r * 2, ctx.measureText(text).width + 12);
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x - w / 2, cy - r, w, r * 2, r);
  else ctx.arc(x, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.shadowColor = 'rgba(0,0,0,.35)';
  ctx.shadowBlur = 4;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, cy + 0.5);
}

/* Trả về canvas, hoặc null nếu chưa có bản vẽ. */
export async function renderMap(s: BomState): Promise<HTMLCanvasElement | null> {
  const ims = s.images;
  if (!ims.length) return null;

  const cell = s.cell;
  const cols = Math.ceil(Math.max(...ims.map((im) => im.ox + im.w)) / cell) + MARGIN_CELLS;
  const rows = Math.ceil(Math.max(...ims.map((im) => im.oy + im.h)) / cell) + MARGIN_CELLS;
  const scale = Math.min(1, MAP_MAX_SIZE / (cols * cell), MAP_MAX_SIZE / (rows * cell));
  const cs = cell * scale;

  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(RULER_LEFT + cols * cs);
  canvas.height = Math.ceil(RULER_TOP + rows * cs);
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;

  ctx.fillStyle = COLORS.stage;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (const im of ims) {
    const img = await loadImage(im.src);
    ctx.drawImage(img, RULER_LEFT + im.ox * scale, RULER_TOP + im.oy * scale, im.w * scale, im.h * scale);
  }

  if (s.grid) drawGrid(ctx, cols, rows, cs);
  drawRulers(ctx, cols, rows, cs);

  s.items.forEach((it) => {
    const im = imageOf(s, it);
    if (!im) return;
    const cat = catById(s, it.catId) || s.cats[0];
    drawMarker(ctx, RULER_LEFT + (im.ox + it.x * im.w) * scale, RULER_TOP + (im.oy + it.y * im.h) * scale, cat.color, String(it.no));
  });
  return canvas;
}

export const canvasToBlob = (canvas: HTMLCanvasElement) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
