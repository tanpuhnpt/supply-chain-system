/* Lỗi hiển thị cho người dùng. Câu chữ do giao diện viết và dịch: máy chủ chỉ gửi mã (`code`) kèm tham số, câu `error`
   của máy chủ không bao giờ được hiện ra. Danh sách mã lấy kiểu từ backend/src/errors.ts (chỉ kiểu, không đưa mã backend
   vào gói): thiếu hoặc thừa mã so với máy chủ là lỗi kiểu khi biên dịch. */
import type { ErrorCode } from '../../backend/src/errors';
import { msg, txNow, type UiParams, type UiText } from './i18n/ui';

const API_ERRORS: Record<ErrorCode, UiText> = {
  // Chung
  invalid_input: msg('Dữ liệu nhập chưa đúng. Hãy kiểm tra lại.'),
  payload_too_large: msg('Dữ liệu gửi lên quá lớn.'),
  invalid_reference: msg('Dữ liệu liên quan không còn tồn tại hoặc đang được dùng. Hãy tải lại trang.'),
  rule_violation: msg('Thao tác này không được phép.'),
  server_error: msg('Máy chủ đang gặp lỗi. Vui lòng thử lại sau.'),
  not_found: msg('Không tìm thấy dữ liệu.'),
  forbidden: msg('Bạn không có quyền thực hiện thao tác này.'),
  nothing_to_update: msg('Chưa có thay đổi nào.'),
  duplicate_value: msg('Mã này đã tồn tại.'),
  // Đăng nhập và người dùng
  session_expired: msg('Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.'),
  account_unavailable: msg('Tài khoản không còn dùng được. Hãy liên hệ quản trị viên.'),
  login_failed: msg('Sai tài khoản hoặc mật khẩu.'),
  account_locked: msg('Tài khoản đã bị khóa. Hãy liên hệ quản trị viên.'),
  full_name_required: msg('Hãy nhập họ tên.'),
  username_short: msg('Tên đăng nhập cần ít nhất 3 ký tự.'),
  username_taken: msg('Tên đăng nhập đã có người dùng.'),
  password_short: msg('Mật khẩu cần ít nhất 6 ký tự.'),
  old_password_wrong: msg('Mật khẩu hiện tại không đúng.'),
  admin_not_grantable: msg('Không cấp được quyền quản trị viên.'),
  self_lockout: msg('Bạn không thể tự khóa hoặc hạ quyền chính mình.'),
  user_not_found: msg('Không tìm thấy người dùng.'),
  // PO và dòng vật tư
  po_not_found: msg('Không tìm thấy PO, hoặc bạn không được phân công PO này.'),
  po_number_required: msg('Hãy nhập số PO.'),
  po_number_taken: msg('Số PO này đã tồn tại.'),
  assignee_invalid: msg('Chỉ giao được cho người mua hàng đang hoạt động.'),
  warning_days_integer: msg('Ngưỡng cảnh báo phải là số ngày nguyên.'),
  warning_days_negative: msg('Ngưỡng cảnh báo không được âm.'),
  warning_days_max: msg('Ngưỡng cảnh báo tối đa 365 ngày.'),
  line_not_found: msg('Không tìm thấy dòng PO.'),
  material_name_required: msg('Tên vật tư không được để trống.'),
  link_invalid: msg('Link phải bắt đầu bằng http:// hoặc https://.'),
  line_status_locked: msg('Dòng đã có hàng nhận nên trạng thái do hệ thống tự đặt.'),
  material_not_from_bom: msg('Chỉ sửa được thông tin vật tư của dòng sinh từ BOM.'),
  nothing_to_save: msg('Chưa có thay đổi nào để lưu.'),
  line_duplicated: msg('Mỗi dòng chỉ được gửi một lần.'),
  line_not_in_po: msg('Có dòng không còn thuộc PO này. Hãy tải lại trang.'),
  stage_range_invalid: msg('Ngày bắt đầu phải trước hoặc cùng ngày kết thúc.'),
  stage_duplicated: msg('Mỗi giai đoạn chỉ được nhập một lần.'),
  line_not_prototyping: msg('Chỉ nhập được tiến độ cho dòng đang ở trạng thái Đang làm mẫu.'),
  comment_empty: msg('Hãy nhập nội dung bình luận.'),
  comment_too_long: msg('Bình luận dài tối đa 5000 ký tự.'),
  comment_parent_invalid: msg('Bình luận bạn trả lời không còn ở dòng này. Hãy mở lại khung bình luận.'),
  // BOM
  bom_closed: msg('PO đã đóng nên không sửa được BOM.'),
  bom_generate_failed: msg('Chưa cập nhật được dòng vật tư.'),
  bom_code_taken: msg('Mã dòng hoặc mã vật tư đã tồn tại. Hãy thử lại.'),
  image_missing: msg('Chưa nhận được ảnh. Hãy chọn lại ảnh.'),
  image_type: msg('Chỉ nhận ảnh PNG, JPEG, GIF, WebP hoặc BMP.'),
  image_not_found: msg('Không tìm thấy ảnh.'),
  // Kho
  material_not_found: msg('Không tìm thấy vật tư.'),
  material_code_not_found: msg('Không tìm thấy vật tư có mã "{code}".'),
  material_code_required: msg('Hãy nhập mã vật tư.'),
  material_missing: msg('Vật tư này không còn tồn tại.'),
  location_invalid: msg('Vị trí kho không tồn tại hoặc đã bị vô hiệu hóa.'),
  position_required: msg('Hãy nhập vị trí cụ thể.'),
  qty_positive: msg('Số lượng phải lớn hơn 0.'),
  line_delivered: msg('Dòng này đã nhận đủ hàng.'),
  line_material_mismatch: msg('Dòng PO đã chọn không thuộc vật tư đang xuất.'),
  stock_short: msg('Không đủ tồn ở vị trí đã chọn: còn {have}, yêu cầu xuất {qty}.'),
  // Chứng từ
  image_not_jpeg: msg('Ảnh không đúng định dạng. Hãy chọn lại ảnh.'),
  image_not_uploaded: msg('Ảnh chưa được tải lên. Hãy chọn lại ảnh.'),
  box_count_invalid: msg('Số thùng phải là số nguyên lớn hơn 0.'),
  doc_name_required: msg('Hãy nhập tên cho mọi dòng của phiếu.'),
  doc_code_required: msg('Hãy nhập mã cho mọi dòng của phiếu.'),
  qty_per_box_integer: msg('Số lượng mỗi thùng phải là số nguyên.'),
  qty_per_box_positive: msg('Số lượng mỗi thùng phải lớn hơn 0.'),
  date_invalid: msg('Ngày không hợp lệ.'),
  stocktake_not_received: msg('Chỉ kiểm kê được vật tư đã nhập kho theo PO.'),
  doc_no_lines: msg('Phiếu cần ít nhất một dòng.'),
  doc_summary_manual: msg('Phiếu kiểm kê và phiếu tổng hợp chỉ lấy dòng từ giao dịch kho.'),
  doc_txn_duplicated: msg('Một giao dịch chỉ được đưa vào phiếu một lần.'),
  doc_txn_missing: msg('Giao dịch {id} không còn tồn tại.'),
  doc_txn_type_mismatch: msg('Giao dịch {id} không cùng loại với phiếu.'),
  doc_boxes_uneven: msg('Giao dịch {id}: tổng {total} chia {boxes} thùng không ra số nguyên mỗi thùng.'),
  doc_supplier_required: msg('Hãy nhập nhà cung cấp.'),
  doc_customer_required: msg('Hãy nhập khách hàng.'),
  doc_not_found: msg('Không tìm thấy phiếu.'),
};

