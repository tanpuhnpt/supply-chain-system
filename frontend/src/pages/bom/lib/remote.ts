import { errorText } from '../../../api';
import type { Translate } from '../../../i18n';
import type { BomState } from './types';

export type SaveStatus = 'pending' | 'saving' | 'saved' | 'error' | 'reload' | 'readOnly' | 'locked';

/** Lý do máy chủ chưa sinh được dòng vật tư (xem backend/src/bomLines.ts). */
export type Issue =
  | { code: 'no_markers' }
  | { code: 'invalid_state' }
  | { code: 'category_names'; category: number; names: { vi: string; zh: string } }
  | { code: 'marker_off_drawing'; marker: number }
  | { code: 'code_taken'; value: string };

export type GenerateResult = { count: number } | { issues: Issue[] };

export interface RemoteHooks {
  /** Trạng thái hiện tại cần lưu. */
  getState: () => BomState;
  onStatus: (kind: SaveStatus) => void;
  /** Lỗi lưu (hiện thông báo ngắn). */
  onError: (msg: string) => void;
  /** BOM đã bị khóa ở nơi khác → hỏi người dùng có tải lại không. */
  onLockedElsewhere: () => void;
  tr: Translate;
}

export interface Remote {
  poId: number;
  poNumber: string;
  closed: boolean;
  /** BOM đã bị khóa ở nơi khác: ngừng lưu cho tới khi tải lại trang. */
  locked: boolean;
  /** Đã sinh dòng vật tư: BOM bị khóa vĩnh viễn. */
  linesGenerated: boolean;
  initialState: Partial<BomState> | null;
  /** Tải bàn làm việc. Trả về null nếu ổn, ngược lại là thông báo lỗi không thể tiếp tục. */
  init: () => Promise<string | null>;
  scheduleSave: () => void;
  flush: () => Promise<void>;
  /** Lưu ngay toàn bộ trạng thái hiện tại. Trả về false nếu không lưu được. */
  saveNow: () => Promise<boolean>;
  /** Kiểm tra (`dryRun`) hoặc sinh dòng vật tư từ bản đã lưu. Trả về null nếu BOM đã bị khóa ở nơi khác. */
  generateLines: (dryRun: boolean) => Promise<GenerateResult | null>;
  hasUnsaved: () => boolean;
  flushOnLeave: () => void;
  destroy: () => void;
}


/* Kết nối với máy chủ TRIHO: tải và lưu bàn làm việc BOM của một PO.
   - Dùng chung cookie phiên đăng nhập của hệ thống (cùng origin).
   - Số PO hiển thị lấy từ máy chủ và không sửa được.
   - Ảnh bản vẽ được tải lên riêng; trong trạng thái chỉ giữ địa chỉ ảnh (không nhúng base64).
   - Lưu tự động sau mỗi thay đổi (gộp trong ~0,8 giây). Bản lưu sau ghi đè bản trên máy chủ.

   createRemote(poId, hooks):
     hooks.getState()          trạng thái hiện tại cần lưu
     hooks.onStatus(kind)      "pending" | "saving" | "saved" | "error" | "reload" | "readOnly" | "locked"
     hooks.onError(msg)        lỗi lưu (hiện thông báo ngắn)
     hooks.onLockedElsewhere() BOM đã bị khóa ở nơi khác → hỏi người dùng có tải lại không
     hooks.tr(key, params)     dịch chuỗi giao diện */
