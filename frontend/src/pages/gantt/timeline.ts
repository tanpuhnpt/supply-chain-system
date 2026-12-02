/* Tính toán trục thời gian của Gantt. Mọi mốc là "số ngày" (ngày lịch tính từ 1970-01-01) để không lệch múi giờ. */

const DAY_MS = 86_400_000;
/** Không vẽ quá xa hôm nay (đề phòng ngày nhập nhầm, ví dụ năm 2206, làm trục dài vô tận). */
const MAX_DISTANCE = 730;

export type GanttView = 'day' | 'week';

/** "YYYY-MM-DD" (cột ngày của dòng PO) → số ngày. */
export const dayOfDate = (iso: string) => Math.round(Date.parse(iso + 'T00:00:00Z') / DAY_MS);

/** Thời điểm (bình luận) → số ngày theo giờ của máy người xem. */
export const dayOfTime = (time: string | Date) => {
  const d = new Date(time);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS;
};

export const dateParts = (day: number) => {
  const d = new Date(day * DAY_MS);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
};

/** 0 = thứ Hai … 6 = Chủ nhật (ngày số 0 là thứ Năm). */
export const weekday = (day: number) => (((day + 3) % 7) + 7) % 7;
export const mondayOf = (day: number) => day - weekday(day);

/** Thanh của một dòng: dài đúng bằng chu kỳ sản xuất, kết thúc vào ngày dự kiến hoàn thành (tính cả hai đầu). */
export function barOf(line: { contract_date: string | null; lead_time_days: number | null; expected_date: string | null }) {
  if (!line.contract_date || line.lead_time_days === null || !line.expected_date) return null;
  const end = dayOfDate(line.expected_date);
  return { start: end - Math.max(line.lead_time_days, 1) + 1, end, days: line.lead_time_days };
}

/** Khoảng ngày cần vẽ: bao hết `marks` và hôm nay, chừa lề; chế độ tuần bắt đầu từ thứ Hai và đủ tuần. */
export function rangeOf(marks: number[], today: number, view: GanttView) {
  const near = marks.map((m) => Math.min(today + MAX_DISTANCE, Math.max(today - MAX_DISTANCE, m)));
  let start = Math.min(today, ...near) - 7;
  let end = Math.max(today, ...near) + 14;
  if (view === 'week') {
    start = mondayOf(start);
    end = Math.max(mondayOf(end) + 6, start + 16 * 7 - 1);
  } else end = Math.max(end, start + 44);
  return { start, end };
}

/** Hai ngày "YYYY-MM-DD" → khoảng ngày (tính cả hai đầu); thiếu một đầu thì không vẽ. */
export const spanOf = (start: string | null, end: string | null) =>
  start && end ? { start: dayOfDate(start), end: dayOfDate(end) } : null;

/** Thực tế: đã bắt đầu mà chưa kết thúc thì kéo tới hôm nay (không ngắn hơn một ngày). */
export function actualSpanOf(start: string | null, end: string | null, today: number) {
  if (!start) return null;
  const s = dayOfDate(start);
  return { start: s, end: Math.max(s, end ? dayOfDate(end) : today), running: !end };
}
