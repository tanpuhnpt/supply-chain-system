import type { LineStatus, Role } from './types';
import { msg, txNow, type UiText } from './i18n/ui';
import { UiError, apiError, responseError, send } from './errors';

export { errorText } from './errors';

// Phiên đăng nhập nằm trong cookie httpOnly do server cấp; trình duyệt tự gửi kèm mỗi request cùng origin.
async function request<T>(method: string, url: string, body?: unknown): Promise<{ data: T; res: Response }> {
  const res = await send('/api' + url, {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  // /auth/me và /auth/login tự xử lý 401 (chưa đăng nhập / sai mật khẩu); nơi khác thì phiên đã hết hạn
  if (res.status === 401 && !url.startsWith('/auth/')) window.location.assign('/login');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw apiError(res.status, data);
  return { data: data as T, res };
}
export const api = async <T>(method: string, url: string, body?: unknown): Promise<T> => (await request<T>(method, url, body)).data;
export const get = <T>(u: string) => api<T>('GET', u);

/** Dùng trong useEffect: đợi `load` rồi gọi `onData` (lỗi: `onError`, không có thì bỏ qua), trừ khi effect đã dọn
    (tham số đổi, rời trang) để kết quả cũ không ghi đè kết quả mới. Trả hàm dọn của effect. */
export function whileActive<T>(load: Promise<T>, onData: (data: T) => void, onError?: (e: unknown) => void) {
  let active = true;
  load.then(
    (data) => active && onData(data),
    (e) => active && onError?.(e),
  );
  return () => {
    active = false;
  };
}

/** Một trang của danh sách dài: máy chủ đặt header X-Has-More = 1 khi còn dòng sau trang này, và X-Total-Count
    (số dòng khớp bộ lọc) ở các danh sách phân trang theo số trang. */
export async function getPage<T>(url: string, limit: number): Promise<{ items: T[]; hasMore: boolean; total: number }> {
  const { data, res } = await request<T[]>('GET', `${url}${url.includes('?') ? '&' : '?'}limit=${limit}`);
  return { items: data, hasMore: res.headers.get('X-Has-More') === '1', total: Number(res.headers.get('X-Total-Count') ?? data.length) };
}
export const post = <T = unknown>(u: string, b?: unknown) => api<T>('POST', u, b ?? {});
export const patch = <T = unknown>(u: string, b: unknown) => api<T>('PATCH', u, b);
export const put = <T = unknown>(u: string, b: unknown) => api<T>('PUT', u, b);

export interface PdfFile {
  /** Địa chỉ blob; nơi hiển thị thu hồi khi đóng. */
  url: string;
  name: string;
}
type PdfViewer = (file: PdfFile) => void;
let viewer: PdfViewer | null = null;
/** Hộp xem PDF (PdfDialog) đăng ký ở đây; trả về hàm hủy đăng ký. */
export function setPdfViewer(show: PdfViewer) {
  viewer = show;
  return () => {
    viewer = null;
  };
}

/** Xem PDF trong hộp trên trang đang mở. Màn hình cảm ứng (cùng điều kiện `touch` trong styles.css) và trình duyệt
    không có trình xem PDF thì mở thẻ mới, vì khung nhúng ở đó không hiện được đủ trang.
    Tải blob trước để hiện lỗi gọn nếu phiên hết hạn hoặc dữ liệu sai. */
async function showPdf(url: string, init: RequestInit = {}) {
  const inPage = viewer !== null && navigator.pdfViewerEnabled && !window.matchMedia('(width < 40rem), (pointer: coarse)').matches;
  // Mở thẻ ngay trong lúc người dùng bấm (mở sau khi tải xong dễ bị trình duyệt chặn)
  const tab = inPage ? null : window.open('', '_blank');
  try {
    const res = await send('/api' + url, { credentials: 'same-origin', ...init });
    if (!res.ok) throw await responseError(res);
    const blob = URL.createObjectURL(await res.blob());
    const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'phieu.pdf';
    if (inPage && viewer) viewer({ url: blob, name });
    else if (tab) tab.location.href = blob;
    else if (!window.open(blob, '_blank'))
      throw new UiError(txNow('Trình duyệt chặn mở thẻ mới. Hãy cho phép cửa sổ bật lên rồi bấm "Xem PDF".'));
  } catch (e) {
    tab?.close();
    throw e;
  }
}
export const openPdf = (id: number) => showPdf(`/documents/${id}/pdf`);
/** Xem trước phiếu đang soạn (chưa lưu). */
export const previewPdf = (draft: unknown) =>
  showPdf('/documents/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draft) });

/** Ảnh của dòng phiếu: thu nhỏ, chuyển sang JPEG ngay trên máy rồi mới gửi lên. Trả về địa chỉ ảnh. */
export async function uploadDocImage(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new UiError(txNow('Không đọc được ảnh'));
  });
  const scale = Math.min(1, 800 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#fff'; // JPEG không có nền trong suốt
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const jpeg = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
  if (!jpeg) throw new UiError(txNow('Không đọc được ảnh'));
  const res = await send('/api/documents/images', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'image/jpeg' },
    body: jpeg,
  });
  const data = (await res.json().catch(() => ({}))) as { url?: string };
  if (!res.ok) throw apiError(res.status, data);
  if (!data.url) throw new UiError(txNow('Không tải được ảnh lên'));
  return data.url;
}

/** Thêm `item` vào danh sách nếu chưa có, bỏ đi nếu đã có. */
export const toggleItem = <T>(list: T[], item: T): T[] => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

/** Tên vai trò và trạng thái dòng PO; hiển thị qua tx() để đổi theo ngôn ngữ. */
export const ROLE_LABEL: Record<Role, UiText> = {
  admin: msg('Quản trị viên'),
  purchaser: msg('Người mua hàng'),
  warehouse: msg('Nhân viên kho'),
};
export const STATUS_LABEL: Record<LineStatus, UiText> = {
  pending: msg('Chờ xử lý'),
  inquiry: msg('Đang hỏi giá'),
  prototyping: msg('Đang làm mẫu'),
  in_production: msg('Đang sản xuất'),
  half_delivery: msg('Giao một phần'),
  delivered: msg('Đã giao đủ'),
};
export const MANUAL_STATUSES: LineStatus[] = ['pending', 'inquiry', 'prototyping', 'in_production'];
/** Mốc thời gian → "hh:mm dd/mm/yyyy" (không hiện giây). */
export const fmtDate = (s?: string | null) =>
  s ? new Date(s).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
export const fmtMoney = (n?: number | null) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
/** Số tiền cho thẻ số liệu: từ một triệu trở lên viết gọn (125M, 1.25B) để không bị ngắt giữa số. */
export const fmtMoneyShort = (n?: number | null) =>
  Math.abs(Number(n || 0)) < 1e6 ? fmtMoney(n) : Number(n).toLocaleString('en-US', { notation: 'compact', maximumFractionDigits: 2 });
/** Đơn giá giữ tới 4 chữ số lẻ. */
export const fmtPrice = (n?: number | null) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 4 });
/** Ngày "YYYY-MM-DD" (cột `date`) hoặc mốc thời gian → "dd/mm/yyyy"; không có thì "—". */
export const fmtDay = (s?: string | null) => {
  if (!s) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s.split('-').reverse().join('/'); // cột `date`: không đổi theo múi giờ
  return new Date(s).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
};
