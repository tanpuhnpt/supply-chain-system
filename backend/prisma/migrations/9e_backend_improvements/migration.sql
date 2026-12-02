-- 1. Tồn kho theo từng chỗ (vật tư, kho, vị trí cụ thể) lưu sẵn, cộng dồn bằng trigger mỗi khi ghi sổ kho.
--    Trước đây view inventory_balances gom toàn bộ stock_transactions mỗi lần đọc; sổ kho chỉ thêm (không sửa, không xóa)
--    nên số cộng dồn luôn khớp tổng của sổ.
--    `position_key` = COALESCE(position, '') làm khóa (khóa chính không nhận NULL); vì vậy sổ kho không được ghi vị trí rỗng.
ALTER TABLE "stock_transactions" ADD CONSTRAINT "stock_transactions_position_check" CHECK ("position" IS NULL OR "position" <> '');

CREATE TABLE "stock_balances" (
  "material_id" BIGINT NOT NULL,
  "location_id" BIGINT NOT NULL,
  "position_key" TEXT NOT NULL,
  "position" TEXT,
  "qty" DECIMAL NOT NULL DEFAULT 0,
  CONSTRAINT "stock_balances_pkey" PRIMARY KEY ("material_id", "location_id", "position_key")
);

INSERT INTO "stock_balances" ("material_id", "location_id", "position_key", "position", "qty")
SELECT "material_id", "location_id", COALESCE("position", ''), "position", SUM("qty_delta")
FROM "stock_transactions"
GROUP BY "material_id", "location_id", "position";

CREATE FUNCTION stock_balances_apply() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO stock_balances (material_id, location_id, position_key, position, qty)
  VALUES (NEW.material_id, NEW.location_id, COALESCE(NEW.position, ''), NEW.position, NEW.qty_delta)
  ON CONFLICT (material_id, location_id, position_key) DO UPDATE SET qty = stock_balances.qty + EXCLUDED.qty;
  RETURN NULL;
END $$;

CREATE TRIGGER stock_transactions_balance AFTER INSERT ON "stock_transactions"
  FOR EACH ROW EXECUTE FUNCTION stock_balances_apply();

-- View giữ nguyên cột và ý nghĩa (chỗ còn hàng; chỗ đã hết sạch ở mọi vị trí của một kho thì một dòng 0, vị trí rỗng),
-- nhưng đọc từ bảng nhỏ ở trên và không dùng CTE, để điều kiện `material_id = …` được đẩy xuống dùng khóa chính.
DROP VIEW "inventory_balances";
CREATE VIEW "inventory_balances" AS
  SELECT material_id, location_id, position, qty FROM stock_balances WHERE qty <> 0
  UNION ALL
  SELECT material_id, location_id, NULL::text, 0::numeric FROM stock_balances
  GROUP BY material_id, location_id
  HAVING bool_and(qty = 0);

-- 2. Danh sách thông báo lọc theo người nhận, mới nhất trước; lịch sử kho sắp theo thời gian
CREATE INDEX "notifications_user_created_idx" ON "notifications" ("user_id", "created_at" DESC);
CREATE INDEX "stock_txn_created_idx" ON "stock_transactions" ("created_at");

-- 3. Bảng cấu hình không còn nơi nào dùng (ngưỡng chung đã chuyển thành ngưỡng riêng từng PO ở migration 9)
DROP TABLE "settings";

-- 4. Hai bảng không còn nơi nào dùng: nhật ký in nhãn QR (tính năng ghi nhật ký đã bỏ, vẫn in được nhãn) và import_jobs
DROP TABLE "label_print_log";
DROP TABLE "import_jobs";
