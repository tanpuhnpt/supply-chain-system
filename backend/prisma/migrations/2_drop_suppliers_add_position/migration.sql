-- Bỏ bảng nhà cung cấp (dòng PO giữ tên dạng chữ), bỏ vô hiệu hóa vật tư,
-- và lưu vị trí cụ thể (hàng, kệ…) của mỗi lần nhập kho.

-- Chép tên nhà cung cấp trước khi bỏ bảng.
ALTER TABLE "po_lines" ADD COLUMN "supplier_name" TEXT;
UPDATE "po_lines" l SET "supplier_name" = s."name" FROM "suppliers" s WHERE s."id" = l."supplier_id";
UPDATE "documents" d SET "partner_name" = s."name"
FROM "suppliers" s WHERE s."id" = d."supplier_id" AND COALESCE(btrim(d."partner_name"), '') = '';

ALTER TABLE "po_lines" DROP CONSTRAINT "po_lines_supplier_id_fkey";
ALTER TABLE "documents" DROP CONSTRAINT "documents_supplier_id_fkey";
DROP INDEX "po_lines_supplier_idx";
ALTER TABLE "po_lines" DROP COLUMN "supplier_id";
ALTER TABLE "documents" DROP COLUMN "supplier_id";
DROP TABLE "suppliers";

-- Mọi vật tư đều dùng được (vật tư từng bị vô hiệu hóa được kích hoạt lại).
ALTER TABLE "materials" DROP COLUMN "is_active";

-- Chỉ giao dịch nhập có giá trị; giao dịch cũ để trống.
ALTER TABLE "stock_transactions" ADD COLUMN "position" TEXT;

-- Các vị trí cụ thể của vật tư tại mỗi vị trí kho: lấy từ những lần nhập kể từ lần gần nhất tồn về 0.
-- (Thứ tự id là thứ tự phát sinh vì giao dịch của một vật tư được khóa tuần tự.)
CREATE VIEW inventory_positions AS
  WITH running AS (
    SELECT id, material_id, location_id, position,
           SUM(qty_delta) OVER (PARTITION BY material_id, location_id ORDER BY id) AS balance
    FROM stock_transactions
  ), marked AS (
    SELECT id, material_id, location_id, position,
           MAX(id) FILTER (WHERE balance = 0) OVER (PARTITION BY material_id, location_id) AS emptied_id
    FROM running
  )
  SELECT material_id, location_id, string_agg(DISTINCT position, '; ' ORDER BY position) AS positions
  FROM marked
  WHERE position IS NOT NULL AND id > COALESCE(emptied_id, 0)
  GROUP BY material_id, location_id;
