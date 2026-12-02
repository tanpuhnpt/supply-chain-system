/* Kiểu dữ liệu trả về từ API (xem backend/db/schema.sql và backend/src/routes). */

import type { LocalizedName } from './i18n';

export type Role = 'admin' | 'purchaser' | 'warehouse';

export interface User {
  id: number;
  full_name: string;
  username: string;
  role: Role;
  is_active: boolean;
  created_at?: string;
}

export type LineStatus = 'pending' | 'inquiry' | 'prototyping' | 'in_production' | 'half_delivery' | 'delivered';

export interface Assignee {
  id: number;
  full_name: string;
}

export interface Po {
  id: number;
  po_number: string;
  customer: string | null;
  note: string | null;
  status: 'open' | 'closed';
  /** Cảnh báo "sắp đến hạn" khi dòng còn không quá ngần này ngày tới ngày hoàn thành dự kiến. */
  due_warning_days: number;
  created_at: string;
  assignees: Assignee[];
}

/** Dòng trong danh sách PO (kèm số liệu tổng hợp). */
export interface PoRow extends Po {
  line_count: number;
  delivered_count: number;
  overdue_count: number;
  due_soon_count: number;
}

export interface PoSummary {
  line_count: number;
  delivered_count: number;
  overdue_count: number;
  total_amount: number;
  delivered_ratio: number;
  overdue_ratio: number;
  due_soon_count: number;
  due_warning_days: number;
  /** Giai đoạn làm mẫu đã qua ngày dự kiến kết thúc mà chưa xong (dòng đang làm mẫu). */
  stage_late_count: number;
  by_status: Record<string, number>;
}

export interface PoLine {
  id: number;
  po_id: number;
  line_no: number;
  line_code: string;
  material_id: number;
  material_code: string;
  material_name: string;
  material_spec: string | null;
  material_grade: string | null;
  unit: string | null;
  supplier_name: string | null;
  /** Danh mục của BOM thuộc PO: khóa không phụ thuộc ngôn ngữ và tên theo từng ngôn ngữ. */
  category_key: string | null;
  category_names: LocalizedName | null;
  /** Có giá trị nếu dòng sinh từ một dấu trên BOM. */
  bom_item_id: string | null;
  purchase_qty: number;
  contract_qty: number;
  received_qty: number;
  unit_price: number;
  /** Số theo hợp đồng × đơn giá. */
  total_amount: number;
  contract_date: string | null;
  lead_time_days: number | null;
  expected_date: string | null;
  status: LineStatus;
  is_key_focus: boolean;
  is_overdue: boolean;
  /** Chưa giao đủ và còn không quá `due_warning_days` ngày tới ngày hoàn thành dự kiến. */
  is_due_soon: boolean;
  contract_done: boolean;
  prepayment_done: boolean;
  final_payment_done: boolean;
  comment_count: number;
  /* Cột nhập tay của chế độ Bảng tính */
  drawing_no: string | null;
  qty_per_set: number | null;
  /** Chỉ nhận http:// hoặc https:// (backend kiểm tra). */
  price_compare_url: string | null;
  /** Ô tick tự do, bỏ tick được. */
  is_confirmed: boolean;
  note: string | null;
  code_change_log: string | null;
  /** Lúc dòng chuyển sang Đã giao đủ (null nếu chưa giao đủ). */
  actual_done_at: string | null;
  /** Tồn kho của vật tư ở mọi chỗ (không riêng dòng này). */
  stock_qty: number;
  stock_places: { location: string; position: string | null; qty: number }[];
}

export interface Comment {
  id: number;
  parent_id: number | null;
  body: string;
  created_at: string;
  user_id: number;
  full_name: string;
}
export interface CommentThread extends Comment {
  replies: Comment[];
}
/** Bình luận kèm dòng của nó (danh sách theo PO, dùng cho Gantt). */
export interface PoComment extends Comment {
  po_line_id: number;
}

