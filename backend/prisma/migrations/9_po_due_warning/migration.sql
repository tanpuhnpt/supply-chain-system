-- Ngưỡng cảnh báo đặt riêng cho từng PO, tính bằng ngày: dòng chưa giao đủ được cảnh báo "sắp đến hạn" khi còn
-- không quá N ngày tới ngày hoàn thành dự kiến (expected_date = ngày phát hợp đồng + chu kỳ sản xuất).
-- Thay cho cấu hình chung "overdue_threshold" (số dòng quá hạn tối đa của mọi PO), nên xóa khóa đó.
ALTER TABLE "purchase_orders" ADD COLUMN "due_warning_days" INTEGER NOT NULL DEFAULT 7;
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_due_warning_days_check" CHECK ("due_warning_days" >= 0);
DELETE FROM "settings" WHERE "key" = 'overdue_threshold';
