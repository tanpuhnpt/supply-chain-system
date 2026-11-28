import { errorText } from '../../../api';
import type { Translate } from '../../../i18n';
import type { BomState } from './types';

export type SaveStatus = 'pending' | 'saving' | 'saved' | 'error' | 'readOnly';

/** Lý do máy chủ chưa sinh được dòng vật tư (xem backend/src/bomLines.ts). */
export type Issue =
  | { code: 'no_markers' }
  | { code: 'invalid_state' }
  | { code: 'category_names'; category: number; names: { vi: string; zh: string } }
  | { code: 'marker_off_drawing'; marker: number }
  | { code: 'code_taken'; value: string }
  | { code: 'line_in_use'; value: string };

/** Kết quả cập nhật dòng vật tư theo BOM (chạy thử hoặc thật): số dòng tạo mới, cập nhật, đổi mã, và mã các dòng bị xóa. */
export interface SyncSummary { created: number; updated: number; renamed: number; removed: string[] }
export type GenerateResult = SyncSummary | { issues: Issue[] };

export interface RemoteHooks {
  /** Trạng thái hiện tại cần lưu. */
  getState: () => BomState;
  onStatus: (kind: SaveStatus) => void;
  /** Lỗi lưu (hiện thông báo ngắn). */
  onError: (msg: string) => void;
  /** BOM trên máy chủ đã đổi ở nơi khác (true: đang tạm dừng lưu, chờ người dùng chọn). */
  onStale: (stale: boolean) => void;
  tr: Translate;
}

export interface Remote {
  poId: number;
  poNumber: string;
  closed: boolean;
  /** Lần sinh/cập nhật dòng vật tư gần nhất (null = chưa sinh). BOM vẫn sửa được sau đó. */
  generatedAt: string | null;
  initialState: Partial<BomState> | null;
  /** Tải bàn làm việc. Trả về null nếu ổn, ngược lại là thông báo lỗi không thể tiếp tục. */
  init: () => Promise<string | null>;
  scheduleSave: () => void;
  flush: () => Promise<void>;
  /** Lưu ngay toàn bộ trạng thái hiện tại. Trả về false nếu không lưu được. */
  saveNow: () => Promise<boolean>;
  /** Kiểm tra (`dryRun`) hoặc cập nhật dòng vật tư theo bản đã lưu. */
  generateLines: (dryRun: boolean) => Promise<GenerateResult>;
  hasUnsaved: () => boolean;
  flushOnLeave: () => void;
  destroy: () => void;
  /** Mã của bàn làm việc này, gửi kèm mỗi lần lưu để bỏ qua sự kiện do chính mình gây ra. */
  clientId: string;
  /** Có thay đổi từ nơi khác: tạm dừng lưu để không ghi đè trước khi người dùng chọn. */
  markStale: () => void;
  /** So mốc lưu trên máy chủ với bản đang mở (khi có thể đã lọt sự kiện). */
  checkStale: () => Promise<void>;
  /** Người dùng chọn giữ bản đang mở: lưu đè lên máy chủ rồi tiếp tục tự lưu. */
  keepMine: () => void;
}


/* Kết nối với máy chủ TRIHO: tải và lưu bàn làm việc BOM của một PO.
   - Dùng chung cookie phiên đăng nhập của hệ thống (cùng origin).
   - Số PO hiển thị lấy từ máy chủ và không sửa được.
   - Ảnh bản vẽ được tải lên riêng; trong trạng thái chỉ giữ địa chỉ ảnh (không nhúng base64).
   - Lưu tự động sau mỗi thay đổi (gộp trong ~0,8 giây). Bản lưu sau ghi đè bản trên máy chủ.

   createRemote(poId, hooks):
     hooks.getState()          trạng thái hiện tại cần lưu
     hooks.onStatus(kind)      "pending" | "saving" | "saved" | "error" | "readOnly"
     hooks.onError(msg)        lỗi lưu (hiện thông báo ngắn)
     hooks.tr(key, params)     dịch chuỗi giao diện */
