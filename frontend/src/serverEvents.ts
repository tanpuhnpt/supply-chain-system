/* Sự kiện máy chủ đẩy tới (Server-Sent Events, xem backend/src/events.ts). Cả ứng dụng dùng chung một kết nối: mở khi có
   nơi đăng ký, đóng khi hết nơi đăng ký hoặc thẻ bị ẩn (HTTP/1.1 chỉ cho vài kết nối mỗi địa chỉ).
   Sự kiện chỉ báo "cái gì vừa đổi"; nơi nhận tự gọi lại API. `sync`: vừa nối (lại), có thể đã lọt sự kiện, nên tải lại. */
import { useEffect, useRef } from 'react';

export type ServerEvent =
  | { type: 'sync' }
  | { type: 'notifications' }
  | { type: 'bom'; po: number; origin: string | null }
  | { type: 'comments'; po: number; line: number }
  | { type: 'stages'; po: number; line: number };

/** Máy chủ từ chối kết nối (hết phiên, đang khởi động lại…) thì trình duyệt không tự thử lại: tự thử sau khoảng này. */
const RETRY_MS = 30_000;
const listeners = new Set<(e: ServerEvent) => void>();
let source: EventSource | null = null;
let retry: ReturnType<typeof setTimeout> | undefined;

const emit = (e: ServerEvent) => listeners.forEach((fn) => fn(e));

function open() {
  if (source || !listeners.size || document.visibilityState === 'hidden') return;
  clearTimeout(retry);
  const es = new EventSource('/api/events');
  es.onopen = () => emit({ type: 'sync' });
  es.onmessage = (m) => emit(JSON.parse(m.data) as ServerEvent);
  es.onerror = () => {
    // Đứt mạng hoặc máy chủ đóng định kỳ: trình duyệt tự nối lại (readyState = CONNECTING)
    if (es.readyState !== EventSource.CLOSED) return;
    close();
    retry = setTimeout(open, RETRY_MS);
  };
  source = es;
}

function close() {
  clearTimeout(retry);
  source?.close();
  source = null;
}

document.addEventListener('visibilitychange', () => (document.visibilityState === 'hidden' ? close() : open()));

/** Nghe sự kiện máy chủ trong thời gian thành phần đang hiển thị. `handler` luôn là bản của lần vẽ mới nhất. */
export function useServerEvents(handler: (e: ServerEvent) => void) {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    const listener = (e: ServerEvent) => latest.current(e);
    listeners.add(listener);
    open();
    return () => {
      listeners.delete(listener);
      if (!listeners.size) close();
    };
  }, []);
}