/** Lỗi đã có câu viết sẵn cho người dùng; lỗi loại khác chỉ hiện câu chung. */
export class UiError extends Error {}

/** Phản hồi không kèm mã quen biết (proxy, máy chủ đang khởi động lại, mã mới chưa khai báo): nói theo mã HTTP. */
function byStatus(status: number): UiText {
  if (status === 401) return API_ERRORS.session_expired;
  if (status === 403) return API_ERRORS.forbidden;
  if (status === 404) return API_ERRORS.not_found;
  if (status === 413) return API_ERRORS.payload_too_large;
  if (status >= 500) return API_ERRORS.server_error;
  return msg('Không thực hiện được yêu cầu (lỗi {status}).');
}

/** Lỗi từ một phản hồi API: `body` là `{ code, params }`. `params.line`: lỗi thuộc một dòng khi lưu nhiều dòng. */
export function apiError(status: number, body: unknown): UiError {
  const { code, params } = (body ?? {}) as { code?: string; params?: UiParams };
  const known = code && Object.hasOwn(API_ERRORS, code) ? API_ERRORS[code as ErrorCode] : undefined;
  const text = txNow(known ?? byStatus(status), { status, ...params });
  return new UiError(params?.line === undefined ? text : txNow('Dòng {line}: {message}', { line: params.line, message: text }));
}

export const responseError = async (res: Response) => apiError(res.status, await res.json().catch(() => ({})));

/** `fetch` báo lỗi mạng bằng câu của trình duyệt (tiếng Anh): đổi thành câu cho người dùng. */
export async function send(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch {
    throw new UiError(txNow('Không kết nối được máy chủ. Hãy kiểm tra mạng rồi thử lại.'));
  }
}

/** Câu hiển thị cho một lỗi bất kỳ. Lỗi ngoài dự kiến chỉ ghi ra console. */
export function errorText(e: unknown): string {
  if (e instanceof UiError) return e.message;
  console.error(e);
  return txNow('Đã có lỗi xảy ra. Vui lòng thử lại.');
}