export function createRemote(poId: number, hooks: RemoteHooks) {
  const base = '/api/pos/' + poId + '/bom';
  const R = {
    poId, poNumber: '', closed: false, locked: false, linesGenerated: false,
    initialState: null as Partial<BomState> | null,
  } as Remote;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let saving = false;
  let dirty = false;
  let destroyed = false;

  const toLogin = () => { window.location.assign('/login'); };

  async function errorOf(res: Response): Promise<string> {
    const data = await res.json().catch(() => ({}));
    return data.error || 'HTTP ' + res.status;
  }

  /** Máy chủ trả 409 (BOM đã khóa): ngừng lưu và đề nghị tải lại. */
  function lockedElsewhere() {
    R.locked = true;
    hooks.onStatus('reload');
    hooks.onLockedElsewhere();
  }
  const readOnly = () => R.locked || R.closed || R.linesGenerated;

  /* Tải bàn làm việc. Trả về null nếu ổn, ngược lại là thông báo lỗi không thể tiếp tục. */
  R.init = async (): Promise<string | null> => {
    if (!Number.isInteger(poId) || poId <= 0) return hooks.tr('bom.remoteNoPo');
    let res: Response;
    try {
      res = await fetch(base, { credentials: 'same-origin' });
    } catch (e) {
      return hooks.tr('bom.remoteLoadFail', { msg: errorText(e) });
    }
    if (res.status === 401) { toLogin(); return hooks.tr('bom.remoteLoadFail', { msg: 'HTTP 401' }); }
    if (!res.ok) return hooks.tr('bom.remoteLoadFail', { msg: await errorOf(res) });
    const data = await res.json();
    R.poNumber = data.po.po_number;
    R.closed = data.po.closed;
    R.linesGenerated = !!data.locked_at;
    R.initialState = data.state && Object.keys(data.state).length ? data.state : null;
    return null;
  };

  /* Ảnh mới (data URL) → tải lên máy chủ → thay bằng địa chỉ ảnh trên máy chủ.
     Trả về false nếu BOM đã bị khóa ở nơi khác. */
  async function uploadPendingImages(): Promise<boolean> {
    for (const im of hooks.getState().images) {
      if (typeof im.src !== 'string' || !im.src.startsWith('data:')) continue;
      const blob = await (await fetch(im.src)).blob();
      const res = await fetch(base + '/images', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': blob.type || 'image/png' }, body: blob
      });
      if (res.status === 401) { toLogin(); throw new Error('401'); }
      if (res.status === 409) return false;
      if (!res.ok) throw new Error(await errorOf(res));
      im.src = (await res.json()).url;
    }
    return true;
  }

  const serialize = () => JSON.stringify({ state: hooks.getState() });

  async function flush() {
    if (saving || !dirty || readOnly()) return;
    saving = true;
    dirty = false;
    hooks.onStatus('saving');
    let failed = false;
    try {
      if (!(await uploadPendingImages())) { lockedElsewhere(); return; }
      const res = await fetch(base, {
        method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: serialize()
      });
      if (res.status === 401) { toLogin(); return; }
      if (res.status === 409) { lockedElsewhere(); return; }
      if (!res.ok) throw new Error(await errorOf(res));
      hooks.onStatus(dirty ? 'pending' : 'saved');
    } catch (e) {
      failed = true;
      dirty = true;
      hooks.onStatus('error');
      hooks.onError(hooks.tr('bom.remoteSaveFail', { msg: errorText(e) }));
    } finally {
      saving = false;
      if (dirty && !R.locked && !destroyed) { clearTimeout(timer); timer = setTimeout(flush, failed ? 5000 : 300); }
    }
  }

  /* Gọi sau mỗi thay đổi dữ liệu. */
  R.scheduleSave = () => {
    if (readOnly() || destroyed) return;
    dirty = true;
    hooks.onStatus('pending');
    clearTimeout(timer);
    timer = setTimeout(flush, 800);
  };

  R.flush = flush;
  R.hasUnsaved = () => (dirty || saving) && !readOnly();

  const idle = async () => { while (saving) await new Promise((r) => setTimeout(r, 100)); };

  R.saveNow = async () => {
    if (readOnly() || destroyed) return false;
    dirty = true;
    await idle();
    clearTimeout(timer);
    await flush();
    await idle();
    return !dirty && !R.locked;
  };

  R.generateLines = async (dryRun) => {
    const res = await fetch(base + '/generate-lines', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dry_run: dryRun }),
    });
    if (res.status === 401) { toLogin(); throw new Error('401'); }
    if (res.status === 409) { lockedElsewhere(); return null; }
    const data = await res.json().catch(() => ({}));
    if (res.status === 422) return { issues: data.issues as Issue[] };
    if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
    if (!dryRun) {
      clearTimeout(timer);
      dirty = false;
      R.linesGenerated = true;
      hooks.onStatus('locked');
    }
    return { count: data.count as number };
  };

  /* Rời trang khi còn thay đổi chưa lưu: cố gửi lần cuối (keepalive). */
  R.flushOnLeave = () => {
    if (!dirty || saving || readOnly()) return;
    if (hooks.getState().images.some((im) => String(im.src).startsWith('data:'))) return;
    fetch(base, {
      method: 'PUT', credentials: 'same-origin', keepalive: true,
      headers: { 'Content-Type': 'application/json' }, body: serialize()
    }).catch(() => { /* quá 64KB hoặc mất mạng: bỏ qua, đã có cảnh báo beforeunload */ });
  };

  /* Đóng bàn làm việc (chuyển trang trong ứng dụng): lưu nốt phần còn lại, không thử lại nữa. */
  R.destroy = () => {
    clearTimeout(timer);
    if (dirty && !saving) flush();
    destroyed = true;
  };

  return R;
}
