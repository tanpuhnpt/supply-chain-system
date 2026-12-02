import { memo, useEffect, useRef, useState, type CSSProperties, type DragEvent, type PointerEvent, type ReactNode } from 'react';
import {
  CameraIcon,
  FitIcon,
  GridIcon,
  LayerBottomIcon,
  LayerDownIcon,
  LayerTopIcon,
  LayerUpIcon,
  RenumberIcon,
  TrashIcon,
  UploadIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from './icons';
import type { Lang } from '../../i18n';
import { DRAG_THRESHOLD, TOUCH_DRAG_THRESHOLD, MIN_CELL, MAX_CELL } from './lib/config';
import { clamp, colName, pad2, uid, loadImage, readFileAsDataUrl } from './lib/utils';
import {
  addItem,
  adoptOrphans,
  catById,
  cellOf,
  compactNumbers,
  imageById,
  imageOf,
  itemById,
  itemCode,
  moveImageLayer,
  removeItem,
  renumberByPosition,
} from './lib/model';
import { pinchTo, resizeImage, visibleCells, zoomAt, type PinchStart } from './lib/view';
import { saveSnapshot } from './lib/exporter';
import SaveState from './SaveState';
import type { SaveStatus } from './lib/remote';
import type { BomImage, LayerMove, Size } from './lib/types';
import type { Bom } from './useBomController';

const isTyping = (e: KeyboardEvent) => (e.target as Element | null)?.closest?.('input, textarea, select, dialog');

/** Thao tác chuột (hoặc một ngón tay) đang diễn ra trên khung nhìn. */
type Action =
  | { mode: 'resize'; corner: string; moved: boolean; start: { ox: number; oy: number; w: number; h: number; nw: number; nh: number } }
  | { mode: 'marker'; id: string; moved: boolean; sx: number; sy: number; x: number; y: number }
  | { mode: 'pan'; sx: number; sy: number; px: number; py: number; moved?: undefined; dragKind?: undefined }
  | ClickAction;

interface ClickAction {
  mode: 'image' | 'background';
  imgId: string | null;
  sx: number;
  sy: number;
  px: number;
  py: number;
  ox: number;
  oy: number;
  wasSelected: boolean;
  moved: boolean;
  dragKind: 'pan' | 'moveImage' | null;
}

interface StageProps {
  bom: Bom;
  saveState: SaveStatus;
  /** Chỉ để React biết khi nào cần vẽ lại (bom.state thay đổi tại chỗ). */
  lang: Lang;
  dataRev: number;
  viewRev: number;
  /** Nút quay về, nằm đầu thanh trên cùng. */
  back?: ReactNode;
}

/** Khu vẽ: thanh công cụ, thước toạ độ, lưới không giới hạn, bản vẽ, marker; phóng to/thu nhỏ; tải ảnh.
    Chuột/bàn phím:
    • Bấm bản vẽ (chưa chọn) → chọn bản vẽ
    • Bản vẽ đã chọn: bấm → thêm marker; kéo → di chuyển bản vẽ trên lưới; kéo ô vuông ở góc → đổi kích thước
    • Kéo nền / chuột giữa / Space → di chuyển khung nhìn
    • Kéo marker → chỉnh vị trí
    • Esc → bỏ chọn; Delete → xoá marker (hoặc bản vẽ) đang chọn
    • Lăn chuột / vuốt touchpad → di chuyển khung nhìn; Ctrl + lăn chuột → phóng to/thu nhỏ
    Cảm ứng (trình duyệt không cuộn hay phóng to trang khi chạm vào khu vẽ, xem bom.css):
    • Một ngón: như chuột • Hai ngón: chụm/xoè để thu phóng, kéo để di chuyển khung nhìn
    Trong lúc đang sinh/cập nhật dòng vật tư (bom.lock) chỉ còn xem: chọn marker, di chuyển khung nhìn, phóng to, chụp ảnh. */
function Stage({ bom, saveState, back }: StageProps) {
  const s = bom.state;
  const ui = bom.ui;
  const t = bom.t;
  const locked = bom.lock !== null;
  const vpRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const action = useRef<Action | null>(null);
  const spaceDown = useRef(false);
  const touches = useRef(new Map<number, { x: number; y: number }>()); // các ngón tay đang chạm khung nhìn
  const pinch = useRef<PinchStart | null>(null);
  const wheelTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [size, setSize] = useState<Size>({ w: 0, h: 0 });
  const [panning, setPanning] = useState(false);

  const getSize = (): Size => {
    const v = vpRef.current;
    return v ? { w: v.clientWidth, h: v.clientHeight } : { w: 0, h: 0 };
  };

  const screenToWorld = (clientX: number, clientY: number) => {
    const st = bom.state;
    const r = (vpRef.current as HTMLDivElement).getBoundingClientRect();
    return { x: (clientX - r.left - st.pan.x) / st.zoom, y: (clientY - r.top - st.pan.y) / st.zoom };
  };

  /* ---------- khung nhìn ---------- */
  const setZoom = (z: number, cx?: number, cy?: number) => {
    if (zoomAt(bom.state, getSize(), z, cx, cy)) bom.commit({ view: true });
  };

  const moveLayer = (how: LayerMove) => {
    if (bom.lock || !moveImageLayer(bom.state, ui.imageSelected, how)) return;
    bom.commit({ view: true });
  };

  /** Tải một hoặc nhiều ảnh; ảnh mới được xếp sang phải các bản vẽ đã có. */
  const loadImageFiles = async (fileList: FileList | File[] | null) => {
    const st = bom.state;
    const files = Array.from(fileList ?? []);
    if (!files.length || bom.lock) return;
    const images = files.filter((f) => /^image\//.test(f.type));
    if (!images.length) {
      bom.toast(t('bom.toastOnlyImages'));
      return;
    }
    let added = 0;
    let last: BomImage | null = null;
    for (const file of images) {
      try {
        const src = await readFileAsDataUrl(file);
        const img = await loadImage(src);
        const im: BomImage = {
          id: uid('img'),
          src,
          w: img.naturalWidth,
          h: img.naturalHeight,
          nw: img.naturalWidth,
          nh: img.naturalHeight,
          ox: 0,
          oy: 0,
        };
        if (st.images.length) im.ox = Math.max(...st.images.map((x) => x.ox + x.w)) + st.cell;
        adoptOrphans(st, im);
        st.images.push(im);
        last = im;
        added++;
      } catch {
        bom.toast(t('bom.toastBadImage'));
      }
    }
    if (!added || !last) return;
    ui.imageSelected = null;
    bom.fitView();
    bom.commit();
    bom.toast(added === 1 ? t('bom.toastImageLoaded', { w: last.w, h: last.h }) : t('bom.toastImagesLoaded', { n: added }));
  };

  /** Xoá bản vẽ đang chọn cùng tất cả marker của nó (có xác nhận). */
  const deleteImage = async () => {
    const st = bom.state;
    const id = ui.imageSelected;
    if (bom.lock || !id || !imageById(st, id)) return;
    const n = st.items.filter((it) => it.imgId === id).length;
    if (!(await bom.confirm({ message: t('bom.confirmDeleteImage', { n }), okText: t('bom.deleteLayer') }))) return;
    const gone = new Set(st.items.filter((it) => it.imgId === id).map((it) => it.id));
    if (ui.selected && gone.has(ui.selected)) ui.selected = null;
    st.items = st.items.filter((it) => it.imgId !== id);
    st.images = st.images.filter((im) => im.id !== id);
    ui.imageSelected = null;
    compactNumbers(st);
    bom.commit();
    bom.toast(t('bom.toastImageDeleted'));
  };

  const clearSelection = () => {
    if (!ui.imageSelected && !ui.selected) return;
    ui.imageSelected = null;
    ui.selected = null;
    bom.refresh();
  };

  /* ---------- sự kiện toàn cục: kích thước khung, bàn phím, lăn chuột ---------- */
  useEffect(() => {
    const vp = vpRef.current as HTMLDivElement;
    bom.vpSize = getSize;
    setSize(getSize());
    const ro = new ResizeObserver(() => setSize(getSize()));
    ro.observe(vp);

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      if (e.code === 'Space' && !e.repeat) {
        spaceDown.current = true;
        setPanning(true);
        e.preventDefault();
      }
      const del = !bom.lock && (e.key === 'Delete' || e.key === 'Backspace');
      if (del && ui.selected) {
        removeItem(bom.state, ui.selected);
        ui.selected = null;
        bom.commit();
        e.preventDefault();
      } else if (del && ui.imageSelected) {
        void deleteImage();
        e.preventDefault();
      }
      if (e.key === 'Escape') clearSelection();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        spaceDown.current = false;
        setPanning(false);
      }
    };
    /* Gắn thủ công vì cần passive:false để chặn trình duyệt phóng to cả trang khi Ctrl + lăn */
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const st = bom.state;
      /* deltaMode: 0 = pixel, 1 = dòng, 2 = trang */
      const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? vp.clientHeight : 1;
      if (e.ctrlKey) {
        /* Ctrl + lăn chuột → phóng to/thu nhỏ tại vị trí con trỏ (1 nấc chuột ≈ 10%) */
        const r = vp.getBoundingClientRect();
        const step = clamp(-e.deltaY * k, -100, 100) / 100;
        setZoom(st.zoom * Math.pow(1.1, step), e.clientX - r.left, e.clientY - r.top);
        return;
      }
      st.pan.x -= (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * k;
      st.pan.y -= (e.shiftKey && !e.deltaX ? 0 : e.deltaY) * k;
      bom.commit({ view: true, save: false });
      clearTimeout(wheelTimer.current);
      wheelTimer.current = setTimeout(bom.save, 200);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      ro.disconnect();
      clearTimeout(wheelTimer.current);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      vp.removeEventListener('wheel', onWheel);
      bom.vpSize = () => ({ w: 800, h: 600 });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------- hai ngón tay ---------- */
  /** Điểm giữa (toạ độ khung nhìn) và khoảng cách của hai ngón đầu tiên. */
  const twoFingers = () => {
    const [a, b] = Array.from(touches.current.values());
    const r = (vpRef.current as HTMLDivElement).getBoundingClientRect();
    return {
      cx: (a.x + b.x) / 2 - r.left,
      cy: (a.y + b.y) / 2 - r.top,
      dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
    };
  };

  const startPinch = () => {
    const st = bom.state;
    pinch.current = { ...twoFingers(), zoom: st.zoom, pan: { ...st.pan } };
  };

  /** Ngón thứ hai chạm vào: bỏ thao tác của ngón đầu, trả marker hoặc bản vẽ đang kéo về chỗ cũ. */
  const cancelAction = () => {
    const a = action.current;
    action.current = null;
    ui.dragging = null;
    setPanning(false);
    if (!a) return;
    const st = bom.state;
    if (a.mode === 'marker') {
      const it = itemById(st, a.id);
      if (it) {
        it.x = a.x;
        it.y = a.y;
      }
    } else if (a.mode === 'resize') {
      const im = imageById(st, ui.imageSelected);
      if (im) {
        const { ox, oy, w, h } = a.start;
        Object.assign(im, { ox, oy, w, h });
      }
    } else if (a.mode !== 'pan' && a.dragKind === 'moveImage') {
      const im = imageById(st, a.imgId);
      if (im) {
        im.ox = a.ox;
        im.oy = a.oy;
      }
    }
    bom.commit({ view: true, save: false });
  };

  /* ---------- chuột và cảm ứng ---------- */
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button === 2) return;
    const st = bom.state;
    if (e.pointerType === 'touch') {
      if (e.isPrimary) {
        touches.current.clear();
        pinch.current = null;
      }
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      e.currentTarget.setPointerCapture(e.pointerId);
      if (touches.current.size === 2) {
        cancelAction();
        startPinch();
      }
      if (touches.current.size > 1) return;
    }
    const target = e.target as Element;
    const marker = target.closest<HTMLElement>('.marker');
    const handle = target.closest<HTMLElement>('.imgBox .rh');
    const selImg = imageById(st, ui.imageSelected);

    if (marker && bom.lock && e.button === 0 && !spaceDown.current) {
      bom.selectMarker(marker.dataset.id as string); // chỉ xem, không kéo
      return;
    }

    if (handle && !bom.lock && e.button === 0 && !spaceDown.current && selImg) {
      action.current = {
        mode: 'resize',
        corner: handle.dataset.corner ?? 'se',
        moved: false,
        start: { ox: selImg.ox, oy: selImg.oy, w: selImg.w, h: selImg.h, nw: selImg.nw, nh: selImg.nh },
      };
      e.preventDefault();
    } else if (marker && e.button === 0 && !spaceDown.current) {
      const id = marker.dataset.id as string;
      const it = itemById(st, id);
      action.current = { mode: 'marker', id, moved: false, sx: e.clientX, sy: e.clientY, x: it?.x ?? 0, y: it?.y ?? 0 };
      ui.dragging = id;
      bom.selectMarker(id);
    } else if (e.button === 1 || spaceDown.current) {
      action.current = { mode: 'pan', sx: e.clientX, sy: e.clientY, px: st.pan.x, py: st.pan.y };
      setPanning(true);
      e.preventDefault();
    } else {
      const box = bom.lock ? null : target.closest<HTMLElement>('.imgBox'); // khóa: bản vẽ coi như nền
      const im = box ? imageById(st, box.dataset.id) : null;
      action.current = {
        mode: im ? 'image' : 'background',
        imgId: im ? im.id : null,
        sx: e.clientX,
        sy: e.clientY,
        px: st.pan.x,
        py: st.pan.y,
        ox: im ? im.ox : 0,
        oy: im ? im.oy : 0,
        wasSelected: !!im && ui.imageSelected === im.id,
        moved: false,
        dragKind: null, // "pan" | "moveImage", xác định khi bắt đầu kéo
      };
    }
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const dragMarker = (e: PointerEvent, id: string) => {
    const st = bom.state;
    const it = itemById(st, id);
    const im = it && imageOf(st, it);
    if (!it || !im) return;
    const w = screenToWorld(e.clientX, e.clientY);
    it.x = clamp((w.x - im.ox) / im.w, 0, 1);
    it.y = clamp((w.y - im.oy) / im.h, 0, 1);
    if (action.current) action.current.moved = true;
    bom.commit({ view: true, save: false });
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (touches.current.has(e.pointerId)) {
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch.current) {
        const f = twoFingers();
        pinchTo(bom.state, pinch.current, f.cx, f.cy, f.dist);
        bom.commit({ view: true, save: false });
        return;
      }
    }
    const a = action.current;
    if (!a) return;
    const threshold = e.pointerType === 'touch' ? TOUCH_DRAG_THRESHOLD : DRAG_THRESHOLD;
    if (a.mode === 'marker') {
      // Cảm ứng: chạm để chọn không được làm marker xê dịch
      const still = Math.abs(e.clientX - a.sx) < threshold && Math.abs(e.clientY - a.sy) < threshold;
      if (e.pointerType === 'touch' && !a.moved && still) return;
      dragMarker(e, a.id);
      return;
    }
    if (a.mode === 'resize') {
      a.moved = true;
      const im = imageById(bom.state, ui.imageSelected);
      if (im) resizeImage(im, a.start, a.corner, screenToWorld(e.clientX, e.clientY));
      bom.commit({ view: true, save: false });
      return;
    }

    const st = bom.state;
    const dx = e.clientX - a.sx;
    const dy = e.clientY - a.sy;

    if (a.mode !== 'pan' && !a.moved) {
      if (Math.abs(dx) < threshold && Math.abs(dy) < threshold) return;
      a.moved = true;
      a.dragKind = a.mode === 'image' && a.wasSelected ? 'moveImage' : 'pan';
      if (a.dragKind === 'pan') setPanning(true);
    }

    if (a.mode === 'pan' || a.dragKind === 'pan') {
      st.pan.x = a.px + dx;
      st.pan.y = a.py + dy;
    } else if (a.dragKind === 'moveImage') {
      const im = imageById(st, a.imgId);
      if (im) {
        im.ox = Math.max(0, Math.round(a.ox + dx / st.zoom));
        im.oy = Math.max(0, Math.round(a.oy + dy / st.zoom));
      }
    }
    bom.commit({ view: true, save: false });
  };

  const onClickImage = (e: PointerEvent, a: ClickAction) => {
    const st = bom.state;
    if (!a.wasSelected) {
      ui.imageSelected = a.imgId;
      ui.selected = null;
      bom.refresh();
      return;
    }
    const im = imageById(st, a.imgId);
    if (!im) return;
    const w = screenToWorld(e.clientX, e.clientY);
    const x = (w.x - im.ox) / im.w;
    const y = (w.y - im.oy) / im.h;
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    const it = addItem(st, x, y, im.id);
    if (it) ui.selected = it.id;
    bom.commit();
  };

  /** e = null khi thao tác bị huỷ (pointercancel). */
  const finishAction = (e: PointerEvent | null) => {
    const a = action.current;
    if (!a) return;
    action.current = null;
    ui.dragging = null;
    setPanning(spaceDown.current);

    if (a.mode === 'resize') {
      if (a.moved) {
        const im = imageById(bom.state, ui.imageSelected);
        bom.commit(); // toạ độ/mã vật tư đã thay đổi
        if (im) bom.toast(t('bom.toastImageSize', { w: im.w, h: im.h, p: Math.round((im.w / (im.nw || im.w)) * 100) }));
      }
      return;
    }
    if (a.mode === 'marker') {
      if (a.moved) bom.commit();
      else bom.refresh();
      return;
    }
    if (a.mode === 'pan' || a.moved) {
      if (a.dragKind === 'moveImage')
        bom.commit(); // toạ độ/mã vật tư đã thay đổi
      else bom.commit({ view: true });
      return;
    }
    if (!e) return;
    if (a.mode === 'image') onClickImage(e, a);
    else clearSelection();
  };

  /** Nhấc ngón tay, thả chuột, hoặc trình duyệt huỷ thao tác (cancelled). */
  const onPointerEnd = (e: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const tracked = touches.current.delete(e.pointerId);
    if (pinch.current) {
      if (!tracked) return;
      if (touches.current.size > 1) {
        startPinch();
        return;
      }
      pinch.current = null;
      /* Còn một ngón: kéo tiếp khung nhìn; nhấc nốt thì lưu, không tính là chạm (không thêm marker) */
      const [rest] = Array.from(touches.current.values());
      if (!rest) {
        bom.commit({ view: true });
        return;
      }
      const { pan } = bom.state;
      action.current = { mode: 'pan', sx: rest.x, sy: rest.y, px: pan.x, py: pan.y };
      setPanning(true);
      return;
    }
    finishAction(cancelled ? null : e);
  };

  /** Kéo thả ảnh bản vẽ vào khu vẽ. */
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    void loadImageFiles(e.dataTransfer.files);
  };

  /* ---------- dựng giao diện ---------- */
  const transform = 'translate(' + s.pan.x + 'px,' + s.pan.y + 'px) scale(' + s.zoom + ')';
  const v = visibleCells(s, size);
  const selItem = ui.selected ? itemById(s, ui.selected) : null;
  const hl = selItem ? cellOf(s, selItem) : null;

  const gridLines = [];
  if (s.grid && size.w) {
    const step = Math.max(1, Math.ceil(5 / v.cs)); // tránh vẽ quá dày khi thu nhỏ
    const top = Math.max(0, s.pan.y);
    const left = Math.max(0, s.pan.x);
    for (let i = v.c0 - (v.c0 % step); i <= v.c1; i += step) {
      const x = Math.round(s.pan.x + i * v.cs) + 0.5;
      gridLines.push(<line key={'c' + i} x1={x} y1={top} x2={x} y2={size.h} className={i === 0 ? 'major' : undefined} />);
    }
    for (let r = v.r0 - (v.r0 % step); r <= v.r1; r += step) {
      const y = Math.round(s.pan.y + r * v.cs) + 0.5;
      gridLines.push(<line key={'r' + r} x1={left} y1={y} x2={size.w} y2={y} className={r === 0 ? 'major' : undefined} />);
    }
  }

  const colTicks = [];
  const rowTicks = [];
  if (size.w) {
    const colStep = Math.max(1, Math.ceil(26 / v.cs));
    const rowStep = Math.max(1, Math.ceil(16 / v.cs));
    for (let i = v.c0 - (v.c0 % colStep); i <= v.c1; i += colStep) {
      colTicks.push(
        <div
          key={i}
          className={'tick' + (hl && hl.c >= i && hl.c < i + colStep ? ' hl' : '')}
          style={{ left: s.pan.x + v.cs * i, width: v.cs * colStep }}
        >
          {colName(i)}
        </div>,
      );
    }
    for (let r = v.r0 - (v.r0 % rowStep); r <= v.r1; r += rowStep) {
      rowTicks.push(
        <div
          key={r}
          className={'tick' + (hl && hl.r >= r && hl.r < r + rowStep ? ' hl' : '')}
          style={{ top: s.pan.y + v.cs * r, height: v.cs * rowStep }}
        >
          {pad2(r + 1)}
        </div>,
      );
    }
  }

  const selIndex = s.images.findIndex((im) => im.id === ui.imageSelected);

  return (
    <div id="stageCol" className={locked ? 'locked' : undefined}>
      {/* Một thanh duy nhất: nút quay về, công cụ, trạng thái lưu. Thiếu chỗ thì xuống hàng (không cuộn ngang);
          màn hẹp ẩn chữ của các nút phụ, tên nút vẫn còn ở aria-label và khi rê chuột. */}
      <div id="toolbar">
        <span className="backSlot">{back}</span>
        <span className="sep" />
        <button className="tbtn zoomStep" title={t('bom.zoomOut')} aria-label={t('bom.zoomOut')} onClick={() => setZoom(s.zoom / 1.25)}>
          <ZoomOutIcon />
        </button>
        <span id="zoomLabel">{Math.round(s.zoom * 100)}%</span>
        <button className="tbtn zoomStep" title={t('bom.zoomIn')} aria-label={t('bom.zoomIn')} onClick={() => setZoom(s.zoom * 1.25)}>
          <ZoomInIcon />
        </button>
        <button
          className="tbtn"
          title={t('bom.zoomFit')}
          aria-label={t('bom.zoomFit')}
          onClick={() => {
            bom.fitView();
            bom.commit({ view: true });
          }}
        >
          <FitIcon />
        </button>
        <span className="sep" />
        <button
          className="tbtn"
          title={t('bom.renumberTip')}
          aria-label={t('bom.renumber')}
          disabled={locked}
          onClick={() => {
            if (!s.items.length) {
              bom.toast(t('bom.toastNoMarkers'));
              return;
            }
            renumberByPosition(s);
            bom.commit();
            bom.toast(t('bom.toastRenumbered'));
          }}
        >
          <RenumberIcon />
          <span>{t('bom.renumber')}</span>
        </button>
        <button
          className="tbtn"
          title={t('bom.grid')}
          aria-label={t('bom.grid')}
          aria-pressed={s.grid}
          onClick={() => {
            s.grid = !s.grid;
            bom.commit({ view: true });
          }}
        >
          <GridIcon />
          <span>{t('bom.grid')}</span>
        </button>
        <label className="cellSize" title={t('bom.cellSizeTip')}>
          <span>{t('bom.cellSize')}</span>{' '}
          <input
            type="number"
            id="cellInput"
            aria-label={t('bom.cellSize')}
            min={MIN_CELL}
            max={MAX_CELL}
            step="10"
            disabled={locked}
            key={s.cell}
            defaultValue={s.cell}
            onBlur={(e) => {
              const val = clamp(Math.round(Number(e.target.value)) || MIN_CELL, MIN_CELL, MAX_CELL);
              e.target.value = String(val);
              if (val !== s.cell) {
                s.cell = val;
                bom.commit();
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
          />{' '}
          px
        </label>
        <button className="tbtn" title={t('bom.snapshot')} aria-label={t('bom.snapshot')} onClick={() => void saveSnapshot(bom)}>
          <CameraIcon />
          <span>{t('bom.snapshot')}</span>
        </button>
        <span className="sep" />
        <button className="tbtn primary" disabled={locked} onClick={() => fileRef.current?.click()}>
          <UploadIcon />
          <span>{t('bom.addImage')}</span>
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            void loadImageFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <SaveState status={saveState} t={t} />
      </div>

      <div id="stageWrap" onDragEnter={(e) => e.preventDefault()} onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
        <div id="corner" />
        <div className="ruler" id="rulerTop">
          {colTicks}
        </div>
        <div className="ruler" id="rulerLeft">
          {rowTicks}
        </div>
        <div
          id="viewport"
          ref={vpRef}
          className={panning ? 'panning' : undefined}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(e) => onPointerEnd(e, false)}
          onPointerCancel={(e) => onPointerEnd(e, true)}
        >
          <div id="canvasLayer" className="world" style={{ transform, '--inv': 1 / s.zoom } as CSSProperties}>
            {s.images.map((im) => (
              <div
                key={im.id}
                data-id={im.id}
                className={'imgBox' + (ui.imageSelected === im.id ? ' sel' : '')}
                style={{ left: im.ox, top: im.oy, width: im.w, height: im.h }}
              >
                <img src={im.src} width={im.w} height={im.h} alt="" draggable={false} />
                {['nw', 'ne', 'sw', 'se'].map((corner) => (
                  <div key={corner} className={'rh ' + corner} data-corner={corner} />
                ))}
              </div>
            ))}
          </div>
          <svg id="gridLayer" width={size.w} height={size.h} viewBox={'0 0 ' + size.w + ' ' + size.h}>
            {gridLines}
          </svg>
          <div id="markerLayer" className="world" style={{ transform }}>
            {s.images.map((im) => (
              <div key={im.id} className="markerBox" style={{ left: im.ox, top: im.oy }}>
                {s.items
                  .filter((it) => it.imgId === im.id)
                  .map((it) => {
                    const cat = catById(s, it.catId) ?? s.cats[0];
                    return (
                      <div
                        key={it.id}
                        data-id={it.id}
                        className={'marker' + (ui.selected === it.id ? ' sel' : '') + (ui.dragging === it.id ? ' dragging' : '')}
                        style={
                          {
                            left: it.x * im.w,
                            top: it.y * im.h,
                            '--mk': cat.color,
                            transform: 'translate(-50%,-100%) scale(' + 1 / s.zoom + ')',
                          } as CSSProperties
                        }
                        title={itemCode(s, it)}
                      >
                        <div className="pin">{it.no}</div>
                        <div className="stem" />
                      </div>
                    );
                  })}
              </div>
            ))}
          </div>
          {!s.images.length && (
            <div id="emptyPlate">
              <strong>{t('bom.emptyTitle')}</strong>
              <span>{t('bom.emptySub')}</span>
            </div>
          )}
        </div>

        {!locked && selIndex >= 0 && (
          <div id="layerBar">
            <button
              title={t('bom.layerTop')}
              aria-label={t('bom.layerTop')}
              disabled={selIndex === s.images.length - 1}
              onClick={() => moveLayer('top')}
            >
              <LayerTopIcon />
            </button>
            <button
              title={t('bom.layerUp')}
              aria-label={t('bom.layerUp')}
              disabled={selIndex === s.images.length - 1}
              onClick={() => moveLayer('up')}
            >
              <LayerUpIcon />
            </button>
            <button title={t('bom.layerDown')} aria-label={t('bom.layerDown')} disabled={selIndex === 0} onClick={() => moveLayer('down')}>
              <LayerDownIcon />
            </button>
            <button
              title={t('bom.layerBottom')}
              aria-label={t('bom.layerBottom')}
              disabled={selIndex === 0}
              onClick={() => moveLayer('bottom')}
            >
              <LayerBottomIcon />
            </button>
            <span className="lb-sep" />
            <button className="lb-del" title={t('bom.deleteImage')} aria-label={t('bom.deleteImage')} onClick={() => void deleteImage()}>
              <TrashIcon />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default memo(Stage);
