import { notify, poStakeholders, lockRow, num, type Db } from './core.js';
import type { LineStatus } from './generated/prisma/client.js';

/**
 * Tính lại số đã nhận và trạng thái của dòng PO (mục 5.3):
 * - số đã nhận = tổng qty_delta của giao dịch `inbound` có po_line_id = dòng
 * - 0 < nhận < hợp đồng -> half_delivery; nhận >= hợp đồng -> delivered
 * Trạng thái được ghi vào po_line_status_history khi đổi.
 */
export async function recomputeLineStatus(db: Db, lineId: number, userId: number) {
  await lockRow(db, 'po_lines', lineId);
  const line = await db.poLine.findUniqueOrThrow({ where: { id: lineId } });
  const agg = await db.stockTransaction.aggregate({
    where: { po_line_id: lineId, type: 'inbound' },
    _sum: { qty_delta: true },
  });
  const received = num(agg._sum.qty_delta);
  const contractQty = num(line.contract_qty);

  let next: LineStatus = line.status;
  if (contractQty > 0 && received >= contractQty) next = 'delivered';
  else if (received > 0) next = 'half_delivery';
  else if (line.status === 'half_delivery' || line.status === 'delivered') next = 'in_production';

  if (next !== line.status) {
    await db.poLine.update({ where: { id: lineId }, data: { status: next } });
    await db.poLineStatusHistory.create({
      data: { po_line_id: lineId, from_status: line.status, to_status: next, user_id: userId },
    });
    if (next === 'delivered') {
      await notify(
        db,
        await poStakeholders(db, line.po_id),
        'line_delivered',
        'po_lines',
        lineId,
        `Dòng ${line.line_code} đã nhận đủ hàng`,
      );
    }
  }
  return { received, status: next };
}
