/* Bộ điều khiển bàn làm việc BOM.

   Trạng thái BOM (bom.state) là một đối tượng thay đổi trực tiếp (có thể rất lớn vì chứa cả danh sách bản vẽ,
   nên không sao chép mỗi lần kéo chuột). Mọi thay đổi kết thúc bằng bom.commit() để lên lịch lưu và vẽ lại:
     bom.commit()                             đổi dữ liệu: lưu + vẽ lại tất cả
     bom.commit({ view: true })               chỉ đổi khung nhìn (zoom/pan/lưới…): lưu + vẽ lại khu vẽ
     bom.commit({ view: true, save: false })  đang kéo thả: chỉ vẽ lại khu vẽ
     bom.refresh()                            chỉ đổi lựa chọn: vẽ lại, không lưu */
import { useEffect, useRef, useState } from 'react';
import type { Lang, Translate } from '../../i18n';
import { translate } from '../../i18n';
import { createState } from './lib/model';
import { fitView } from './lib/view';
import type { Remote } from './lib/remote';
import type { BomState, BomUi, Size } from './lib/types';

export interface ConfirmOptions {
  message: string;
  title?: string;
  okText?: string;
  /** Mặc định true: nút đồng ý màu đỏ (hành động phá huỷ). */
  danger?: boolean;
  /** Hộp thoại chỉ để thông báo: ẩn nút huỷ. */
  hideCancel?: boolean;
}

export interface CommitOptions {
  save?: boolean;
  view?: boolean;
}

/** null: sửa được; busy: đang sinh/cập nhật dòng vật tư (tạm không cho sửa). */
export type BomLock = null | 'busy';

export interface Bom {
  state: BomState;
  ui: BomUi;
  remote: Remote | null;
  /** Khác null thì không được sửa BOM (vẫn xem, phóng to, sao chép, chụp ảnh). */
  lock: BomLock;
  setLock: (lock: BomLock) => void;
  lang: Lang;
  /** Dịch theo ngôn ngữ giao diện hiện tại (cập nhật mỗi lần Workbench render). */
  t: Translate;
  /** Kích thước thật của khung nhìn (Stage ghi đè khi gắn vào). */
  vpSize: () => Size;
  save: () => void;
  commit: (opts?: CommitOptions) => void;
  refresh: () => void;
  fitView: () => void;
  selectMarker: (id: string) => void;
  toast: (msg: string) => void;
  confirm: (opts: ConfirmOptions | string) => Promise<boolean>;
  openSettings: () => void;
}

export type DialogState = { type: 'settings' };

/** Số lần cần vẽ lại: `data` (danh sách bên phải, hộp thoại…) và `view` (khu vẽ). */
export interface Revs {
  data: number;
  view: number;
}

export function useBomController() {
  const [revs, setRevs] = useState<Revs>({ data: 0, view: 0 });
  const [toast, setToast] = useState({ msg: '', on: false });
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [confirmReq, setConfirmReq] = useState<ConfirmOptions | null>(null);
  const confirmResolver = useRef<((ok: boolean) => void) | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const [bom] = useState<Bom>(() => {
    const b: Bom = {
      state: createState(null, ''),
      ui: { imageSelected: null, selected: null, dragging: null },
      remote: null,
      lock: null,
      setLock: (lock) => {
        b.lock = lock;
        if (lock) b.ui.imageSelected = null;
        b.refresh();
      },
      lang: 'vi',
      t: (key, params) => translate(b.lang, key, params),
      vpSize: () => ({ w: 800, h: 600 }),
      save: () => {
        if (!b.lock) b.remote?.scheduleSave();
      },
      commit: ({ save = true, view = false } = {}) => {
        if (save) b.save();
        setRevs((r) => ({ data: view ? r.data : r.data + 1, view: r.view + 1 }));
      },
      refresh: () => b.commit({ save: false }),
      fitView: () => fitView(b.state, b.vpSize()),
      selectMarker: (id) => {
        b.ui.selected = id;
        b.refresh();
      },
      toast: (msg) => {
        setToast({ msg, on: true });
        clearTimeout(toastTimer.current);
        toastTimer.current = setTimeout(() => setToast((x) => ({ ...x, on: false })), 2200);
      },
      confirm: (opts) =>
        new Promise<boolean>((resolve) => {
          confirmResolver.current?.(false); // đang có hộp thoại khác → coi như huỷ
          confirmResolver.current = resolve;
          setConfirmReq(typeof opts === 'string' ? { message: opts } : opts);
        }),
      openSettings: () => setDialog({ type: 'settings' }),
    };
    return b;
  });

  const resolveConfirm = (ok: boolean) => {
    const done = confirmResolver.current;
    confirmResolver.current = null;
    setConfirmReq(null);
    done?.(ok);
  };

  useEffect(() => () => clearTimeout(toastTimer.current), []);

  return { bom, revs, toast, dialog, closeDialog: () => setDialog(null), confirmReq, resolveConfirm };
}
