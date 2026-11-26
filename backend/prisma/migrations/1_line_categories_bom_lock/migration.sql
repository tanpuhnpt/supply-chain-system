-- Bỏ bảng danh mục: mỗi dòng PO tự giữ khóa và tên song ngữ của danh mục (danh mục thuộc BOM của từng PO).
-- Thêm liên kết dòng ↔ dấu trên BOM và trạng thái khóa BOM sau khi sinh dòng vật tư.

ALTER TABLE "po_lines"
    ADD COLUMN "category_key" TEXT,
    ADD COLUMN "category_names" JSONB,
    ADD COLUMN "bom_item_id" TEXT;

ALTER TABLE "bom_workspaces"
    ADD COLUMN "locked_at" TIMESTAMPTZ(6),
    ADD COLUMN "locked_by" BIGINT;

ALTER TABLE "bom_workspaces" ADD CONSTRAINT "bom_workspaces_locked_by_fkey"
    FOREIGN KEY ("locked_by") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Chuyển danh mục của các dòng đã có: số 1..10 → khóa c1..c10. Tên lấy trong BOM của chính PO đó
-- (nếu đủ cả hai tên), không thì lấy tên mặc định (khớp frontend/src/pages/bom/lib/config.ts).
WITH defaults("key", vi, zh) AS (
    VALUES
        ('c1', 'Sản phẩm', '产品'),
        ('c2', 'Khuôn', '模具'),
        ('c3', 'Phụ kiện trong nước', '本地配件'),
        ('c4', 'Phụ kiện nhập khẩu', '海外配件'),
        ('c5', 'Bao bì trong', '内包装'),
        ('c6', 'Bao bì ngoài', '外包装'),
        ('c7', 'Vận chuyển', '运输'),
        ('c8', 'Bản vẽ', '图纸'),
        ('c9', 'Bản in', '印刷品'),
        ('c10', 'Hướng dẫn công việc', '作业指导书')
),
source AS (
    SELECT l.id AS line_id, d."key", d.vi, d.zh, (
        SELECT cat -> 'names'
        FROM bom_workspaces w,
             jsonb_array_elements(
                 CASE WHEN jsonb_typeof(w.state -> 'cats') = 'array' THEN w.state -> 'cats' ELSE '[]'::jsonb END
             ) AS cat
        WHERE w.po_id = l.po_id AND cat ->> 'id' = d."key"
            AND btrim(COALESCE(cat -> 'names' ->> 'vi', '')) <> ''
            AND btrim(COALESCE(cat -> 'names' ->> 'zh', '')) <> ''
        LIMIT 1
    ) AS bom_names
    FROM po_lines l
    JOIN categories c ON c.id = l.category_id
    JOIN defaults d ON d."key" = 'c' || c.code
)
UPDATE po_lines l
SET category_key = s."key",
    category_names = COALESCE(s.bom_names, jsonb_build_object('vi', s.vi, 'zh', s.zh))
FROM source s
WHERE l.id = s.line_id;

ALTER TABLE "po_lines" DROP CONSTRAINT "po_lines_category_id_fkey";
ALTER TABLE "materials" DROP CONSTRAINT "materials_category_id_fkey";
ALTER TABLE "po_lines" DROP COLUMN "category_id";
ALTER TABLE "materials" DROP COLUMN "category_id";
DROP TABLE "categories";

-- Mỗi dấu chỉ sinh một dòng.
CREATE UNIQUE INDEX "po_lines_po_id_bom_item_id_key" ON "po_lines"("po_id", "bom_item_id");
