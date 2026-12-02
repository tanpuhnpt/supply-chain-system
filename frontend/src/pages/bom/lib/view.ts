/* Hệ toạ độ khung nhìn: màn hình = pan + thế giới × zoom. Gốc thế giới (0,0) là góc ô A01. */
import { MIN_ZOOM, MAX_ZOOM } from './config';
import { clamp } from './utils';
import type { BomImage, BomState, Size } from './types';

/* Phạm vi ô đang nhìn thấy (chỉ phần toạ độ ≥ 0). size = {w, h} của khung nhìn. */
export function visibleCells(s: BomState, size: Size) {
  const cs = s.cell * s.zoom;
  const toCell = (px: number, pan: number) => Math.max(0, (px - pan) / cs);
  return {
    cs,
    size,
    c0: Math.floor(toCell(0, s.pan.x)),
    c1: Math.ceil(toCell(size.w, s.pan.x)),
    r0: Math.floor(toCell(0, s.pan.y)),
    r1: Math.ceil(toCell(size.h, s.pan.y)),
  };
}

/* Khung bao của tất cả bản vẽ (toạ độ thế giới). */
function imagesBounds(images: BomImage[]) {
  const x0 = Math.min(...images.map((im) => im.ox)),
    y0 = Math.min(...images.map((im) => im.oy));
  const x1 = Math.max(...images.map((im) => im.ox + im.w)),
    y1 = Math.max(...images.map((im) => im.oy + im.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/* Phóng/thu quanh điểm (cx, cy) trong khung nhìn. Trả về true nếu có thay đổi. */
export function zoomAt(s: BomState, size: Size, z: number, cx?: number, cy?: number): boolean {
  const old = s.zoom;
  const next = clamp(z, MIN_ZOOM, MAX_ZOOM);
  if (next === old) return false;
  if (cx == null || cy == null) {
    cx = size.w / 2;
    cy = size.h / 2;
  }
  s.pan.x = cx - (cx - s.pan.x) * (next / old);
  s.pan.y = cy - (cy - s.pan.y) * (next / old);
  s.zoom = next;
  return true;
}

/** Trạng thái lúc hai ngón tay bắt đầu chụm/xoè: điểm giữa (toạ độ khung nhìn), khoảng cách, zoom và pan khi đó. */
export interface PinchStart {
  cx: number;
  cy: number;
  dist: number;
  zoom: number;
  pan: { x: number; y: number };
}

/* Chụm/xoè hai ngón: tỉ lệ theo khoảng cách hai ngón; điểm bản vẽ nằm giữa hai ngón đi theo điểm giữa (cx, cy). */
export function pinchTo(s: BomState, start: PinchStart, cx: number, cy: number, dist: number) {
  const next = clamp(start.zoom * (dist / start.dist), MIN_ZOOM, MAX_ZOOM);
  s.pan.x = cx - (start.cx - start.pan.x) * (next / start.zoom);
  s.pan.y = cy - (start.cy - start.pan.y) * (next / start.zoom);
  s.zoom = next;
}

/* Điểm (toạ độ thế giới) đang nằm ngoài khung nhìn thì đưa nó vào giữa. Trả về true nếu có thay đổi. */
export function revealPoint(s: BomState, size: Size, x: number, y: number): boolean {
  const margin = 24;
  const sx = s.pan.x + x * s.zoom;
  const sy = s.pan.y + y * s.zoom;
  if (sx >= margin && sx <= size.w - margin && sy >= margin && sy <= size.h - margin) return false;
  s.pan.x = size.w / 2 - x * s.zoom;
  s.pan.y = size.h / 2 - y * s.zoom;
  return true;
}

/* Vừa màn hình: đưa tất cả bản vẽ vào giữa khung nhìn. */
export function fitView(s: BomState, size: Size) {
  if (!s.images.length) {
    s.zoom = 1;
    s.pan = { x: 40, y: 40 };
    return;
  }
  const bb = imagesBounds(s.images);
  const pad = 24;
  s.zoom = clamp(Math.min((size.w - pad * 2) / bb.w, (size.h - pad * 2) / bb.h), MIN_ZOOM, 4);
  s.pan.x = (size.w - bb.w * s.zoom) / 2 - bb.x * s.zoom;
  s.pan.y = (size.h - bb.h * s.zoom) / 2 - bb.y * s.zoom;
}

const MIN_IMAGE_SIDE = 20; // cạnh ngắn nhất (px) khi thu nhỏ bản vẽ

/* Co giãn bản vẽ giữ nguyên tỉ lệ, góc đối diện với tay nắm đứng yên.
   start: {ox, oy, w, h} lúc bắt đầu kéo; corner: "nw" | "ne" | "sw" | "se"; p: toạ độ thế giới của chuột. */
export function resizeImage(
  im: BomImage,
  start: { ox: number; oy: number; w: number; h: number; nw?: number; nh?: number },
  corner: string,
  p: { x: number; y: number },
) {
  const left = corner[1] === 'w';
  const top = corner[0] === 'n';
  const ax = left ? start.ox + start.w : start.ox; // góc cố định
  const ay = top ? start.oy + start.h : start.oy;
  const sx = left ? -1 : 1;
  const sy = top ? -1 : 1;
  /* Chiếu vị trí chuột lên đường chéo → chỉ một hệ số tỉ lệ duy nhất */
  const dx = (p.x - ax) * sx;
  const dy = (p.y - ay) * sy;
  let k = (dx * start.w + dy * start.h) / (start.w * start.w + start.h * start.h);
  const minK = MIN_IMAGE_SIDE / Math.min(start.w, start.h);
  k = Math.max(k, minK);
  if (left) k = Math.min(k, ax / start.w); // không vượt qua gốc lưới (toạ độ âm)
  if (top) k = Math.min(k, ay / start.h);
  const w = Math.max(1, Math.round(start.w * k));
  const h = Math.max(1, Math.round(start.h * k));
  im.w = w;
  im.h = h;
  im.ox = left ? ax - w : ax;
  im.oy = top ? ay - h : ay;
  if (!im.nw) {
    im.nw = start.nw || start.w;
    im.nh = start.nh || start.h;
  }
}
