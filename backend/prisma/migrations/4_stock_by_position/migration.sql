-- Đếm tồn riêng theo từng vị trí cụ thể: xuất kho và kiểm kê cũng ghi vị trí cụ thể.
-- Giao dịch cũ không ghi vị trí được tính chung vào chỗ "chưa ghi" (NULL).

ALTER TABLE "stocktakes" ADD COLUMN "position" TEXT;

DROP VIEW inventory_positions;
DROP VIEW inventory_balances;

-- Mỗi dòng: một chỗ đang còn hàng. Vị trí kho đã xuất hết còn đúng một dòng 0 để vẫn thấy trong bảng tồn.
CREATE VIEW inventory_balances AS
  WITH by_position AS (
    SELECT material_id, location_id, position, SUM(qty_delta) AS qty
    FROM stock_transactions
    GROUP BY material_id, location_id, position
  )
  SELECT material_id, location_id, position, qty FROM by_position WHERE qty <> 0
  UNION ALL
  SELECT material_id, location_id, NULL, 0 FROM by_position
  GROUP BY material_id, location_id
  HAVING bool_and(qty = 0);
