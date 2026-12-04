/* Nội dung thông báo: máy chủ lưu sẵn một câu tiếng Việt (backend: các lời gọi notify()).
   Ở đây tách tham số ra khỏi câu theo đúng mẫu đó rồi soạn lại bằng tx('…') để hiển thị được tiếng Trung.
   Đổi câu thông báo ở backend thì sửa mẫu tương ứng ở đây; câu không khớp mẫu nào thì hiện nguyên văn. */
import { msg, type Tx, type UiText } from './i18n';
import type { Notification } from './types';

/** [loại thông báo, mẫu câu tiếng Việt của máy chủ, câu hiển thị, tên các tham số theo thứ tự nhóm bắt] */
const PATTERNS: [string, RegExp, UiText, string[]][] = [
  ['line_delivered', /^Dòng (.+) đã nhận đủ hàng$/, msg('Dòng {line} đã nhận đủ hàng'), ['line']],
  ['po_assigned', /^Bạn được giao phụ trách PO (.+)$/, msg('Bạn được giao phụ trách PO {po}'), ['po']],
  ['comment_mention', /^(.+) nhắc đến bạn ở dòng (.+)$/, msg('{name} nhắc đến bạn ở dòng {line}'), ['name', 'line']],
  [
    'comment_reply',
    /^(.+) trả lời bình luận của bạn ở dòng (.+)$/,
    msg('{name} trả lời bình luận của bạn ở dòng {line}'),
    ['name', 'line'],
  ],
  ['comment', /^(.+) bình luận ở dòng (.+)$/, msg('{name} bình luận ở dòng {line}'), ['name', 'line']],
  [
    'stage_late',
    /^Dòng (.+): giai đoạn (.+) trễ so với dự kiến \((\S+)\)$/,
    msg('Dòng {line}: giai đoạn {stage} trễ so với dự kiến ({date})'),
    ['line', 'stage', 'date'],
  ],
  ['low_stock', /^Tồn thấp: (.+) còn (\S+) \(ngưỡng (\S+)\)$/, msg('Tồn thấp: {code} còn {qty} (ngưỡng {min})'), ['code', 'qty', 'min']],
];

/** Một đoạn của câu thông báo; `keep`: mã (dòng, PO, vật tư) không được xuống dòng ở giữa, kể cả tại dấu gạch nối. */
export interface NotificationPart {
  text: string;
  keep: boolean;
}

/** Tên giai đoạn làm mẫu trong câu của máy chủ (backend: STAGE_NAME_VI trong stageAlerts.ts) → câu dịch được. */
const STAGE_NAMES = new Set<string>([
  msg('Vận chuyển khuôn'),
  msg('Kiểm tra + sắp xếp thử khuôn'),
  msg('Thử khuôn'),
  msg('Chế tạo miếng ghép'),
  msg('Sản xuất + chạy rà + kiểm tra'),
  msg('Xuất hàng'),
]);

/** Tham số là mã, hiển thị liền một khối. */
const CODE_PARAMS = new Set(['line', 'po', 'code']);

/** Câu thông báo theo ngôn ngữ đang dùng, tách thành các đoạn để giữ nguyên các mã trên một dòng. */
export function notificationParts(n: Notification, tx: Tx): NotificationPart[] {
  for (const [type, re, text, names] of PATTERNS) {
    if (type !== n.type) continue;
    const m = re.exec(n.body);
    if (!m) continue;
    // Thay mã bằng dấu giữ chỗ \u0000i\u0000 rồi tách câu đã dịch theo dấu đó
    const values = names.map((k, i) => (k === 'stage' && STAGE_NAMES.has(m[i + 1]) ? tx(m[i + 1] as UiText) : m[i + 1]));
    const params = Object.fromEntries(names.map((k, i) => [k, CODE_PARAMS.has(k) ? `\u0000${i}\u0000` : values[i]]));
    return tx(text, params)
      .split('\u0000')
      .map((piece, i) => (i % 2 ? { text: values[Number(piece)], keep: true } : { text: piece, keep: false }));
  }
  return [{ text: n.body, keep: false }];
}

/** Nhóm để lọc trong khung thông báo; khớp NOTIFICATION_GROUPS ở backend (routes/misc.ts). `roles`: vai trò nhận được nhóm này. */
export const NOTIFICATION_GROUPS = [
  { key: 'comment', label: msg('Bình luận'), roles: ['admin', 'purchaser'] },
  { key: 'assign', label: msg('Giao việc'), roles: ['purchaser'] },
  { key: 'delivery', label: msg('Giao hàng'), roles: ['admin', 'purchaser'] },
  { key: 'sample', label: msg('Làm mẫu'), roles: ['admin', 'purchaser'] },
  { key: 'stock', label: msg('Tồn kho'), roles: ['admin', 'warehouse'] },
] as const;
export type NotificationGroup = (typeof NOTIFICATION_GROUPS)[number]['key'];
