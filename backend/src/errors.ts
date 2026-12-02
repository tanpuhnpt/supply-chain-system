// Mọi lỗi trả cho trình duyệt: `{ error, code, params? }`. Giao diện tự viết câu hiển thị theo `code` (frontend/src/errors.ts,
// thêm mã ở đây thì thêm ở đó); `error` là câu tiếng Việt cho log, test và nơi gọi API khác.
// Lỗi dữ liệu nhập: đặt mã làm thông điệp của zod (ví dụ `.min(6, 'password_short')`), `parse` sẽ đổi thành lỗi đó.

export const ERRORS = {
  // Chung
  invalid_input: 'Dữ liệu không hợp lệ',
  payload_too_large: 'Dữ liệu gửi lên quá lớn',
  invalid_reference: 'Tham chiếu không hợp lệ',
  rule_violation: 'Thao tác không hợp lệ',
  server_error: 'Lỗi máy chủ',
  not_found: 'Không tìm thấy',
  forbidden: 'Không đủ quyền',
  nothing_to_update: 'Không có gì để sửa',
  duplicate_value: 'Giá trị trùng (mã đã tồn tại)',
  // Đăng nhập và người dùng
  session_expired: 'Chưa đăng nhập hoặc phiên đã hết hạn',
  account_unavailable: 'Tài khoản không tồn tại hoặc đã bị khóa',
  login_failed: 'Sai tài khoản hoặc mật khẩu',
  account_locked: 'Tài khoản đã bị khóa',
  full_name_required: 'Thiếu họ tên',
  username_short: 'Tên đăng nhập tối thiểu 3 ký tự',
  username_taken: 'Tên đăng nhập đã tồn tại',
  password_short: 'Mật khẩu tối thiểu 6 ký tự',
  old_password_wrong: 'Mật khẩu cũ không đúng',
  admin_not_grantable: 'Không cấp được quyền quản trị viên',
  self_lockout: 'Không thể tự khóa hoặc hạ quyền chính mình',
  user_not_found: 'Không tìm thấy người dùng',
  // PO và dòng vật tư
  po_not_found: 'Không tìm thấy PO',
  po_number_required: 'Thiếu số PO',
  po_number_taken: 'Số PO đã tồn tại',
  assignee_invalid: 'Chỉ giao được cho người mua hàng đang hoạt động',
  warning_days_integer: 'Ngưỡng cảnh báo phải là số ngày nguyên',
  warning_days_negative: 'Ngưỡng cảnh báo phải >= 0',
  warning_days_max: 'Ngưỡng cảnh báo tối đa 365 ngày',
  line_not_found: 'Không tìm thấy dòng PO',
  material_name_required: 'Tên không được trống',
  link_invalid: 'Link phải bắt đầu bằng http:// hoặc https://',
  line_status_locked: 'Dòng đã có hàng nhận, trạng thái do hệ thống quản lý',
  material_not_from_bom: 'Chỉ sửa được thông tin vật tư của dòng sinh từ BOM',
  nothing_to_save: 'Không có gì để lưu',
  line_duplicated: 'Mỗi dòng chỉ được gửi một lần',
  line_not_in_po: 'Có dòng không thuộc PO này',
  stage_range_invalid: 'Ngày bắt đầu phải trước hoặc cùng ngày kết thúc',
  stage_duplicated: 'Mỗi giai đoạn chỉ được nhập một lần',
  line_not_prototyping: 'Chỉ nhập tiến độ cho dòng đang ở trạng thái Đang làm mẫu',
  comment_empty: 'Nội dung trống',
  comment_too_long: 'Bình luận tối đa 5000 ký tự',
  comment_parent_invalid: 'Bình luận được trả lời không thuộc dòng này',
  // BOM
  bom_closed: 'PO đã đóng, không sửa được BOM',
  bom_generate_failed: 'Chưa cập nhật được dòng vật tư',
  bom_code_taken: 'Mã dòng hoặc mã vật tư đã tồn tại, hãy thử lại',
  image_missing: 'Thiếu dữ liệu ảnh (gửi nội dung ảnh với Content-Type image/*)',
  image_type: 'Chỉ nhận ảnh PNG, JPEG, GIF, WebP hoặc BMP',
  image_not_found: 'Không tìm thấy ảnh',
  // Kho
  material_not_found: 'Không tìm thấy vật tư',
  material_code_not_found: 'Không tìm thấy vật tư có mã "{code}"',
  material_code_required: 'Thiếu mã vật tư',
  material_missing: 'Vật tư không tồn tại',
  location_invalid: 'Vị trí kho không tồn tại hoặc đã vô hiệu hóa',
  position_required: 'Thiếu vị trí cụ thể',
  qty_positive: 'Số lượng phải > 0',
  line_delivered: 'Dòng đã nhận đủ hàng',
  line_material_mismatch: 'Dòng PO không thuộc vật tư đang xuất',
  stock_short: 'Không đủ tồn ở vị trí đã chọn: còn {have}, yêu cầu xuất {qty}',
  // Chứng từ
  image_not_jpeg: 'Chỉ nhận ảnh JPEG',
  image_not_uploaded: 'Ảnh phải được tải lên trước',
  box_count_invalid: 'Số thùng phải là số nguyên > 0',
  doc_name_required: 'Thiếu tên',
  doc_code_required: 'Thiếu mã',
  qty_per_box_integer: 'Số lượng mỗi thùng phải là số nguyên',
  qty_per_box_positive: 'Số lượng mỗi thùng phải > 0',
  date_invalid: 'Ngày không hợp lệ',
  stocktake_not_received: 'Chỉ kiểm kê được vật tư đã nhập kho theo PO',
  doc_no_lines: 'Phiếu cần ít nhất một dòng',
  doc_summary_manual: 'Phiếu kiểm kê và phiếu tổng hợp chỉ lấy dòng từ giao dịch kho',
  doc_txn_duplicated: 'Một giao dịch chỉ được đưa vào phiếu một lần',
  doc_txn_missing: 'Giao dịch {id} không tồn tại',
  doc_txn_type_mismatch: 'Giao dịch {id} là {type}, không khớp phiếu {doc_type}',
  doc_boxes_uneven: 'Giao dịch {id}: tổng {total} chia {boxes} thùng không ra số nguyên mỗi thùng',
  doc_supplier_required: 'Thiếu nhà cung cấp',
  doc_customer_required: 'Thiếu khách hàng',
  doc_not_found: 'Không tìm thấy phiếu',
} as const;

export type ErrorCode = keyof typeof ERRORS;
export type ErrorParams = Record<string, string | number>;

export const isErrorCode = (v: string): v is ErrorCode => Object.hasOwn(ERRORS, v);

const fill = (text: string, params?: ErrorParams) =>
  text.replace(/\{(\w+)\}/g, (m, k: string) => (params?.[k] !== undefined ? String(params[k]) : m));

export class HttpError extends Error {
  status: number;
  code: ErrorCode;
  params?: ErrorParams;
  constructor(status: number, code: ErrorCode, params?: ErrorParams, message = fill(ERRORS[code], params)) {
    super(message);
    this.status = status;
    this.code = code;
    this.params = params;
  }
  /** Nội dung phản hồi lỗi. */
  body() {
    return { error: this.message, code: this.code, params: this.params };
  }
}

export const bad = (code: ErrorCode, params?: ErrorParams) => new HttpError(400, code, params);
export const forbidden = () => new HttpError(403, 'forbidden');
export const notFound = (code: ErrorCode = 'not_found', params?: ErrorParams) => new HttpError(404, code, params);
