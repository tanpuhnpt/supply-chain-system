-- Bỏ bảng bom_markers: không chức năng nào dùng. Dấu trên bản vẽ nằm trong bom_workspaces.state.items,
-- dòng PO nhớ dấu đã sinh ra nó qua po_lines.bom_item_id.
-- Chỉ mục, khóa ngoại và bộ đếm id của bảng được xóa theo.
DROP TABLE "bom_markers";
