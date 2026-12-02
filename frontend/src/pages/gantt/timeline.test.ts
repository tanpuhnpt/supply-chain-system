import { describe, expect, it } from 'vitest';
import { actualSpanOf, barOf, dateParts, dayOfDate, mondayOf, rangeOf, spanOf, weekday } from './timeline';

const d = dayOfDate;

describe('trục thời gian Gantt', () => {
  it('đổi ngày qua lại không lệch múi giờ', () => {
    expect(d('1970-01-01')).toBe(0);
    expect(dateParts(d('2026-12-02'))).toEqual({ y: 2026, m: 12, d: 2 });
  });

  it('thứ trong tuần: 0 = thứ Hai', () => {
    expect(weekday(d('2026-11-30'))).toBe(0); // thứ Hai
    expect(weekday(d('2026-12-06'))).toBe(6); // Chủ nhật
    expect(mondayOf(d('2026-12-06'))).toBe(d('2026-11-30'));
  });

  it('thanh chu kỳ sản xuất kết thúc đúng ngày dự kiến, dài bằng số ngày', () => {
    expect(barOf({ contract_date: '2026-12-01', lead_time_days: 10, expected_date: '2026-12-11' })).toEqual({
      start: d('2026-12-02'),
      end: d('2026-12-11'),
      days: 10,
    });
    expect(barOf({ contract_date: null, lead_time_days: 10, expected_date: null })).toBeNull();
  });

  it('khoảng vẽ bao các mốc và hôm nay; chế độ tuần bắt đầu thứ Hai', () => {
    const today = d('2026-12-02');
    const r = rangeOf([d('2026-11-01'), d('2026-12-20')], today, 'day');
    expect(r.start).toBeLessThanOrEqual(d('2026-11-01'));
    expect(r.end).toBeGreaterThanOrEqual(d('2026-12-20'));
    const w = rangeOf([today], today, 'week');
    expect(weekday(w.start)).toBe(0);
    // Ngày nhập nhầm rất xa không kéo trục dài vô tận
    expect(rangeOf([d('2206-01-01')], today, 'day').end).toBeLessThan(today + 800);
  });

  it('đoạn giai đoạn: dự kiến cần đủ hai đầu; thực tế đang làm kéo tới hôm nay', () => {
    const today = d('2026-12-02');
    expect(spanOf('2026-11-01', '2026-11-05')).toEqual({ start: d('2026-11-01'), end: d('2026-11-05') });
    expect(spanOf('2026-11-01', null)).toBeNull();
    expect(actualSpanOf(null, null, today)).toBeNull();
    expect(actualSpanOf('2026-11-28', null, today)).toEqual({ start: d('2026-11-28'), end: today, running: true });
    expect(actualSpanOf('2026-11-28', '2026-11-30', today)).toEqual({ start: d('2026-11-28'), end: d('2026-11-30'), running: false });
    // Bắt đầu trong tương lai: vẫn rộng ít nhất một ngày
    expect(actualSpanOf('2026-12-10', null, today)).toEqual({ start: d('2026-12-10'), end: d('2026-12-10'), running: true });
  });
});
