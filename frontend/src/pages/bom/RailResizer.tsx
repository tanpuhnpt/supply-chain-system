import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useI18n } from '../../i18n';
import { clamp } from './lib/utils';

/** Độ rộng nhỏ nhất của cột mã hoá (px). Lớn nhất: 60% bề ngang khu BOM. */
const MIN_W = 260;
/** Độ rộng mặc định: 360px, cửa sổ hẹp (máy tính bảng dọc) thì thu theo 36% để khu vẽ còn đủ chỗ. */
const defaultWidth = () => clamp(Math.round(window.innerWidth * 0.36), MIN_W, 360);
const STORE_KEY = 'bom.railWidth';
/** Bước đổi độ rộng bằng phím mũi tên. */
const STEP = 24;

const maxOf = (el: Element | null) => Math.max(MIN_W, Math.round((el?.parentElement?.clientWidth ?? 1200) * 0.6));

/** Độ rộng cột mã hoá, nhớ trên trình duyệt này (localStorage) cho mọi PO. */
export function useRailWidth() {
  const [width, setWidth] = useState(() => {
    const saved = Number(localStorage.getItem(STORE_KEY));
    return Number.isFinite(saved) && saved >= MIN_W ? saved : defaultWidth();
  });
  const set = (w: number) => {
    setWidth(w);
    try {
      localStorage.setItem(STORE_KEY, String(w));
    } catch {
      /* chế độ riêng tư: chỉ không nhớ được */
    }
  };
  return [width, set] as const;
}

/** Thanh kéo giữa khu vẽ và cột mã hoá: kéo sang trái để nới rộng cột, bấm đúp để về độ rộng mặc định.
    Bàn phím: ← → đổi độ rộng, Home về mặc định. Màn hẹp (cột xếp dưới khu vẽ) thì ẩn. */
export default function RailResizer({ width, onChange }: { width: number; onChange: (w: number) => void }) {
  const { t } = useI18n();
  const drag = useRef<{ x: number; w: number; max: number } | null>(null);
  const [active, setActive] = useState(false);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, w: width, max: maxOf(e.currentTarget) };
    setActive(true);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (d) onChange(Math.round(clamp(d.w + d.x - e.clientX, MIN_W, d.max)));
  };
  const finish = () => {
    drag.current = null;
    setActive(false);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const max = maxOf(e.currentTarget);
    if (e.key === 'ArrowLeft') onChange(clamp(width + STEP, MIN_W, max));
    else if (e.key === 'ArrowRight') onChange(clamp(width - STEP, MIN_W, max));
    else if (e.key === 'Home') onChange(defaultWidth());
    else return;
    e.preventDefault();
  };

  return (
    <div
      id="railResizer"
      className={active ? 'active' : undefined}
      role="separator"
      aria-orientation="vertical"
      tabIndex={0}
      aria-label={t('bom.resizeRail')}
      title={t('bom.resizeRail')}
      aria-valuenow={width}
      aria-valuemin={MIN_W}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
      onDoubleClick={() => onChange(defaultWidth())}
      onKeyDown={onKeyDown}
    />
  );
}
