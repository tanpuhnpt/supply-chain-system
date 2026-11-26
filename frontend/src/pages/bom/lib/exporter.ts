/* Xuất dữ liệu: sao chép dạng bảng, ảnh chụp bản vẽ.
   Các hàm nhận `bom` (bộ điều khiển: state, t, toast). */
import { bothNames } from '../../../i18n';
import type { Bom } from '../useBomController';
import type { BomItem, BomState, Category, Column } from './types';
import { isNum, downloadFile } from './utils';
import { itemCode, itemsOf } from './model';
import { renderMap, canvasToBlob } from './mapRender';

/* Dữ liệu sao chép luôn song ngữ Việt – Trung ("A / B"), không phụ thuộc ngôn ngữ giao diện. */
const SEP_INLINE = ' / ';

/* ---------- giá trị từng ô ---------- */
function cellValue(s: BomState, col: Column, it: BomItem, cat: Category | null): string {
  const d = it.data || {};
  switch (col.id) {
    case 'po': return s.po;
    case 'cat': return bothNames(cat && cat.names, SEP_INLINE);
    case 'code': return itemCode(s, it);
    case 'amount':
      if ((d.amount === '' || d.amount == null) && isNum(d.price) && isNum(d.purchaseQty)) {
        return String(Number(d.price) * Number(d.purchaseQty));
      }
      return d.amount == null ? '' : d.amount;
    default:
      return d[col.id] == null ? '' : d[col.id];
  }
}

/* Dòng tiêu đề rồi đến vật tư; các nhóm có vật tư được ngăn bởi 1 dòng trống. */
function rows(s: BomState): string[][] {
  const cols = s.columns;
  const out: string[][] = [cols.map((col) => bothNames(col.names, SEP_INLINE))];
  s.cats.forEach((cat) => {
    const items = itemsOf(s, cat.id);
    if (!items.length) return;
    if (out.length > 1) out.push(cols.map(() => ''));
    items.forEach((it) => out.push(cols.map((col) => cellValue(s, col, it, cat))));
  });
  return out;
}

/* ---------- sao chép (TSV) ---------- */
function tsv(s: BomState): string {
  return rows(s)
    .map((cells) => cells.map((c) => String(c == null ? '' : c).replace(/[\t\r\n]/g, ' ')).join('\t'))
    .join('\n');
}

export async function copyToClipboard(bom: Bom) {
  const text = tsv(bom.state);
  try {
    await navigator.clipboard.writeText(text);
    bom.toast(bom.t('bom.toastCopied', { n: bom.state.items.length }));
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); bom.toast(bom.t('bom.toastCopyFallback')); }
    catch { bom.toast(bom.t('bom.toastCopyBlocked')); }
    ta.remove();
  }
}

/* ---------- ảnh chụp ---------- */
const safeName = (str: unknown) => String(str || 'BOM').replace(/[\\/:*?"<>|]/g, '_');

export async function saveSnapshot(bom: Bom) {
  const s = bom.state;
  if (!s.images.length) { bom.toast(bom.t('bom.toastNoImage')); return; }
  let blob = null;
  try {
    const canvas = await renderMap(s);
    blob = canvas && await canvasToBlob(canvas);
  } catch { blob = null; }
  if (!blob) { bom.toast(bom.t('bom.toastSnapshotFail')); return; }
  const filename = safeName(s.po) + '-map.png';
  if (downloadFile(filename, blob, 'image/png')) bom.toast(bom.t('bom.toastCreated', { file: filename }));
  else bom.toast(bom.t('bom.toastDownloadFail'));
}
