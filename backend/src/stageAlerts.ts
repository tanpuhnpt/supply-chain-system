/* Tiến độ làm mẫu: danh sách giai đoạn và việc báo "giai đoạn trễ".
   Trễ = dòng đang ở trạng thái Đang làm mẫu, giai đoạn chưa xong (chưa có ngày thực tế kết thúc) mà đã qua ngày dự kiến kết thúc.
   Mỗi giai đoạn trễ chỉ báo một lần (late_notified_at); đổi ngày dự kiến kết thúc thì được báo lại. */
import { Prisma, notify, poStakeholders, tx, type Row } from './core.js';

/** Các giai đoạn của trạng thái "Đang làm mẫu", theo thứ tự thực hiện (khớp CHECK ở migration 9d và StageKey ở frontend). */
export const STAGES = ['mold_shipping', 'trial_planning', 'trial_run', 'insert_making', 'production_check', 'shipment'] as const;
export type Stage = (typeof STAGES)[number];

/** Tên tiếng Việt trong câu thông báo; frontend (notifications.ts) dịch lại theo đúng các tên này. */
export const STAGE_NAME_VI: Record<Stage, string> = {
  mold_shipping: 'Vận chuyển khuôn',
  trial_planning: 'Kiểm tra + sắp xếp thử khuôn',
  trial_run: 'Thử khuôn',
  insert_making: 'Chế tạo miếng ghép',
  production_check: 'Sản xuất + chạy rà + kiểm tra',
  shipment: 'Xuất hàng',
};

/** Giai đoạn trễ; bảng po_line_stages đặt bí danh `s`. */
export const STAGE_LATE = Prisma.sql`(s.actual_end IS NULL AND s.planned_end < CURRENT_DATE
  AND EXISTS (SELECT 1 FROM po_lines x WHERE x.id = s.po_line_id AND x.status = 'prototyping'))`;

/** Báo các giai đoạn vừa trễ cho Admin và người mua hàng được giao PO. Đánh dấu và báo trong cùng transaction, nên chạy
    song song (nhiều tiến trình) cũng không báo hai lần. Trả số giai đoạn đã báo. */
export async function checkLateStages() {
  return tx(async (db) => {
    const late = await db.$queryRaw<Row[]>`
      UPDATE po_line_stages s SET late_notified_at = now()
      FROM po_lines l
      WHERE l.id = s.po_line_id AND s.late_notified_at IS NULL AND ${STAGE_LATE}
      RETURNING s.po_line_id, s.stage, to_char(s.planned_end, 'DD/MM/YYYY') AS planned_end, l.line_code, l.po_id`;
    // Người nhận theo PO, lấy một lần cho mỗi PO
    const recipients = new Map<string, Promise<number[]>>();
    for (const r of late) {
      const key = String(r.po_id);
      if (!recipients.has(key)) recipients.set(key, poStakeholders(db, r.po_id));
      await notify(
        db,
        await recipients.get(key)!,
        'stage_late',
        'po_lines',
        r.po_line_id,
        `Dòng ${r.line_code}: giai đoạn ${STAGE_NAME_VI[r.stage as Stage]} trễ so với dự kiến (${r.planned_end})`,
      );
    }
    return late.length;
  });
}

const HOUR_MS = 3_600_000;

/** Kiểm tra lúc khởi động và mỗi giờ (không giữ tiến trình sống). */
export function startStageAlerts() {
  const run = () => checkLateStages().catch((e) => console.error('Kiểm tra giai đoạn trễ lỗi:', e instanceof Error ? e.message : e));
  setTimeout(run, 10_000).unref();
  setInterval(run, HOUR_MS).unref();
}