export function createRemote(poId: number, hooks: RemoteHooks) {
  const base = '/api/pos/' + poId + '/bom';
  const R = {
    poId, poNumber: '', closed: false, generatedAt: null,
    initialState: null as Partial<BomState> | null,
    // Không dùng crypto.randomUUID: không có khi mở bằng HTTP qua địa chỉ mạng nội bộ
    clientId: Math.random().toString(36).slice(2) + Date.now().toString(36),
  } as Remote;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let saving = false;
  let dirty = false;
  let destroyed = false;
  let stale = false;
  let savedAt: string | null = null; // mốc lưu của bản đang mở (do máy chủ đặt)
  let saves = 0; // số lần gửi lưu, để biết mốc đổi có phải do chính mình

  const toLogin = () => { window.location.assign('/login'); };

  async function errorOf(res: Response): Promise<string> {
    const data = await res.json().catch(() => ({}));
    return data.error || 'HTTP ' + res.status;
  }

  const readOnly = () => R.closed;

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
    R.generatedAt = data.generated_at ?? null;
    savedAt = data.updated_at ?? null;
    R.initialState = data.state && Object.keys(data.state).length ? data.state : null;
    return null;
  };

  /* Ảnh mới (data URL) → tải lên máy chủ → thay bằng địa chỉ ảnh trên máy chủ. */
  async function uploadPendingImages() {
    for (const im of hooks.getState().images) {
      if (typeof im.src !== 'string' || !im.src.startsWith('data:')) continue;
      const blob = await (await fetch(im.src)).blob();
      const res = await fetch(base + '/images', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': blob.type || 'image/png' }, body: blob
      });
      if (res.status === 401) { toLogin(); throw new Error('401'); }
      if (!res.ok) throw new Error(await errorOf(res));
      im.src = (await res.json()).url;
    }
  }

  const serialize = () => JSON.stringify({ state: hooks.getState() });
  const saveHeaders = { 'Content-Type': 'application/json', 'X-Client-Id': R.clientId };

  async function flush() {
    if (saving || !dirty || stale || readOnly()) return;
    saving = true;
    dirty = false;
    hooks.onStatus('saving');
    let failed = false;
    try {
      await uploadPendingImages();
      saves++;
      const res = await fetch(base, {
        method: 'PUT', credentials: 'same-origin', headers: saveHeaders, body: serialize()
      });
      if (res.status === 401) { toLogin(); return; }
      if (!res.ok) throw new Error(await errorOf(res));
      savedAt = (await res.json()).updated_at;
      hooks.onStatus(dirty ? 'pending' : 'saved');
    } catch (e) {
      failed = true;
      dirty = true;
      hooks.onStatus('error');
      hooks.onError(hooks.tr('bom.remoteSaveFail', { msg: errorText(e) }));
    } finally {
      saving = false;
      if (dirty && !stale && !destroyed) { clearTimeout(timer); timer = setTimeout(flush, failed ? 5000 : 300); }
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
    if (stale) { hooks.onError(hooks.tr('bom.stalePaused')); return false; }
    dirty = true;
    await idle();
    clearTimeout(timer);
    await flush();
    await idle();
    return !dirty;
  };

  R.generateLines = async (dryRun) => {
    const res = await fetch(base + '/generate-lines', {
      method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dry_run: dryRun }),
    });
    if (res.status === 401) { toLogin(); throw new Error('401'); }
    const data = await res.json().catch(() => ({}));
    if (res.status === 422) return { issues: data.issues as Issue[] };
    if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);
    if (!dryRun) R.generatedAt = data.generated_at;
    return { created: data.created, updated: data.updated, renamed: data.renamed, removed: data.removed } as SyncSummary;
  };

  /* Rời trang khi còn thay đổi chưa lưu: cố gửi lần cuối (keepalive). */
  R.flushOnLeave = () => {
    if (!dirty || saving || stale || readOnly()) return;
    if (hooks.getState().images.some((im) => String(im.src).startsWith('data:'))) return;
    fetch(base, {
      method: 'PUT', credentials: 'same-origin', keepalive: true,
      headers: saveHeaders, body: serialize()
    }).catch(() => { /* quá 64KB hoặc mất mạng: bỏ qua, đã có cảnh báo beforeunload */ });
  };

  /* Đóng bàn làm việc (chuyển trang trong ứng dụng): lưu nốt phần còn lại, không thử lại nữa. */
  R.destroy = () => {
    clearTimeout(timer);
    if (dirty && !saving) flush();
    destroyed = true;
  };

  R.markStale = () => {
    if (stale || destroyed || readOnly()) return;
    stale = true;
    clearTimeout(timer);
    hooks.onStale(true);
  };

  R.checkStale = async () => {
    await idle();
    const before = saves;
    const res = await fetch(base + '/updated-at', { credentials: 'same-origin' }).catch(() => null);
    if (!res?.ok) return; // không hỏi được thì thôi, lần nối lại sau sẽ hỏi tiếp
    const { updated_at } = await res.json();
    // Trong lúc hỏi mà mình vừa lưu thì mốc lệch là do mình
    if (saves === before && updated_at !== savedAt) R.markStale();
  };

  R.keepMine = () => {
    stale = false;
    hooks.onStale(false);
    dirty = true;
    clearTimeout(timer);
    void flush();
  };

  return R;
}
