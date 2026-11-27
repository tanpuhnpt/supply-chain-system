-- Các cột nhập tay của dòng PO cho chế độ Bảng tính: số bản vẽ, số lượng/bộ, link so sánh giá,
-- ô tick xác nhận (tick/bỏ tự do), ghi chú, lịch sử đổi mã (chữ tự do).
ALTER TABLE "po_lines"
  ADD COLUMN "drawing_no" TEXT,
  ADD COLUMN "qty_per_set" DECIMAL,
  ADD COLUMN "price_compare_url" TEXT,
  ADD COLUMN "is_confirmed" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "note" TEXT,
  ADD COLUMN "code_change_log" TEXT;
