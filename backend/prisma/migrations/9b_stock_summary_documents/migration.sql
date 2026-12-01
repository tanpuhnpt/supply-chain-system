-- Phiếu kiểm kê (stocktake) và phiếu tổng hợp nhiều loại giao dịch (mixed).
ALTER TYPE "doc_type" ADD VALUE 'stocktake';
ALTER TYPE "doc_type" ADD VALUE 'mixed';

-- Số liệu chụp lại trên từng dòng của hai loại phiếu mới (phiếu nhập, xuất để trống).
ALTER TABLE "document_lines"
  ADD COLUMN "line_type" "txn_type",
  ADD COLUMN "occurred_at" TIMESTAMPTZ(6),
  ADD COLUMN "location_code" TEXT,
  ADD COLUMN "position" TEXT,
  ADD COLUMN "qty_delta" DECIMAL,
  ADD COLUMN "system_qty" DECIMAL,
  ADD COLUMN "counted_qty" DECIMAL;
