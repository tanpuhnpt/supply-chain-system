-- Gộp ngưỡng tồn thấp vào bảng vật tư (quan hệ 1-1; NULL = chưa đặt ngưỡng) và bỏ nhật ký thay đổi.

-- Chép ngưỡng trước khi bỏ bảng.
ALTER TABLE "materials" ADD COLUMN "min_qty" DECIMAL;
UPDATE "materials" m SET "min_qty" = r."min_qty" FROM "material_stock_rules" r WHERE r."material_id" = m."id";
DROP TABLE "material_stock_rules";

DROP TABLE "audit_log";
