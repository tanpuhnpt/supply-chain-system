/* Xuất dữ liệu: sao chép danh sách mã vật tư, ảnh chụp bản vẽ.
   Các hàm nhận `bom` (bộ điều khiển: state, t, toast). */
import { bothNames } from '../../../i18n';
import type { Bom } from '../useBomController';
import type { BomState } from './types';
import { downloadFile } from './utils';
import { itemCode, itemsOf } from './model';
import { renderMap, canvasToBlob } from './mapRender';

/* ---------- sao chép ---------- */
/* Mỗi nhóm có vật tư: dòng tiêu đề "--- STT Tên Việt / Tên Trung ---" (không theo ngôn ngữ giao diện), dưới là mã
   từng vật tư theo thứ tự trong danh sách; các nhóm cách nhau 1 dòng trống. */
function codeList(s: BomState, unnamed: string): string {
  return s.cats
    .flatMap((cat, index) => {
      const items = itemsOf(s, cat.id);
      if (!items.length) return [];
      const title = `--- ${index + 1} ${bothNames(cat.names, ' / ') || unnamed} ---`;
      return [[title, ...items.map((it) => itemCode(s, it))].join('\n')];
    })
    .join('\n\n');
}

export async function copyToClipboard(bom: Bom) {
  if (!bom.state.items.length) {
    bom.toast(bom.t('bom.toastNoMarkers'));
    return;
  }
  const text = codeList(bom.state, bom.t('bom.unnamedCategory'));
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
    try {
      document.execCommand('copy');
      bom.toast(bom.t('bom.toastCopyFallback'));
    } catch {
      bom.toast(bom.t('bom.toastCopyBlocked'));
    }
    ta.remove();
  }
}

/* ---------- ảnh chụp ---------- */
const safeName = (str: unknown) => String(str || 'BOM').replace(/[\\/:*?"<>|]/g, '_');

export async function saveSnapshot(bom: Bom) {
  const s = bom.state;
  if (!s.images.length) {
    bom.toast(bom.t('bom.toastNoImage'));
    return;
  }
  let blob: Blob | null;
  try {
    const canvas = await renderMap(s);
    blob = canvas && (await canvasToBlob(canvas));
  } catch {
    blob = null;
  }
  if (!blob) {
    bom.toast(bom.t('bom.toastSnapshotFail'));
    return;
  }
  const filename = safeName(s.po) + '-map.png';
  if (downloadFile(filename, blob, 'image/png')) bom.toast(bom.t('bom.toastCreated', { file: filename }));
  else bom.toast(bom.t('bom.toastDownloadFail'));
}
