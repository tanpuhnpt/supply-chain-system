/* Truy vấn và thao tác dữ liệu: nhóm, cột, marker, toạ độ lưới, mã vật tư.
   Các hàm nhận `s` (trạng thái BOM) và thay đổi trực tiếp — việc vẽ lại do nơi gọi đảm nhận (bom.commit). */
import { COLUMNS, CATEGORIES, PALETTE, DEFAULT_CELL, FIXED_COLS } from './config';
import { messageIn, pickName, type Lang } from '../../../i18n';
import { colName, pad2, clamp, uid } from './utils';
import type { BomImage, BomItem, BomState, Category, Column, LayerMove } from './types';

/* ---------- khởi tạo ---------- */
const defaultCategories = (): Category[] => CATEGORIES.map((c, i) => ({
  id: c.id, names: { vi: c.vi, zh: c.zh }, color: PALETTE[i % PALETTE.length], open: true,
}));

export const defaultColumns = (): Column[] => COLUMNS.map((c) => ({ id: c.id, names: { vi: c.vi, zh: c.zh } }));

/** Trạng thái ban đầu; `saved` là dữ liệu đã lưu trên máy chủ (nếu có). Số PO luôn lấy từ máy chủ. */
export function createState(saved: Partial<BomState> | null, poNumber: string): BomState {
  const s: BomState = {
    po: poNumber, zoom: 1, pan: { x: 40, y: 40 }, grid: true, cell: DEFAULT_CELL,
    images: [], current: 0, seq: 0, cats: defaultCategories(), columns: defaultColumns(), items: [],
  };
  if (saved && Array.isArray(saved.cats) && Array.isArray(saved.items)) {
    Object.assign(s, saved);
    s.pan = saved.pan || { x: 40, y: 40 };
    if (!(s.cell > 0)) s.cell = DEFAULT_CELL;
    if (!s.cats.length) s.cats = defaultCategories();
    if (!Array.isArray(s.columns) || !s.columns.length || !s.columns[0].names) s.columns = defaultColumns();
    s.images = (Array.isArray(s.images) ? s.images : []).filter((im) => im && im.src && im.id);
    s.images.forEach((im) => { im.ox = im.ox || 0; im.oy = im.oy || 0; });
    s.items.forEach((it) => { if (!it.data) it.data = {}; });
    s.current = clamp(s.current | 0, 0, s.cats.length - 1);
  }
  s.po = poNumber;
  compactNumbers(s);
  return s;
}

/* ---------- truy vấn ---------- */
export const catById = (s: BomState, id: string) => s.cats.find((c) => c.id === id) ?? null;
const catIndex = (s: BomState, id: string) => s.cats.findIndex((c) => c.id === id);
export const itemById = (s: BomState, id: string) => s.items.find((it) => it.id === id) ?? null;
export const itemsOf = (s: BomState, catId: string) => s.items.filter((it) => it.catId === catId);
export const catLabel = (lang: Lang, cat: Category) => pickName(lang, cat.names);
export const isFixedColumn = (index: number) => index < FIXED_COLS;

/* ---------- toạ độ ----------
   Lưới không giới hạn, gốc (0,0) là ô A01. Bản vẽ đặt tại (ox, oy) trên lưới. */
export const imageById = (s: BomState, id: string | null | undefined) => s.images.find((im) => im.id === id) ?? null;
export const imageOf = (s: BomState, it: BomItem) => imageById(s, it.imgId);

/** Thứ tự lớp = thứ tự trong mảng images (phần tử cuối nằm trên cùng). Trả về true nếu có thay đổi. */
export function moveImageLayer(s: BomState, id: string | null, how: LayerMove): boolean {
  const list = s.images;
  const i = list.findIndex((im) => im.id === id);
  if (i < 0) return false;
  const j = how === 'top' ? list.length - 1 : how === 'bottom' ? 0 : how === 'up' ? i + 1 : i - 1;
  if (j < 0 || j >= list.length || j === i) return false;
  const [im] = list.splice(i, 1);
  list.splice(j, 0, im);
  return true;
}

/** Marker chưa gắn bản vẽ (hoặc bản vẽ đã bị xoá) nhận bản vẽ mới nhất được tải lên. */
export function adoptOrphans(s: BomState, im: BomImage) {
  s.items.forEach((it) => { if (!imageById(s, it.imgId)) it.imgId = im.id; });
}

