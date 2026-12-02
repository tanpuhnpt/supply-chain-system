import { describe, expect, it } from 'vitest';
import { translateUi, type Tx } from './i18n/ui';
import { notificationParts } from './notifications';
import type { Notification } from './types';

const vi: Tx = (t, p) => translateUi('vi', t, p);
const zh: Tx = (t, p) => translateUi('zh', t, p);
const note = (type: string, body: string) => ({ type, body }) as Notification;
const text = (parts: { text: string }[]) => parts.map((p) => p.text).join('');

/* Câu mẫu lấy đúng như các lời gọi notify() ở backend; đổi câu ở backend thì test này phải đổi theo. */
describe('câu thông báo', () => {
  it('tách tham số và dịch, giữ mã dòng liền một khối', () => {
    const parts = notificationParts(note('line_delivered', 'Dòng PO-1-1-01-A01 đã nhận đủ hàng'), zh);
    expect(parts.find((p) => p.keep)).toEqual({ text: 'PO-1-1-01-A01', keep: true });
    expect(text(parts)).not.toContain('đã nhận đủ hàng');
  });

  it('giai đoạn làm mẫu trễ: dịch cả tên giai đoạn', () => {
    const body = 'Dòng RFQ-1051-3-02-B04: giai đoạn Thử khuôn trễ so với dự kiến (01/12/2026)';
    expect(text(notificationParts(note('stage_late', body), vi))).toBe(body);
    const cn = text(notificationParts(note('stage_late', body), zh));
    expect(cn).toContain('试模');
    expect(cn).toContain('RFQ-1051-3-02-B04');
    expect(cn).toContain('01/12/2026');
  });

  it('câu không khớp mẫu thì hiện nguyên văn', () => {
    expect(notificationParts(note('stage_late', 'Câu lạ'), zh)).toEqual([{ text: 'Câu lạ', keep: false }]);
  });

  it('mọi mẫu câu đều có bản tiếng Trung', () => {
    for (const [type, body] of [
      ['po_assigned', 'Bạn được giao phụ trách PO PO-1'],
      ['comment_mention', 'An nhắc đến bạn ở dòng L1'],
      ['comment_reply', 'An trả lời bình luận của bạn ở dòng L1'],
      ['comment', 'An bình luận ở dòng L1'],
      ['low_stock', 'Tồn thấp: VT-1 còn 3 (ngưỡng 10)'],
    ]) {
      expect(text(notificationParts(note(type, body), zh)), type).not.toBe(body);
    }
  });
});