export interface Notification {
  id: number;
  type: string;
  /** 'comments' | 'po_lines' | 'purchase_orders' | 'materials' */
  ref_entity: string | null;
  ref_id: number | null;
  po_id: number | null;
  line_id: number | null;
  /** Bình luận cần cuộn tới (thông báo cũ không có). */
  comment_id: number | null;
  material_code: string | null;
  /** false: người dùng không còn quyền mở nội dung này. */
  can_open: boolean;
  body: string;
  is_read: boolean;
  created_at: string;
}
export interface NotificationList {
  unread: number;
  has_more: boolean;
  items: Notification[];
}

export interface Material {
  id: number;
  code: string;
  name: string;
  spec: string | null;
  material: string | null;
  unit: string | null;
}
export interface Location {
  id: number;
  code: string;
  note: string | null;
}

export interface StockStats {
  material_count: number;
  low_count: number;
  moves_24h: number;
  top5: { code: string; name: string; used: number }[];
}

export interface Balance {
  material_id: number;
  material_code: string;
  material_name: string;
  /** null: vật tư có đặt ngưỡng nhưng chưa từng nhập kho. */
  location_id: number | null;
  location_code: string | null;
  /** Vị trí cụ thể (hàng, kệ…); null = chưa ghi. */
  position: string | null;
  unit: string | null;
  qty: number;
  total_qty: number;
  min_qty: number | null;
  is_low: boolean;
  is_empty: boolean;
}

/** Một vật tư mở ở trang Kho: tồn theo vị trí và ngưỡng cảnh báo. */
export interface MaterialDetail extends Material {
  /** Đã nhập kho theo dòng PO (mới kiểm kê được). */
  received: boolean;
  image_url: string | null;
  min_qty: number | null;
  total_qty: number;
  is_low: boolean;
  balances: { location_id: number; location_code: string; position: string | null; qty: number }[];
}

/** Dòng PO của một vật tư (chọn khi xuất kho). */
export interface MaterialLine {
  id: number;
  line_code: string;
  po_number: string;
}

export interface ReceivableLine {
  id: number;
  po_number: string;
  line_code: string;
  material_id: number;
  material_name: string;
  unit: string | null;
  contract_qty: number;
  received_qty: number;
}

export interface StockTransaction {
  /** Âm: lần kiểm kê đếm khớp, không có giao dịch trong sổ kho. */
  id: number;
  type: 'inbound' | 'outbound' | 'adjustment';
  /** Tồn trên hệ thống và số đếm của lần kiểm kê (chỉ dòng kiểm kê). */
  system_qty: number | null;
  counted_qty: number | null;
  created_at: string;
  material_code: string;
  material_name: string;
  image_url: string | null;
  location_code: string;
  position: string | null;
  qty_delta: number;
  line_code: string | null;
  user_name: string;
  note: string | null;
}

export type DocType = 'inbound' | 'outbound' | 'stocktake' | 'mixed';

export interface Doc {
  id: number;
  doc_no: string;
  doc_type: DocType;
  doc_date: string;
  partner_name: string | null;
  operator_name: string;
  line_count: number;
}

/** Giai đoạn của trạng thái Đang làm mẫu, theo thứ tự thực hiện (khớp STAGES ở backend/src/routes/pos.ts). */
export type StageKey = 'mold_shipping' | 'trial_planning' | 'trial_run' | 'insert_making' | 'production_check' | 'shipment';
/** Tiến độ một giai đoạn: kế hoạch và thực tế (ngày "YYYY-MM-DD"; null = chưa nhập; thực tế có bắt đầu mà chưa kết thúc = đang làm). */
export interface StageRow {
  stage: StageKey;
  planned_start: string | null;
  planned_end: string | null;
  actual_start: string | null;
  actual_end: string | null;
}
/** GET /pos/:id/timeline: chỉ các dòng đã có dữ liệu giai đoạn. */
export interface LineStages {
  po_line_id: number;
  stages: StageRow[];
}