function worldOf(s: BomState, it: BomItem) {
  const im = imageOf(s, it);
  if (!im) return null;
  return { x: im.ox + it.x * im.w, y: im.oy + it.y * im.h };
}

export function cellOf(s: BomState, it: BomItem) {
  const p = worldOf(s, it);
  if (!p) return null;
  const size = s.cell;
  return { c: Math.max(0, Math.floor(p.x / size)), r: Math.max(0, Math.floor(p.y / size)), wx: p.x, wy: p.y };
}

/** Ví dụ: "L05" = cột L, hàng 5 */
export function coordLabel(s: BomState, it: BomItem): string {
  const p = cellOf(s, it);
  return p ? colName(p.c) + pad2(p.r + 1) : '—';
}

/** Mã vật tư tự sinh: PO-<số nhóm>-<số thứ tự>-<toạ độ>, ví dụ PO-7-1-01-L05 */
export function itemCode(s: BomState, it: BomItem): string {
  return (s.po || 'PO') + '-' + (catIndex(s, it.catId) + 1) + '-' + pad2(it.no) + '-' + coordLabel(s, it);
}

/* ---------- đánh số ---------- */

/** Giữ nguyên thứ tự hiện có, đánh số liên tục 1..N theo thứ tự nhóm.
    Marker thuộc nhóm không còn tồn tại sẽ được chuyển về nhóm đầu tiên. */
export function compactNumbers(s: BomState) {
  s.items.forEach((it) => { if (!catById(s, it.catId)) it.catId = s.cats[0].id; });
  const ordered: BomItem[] = [];
  s.cats.forEach((cat) => ordered.push(...itemsOf(s, cat.id)));
  ordered.forEach((it, i) => { it.no = i + 1; });
  s.items = ordered;
}

/** Sắp xếp lại theo vị trí trong từng nhóm: hàng trên → dưới, cột trái → phải. */
export function renumberByPosition(s: BomState) {
  const origin = { r: 0, c: 0, wx: 0, wy: 0 };
  const ordered: BomItem[] = [];
  s.cats.forEach((cat) => {
    const list = itemsOf(s, cat.id);
    list.sort((a, b) => {
      const pa = cellOf(s, a) ?? origin;
      const pb = cellOf(s, b) ?? origin;
      return (pa.r - pb.r) || (pa.c - pb.c) || (pa.wy - pb.wy) || (pa.wx - pb.wx);
    });
    ordered.push(...list);
  });
  s.items.forEach((it) => { if (!ordered.includes(it)) ordered.push(it); });
  s.items = ordered;
  compactNumbers(s);
}

/* ---------- thao tác marker ---------- */
export function addItem(s: BomState, x: number, y: number, imgId: string): BomItem | null {
  const cat = s.cats[s.current];
  if (!cat) return null;
  s.seq++;
  const it: BomItem = { id: 'i' + s.seq + '_' + Date.now().toString(36), no: 0, catId: cat.id, imgId, x, y, data: {} };
  s.items.push(it);
  compactNumbers(s);
  return it;
}

export function removeItem(s: BomState, id: string) {
  s.items = s.items.filter((it) => it.id !== id);
  compactNumbers(s);
}

/** Chuyển marker sang nhóm khác (xếp cuối nhóm mới). */
export function moveItemToCategory(s: BomState, it: BomItem | null, catId: string) {
  if (!it || it.catId === catId) return;
  s.items.splice(s.items.indexOf(it), 1);
  it.catId = catId;
  s.items.push(it);
  compactNumbers(s);
}

/* ---------- thao tác nhóm / cột ---------- */
export function addCategory(s: BomState) {
  s.cats.push({
    id: uid('c'),
    names: { vi: '', zh: '' }, // người dùng tự đặt; điền sẵn dễ để sót tên của một ngôn ngữ
    color: PALETTE[s.cats.length % PALETTE.length], open: true,
  });
}

export function addColumn(s: BomState): Column {
  const col: Column = {
    id: uid('u'),
    names: { vi: messageIn('vi', 'bom.newColumn'), zh: messageIn('zh', 'bom.newColumn') },
  };
  s.columns.push(col);
  return col;
}

export function removeCategory(s: BomState, index: number) {
  const cat = s.cats[index];
  if (!cat || s.cats.length <= 1) return;
  s.items = s.items.filter((it) => it.catId !== cat.id);
  s.cats.splice(index, 1);
  if (s.current >= s.cats.length) s.current = s.cats.length - 1;
  compactNumbers(s);
}

