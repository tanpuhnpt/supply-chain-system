/* Hằng số và dữ liệu mặc định của BOM Coordinator. */

export const PALETTE = [
  '#2563eb',
  '#7c3aed',
  '#16a34a',
  '#ea580c',
  '#0891b2',
  '#db2777',
  '#ca8a04',
  '#475569',
  '#dc2626',
  '#0d9488',
  '#4f46e5',
  '#65a30d'
]

/* 30 cột thông tin vật tư mặc định. `id` cố định để dữ liệu không mất khi đổi tên cột.
   Ba cột đầu là dữ liệu hệ thống (PO, phân loại, mã vật tư tự sinh). */
export const COLUMNS = [
  { id: 'po', zh: 'PO', vi: 'PO' },
  { id: 'cat', zh: '类别', vi: 'Phân loại' },
  { id: 'code', zh: '物料代码', vi: 'Mã vật tư' },
  { id: 'contractQty', zh: '合同数量', vi: 'Số lượng theo hợp đồng' },
  { id: 'name', zh: '名称', vi: 'Tên' },
  { id: 'mat', zh: '材质', vi: 'Chất liệu' },
  { id: 'spec', zh: '规格', vi: 'Quy cách' },
  { id: 'dwg', zh: '图号', vi: 'Số bản vẽ' },
  { id: 'qty', zh: '数量/套', vi: 'Số lượng/bộ' },
  { id: 'link', zh: '比价链接', vi: 'Link so sánh giá' },
  { id: 'price', zh: '批准单价', vi: 'Đơn giá duyệt' },
  { id: 'purchaseRelease', zh: '采购放量', vi: 'Số lượng mua dư' },
  { id: 'purchaseQty', zh: '采购数量', vi: 'Số lượng mua' },
  { id: 'amount', zh: '采购金额', vi: 'Thành tiền mua' },
  { id: 'sup', zh: '批准供应商/执行', vi: 'NCC duyệt/Thực hiện' },
  { id: 'confirm', zh: '确认', vi: 'Xác nhận' },
  { id: 'contractIssued', zh: '合同下发/已开始生产', vi: 'Đã gửi HĐ/Đã bắt đầu SX' },
  { id: 'prepay', zh: '预付款', vi: 'Tạm ứng' },
  { id: 'cycle', zh: '生成周期(天)', vi: 'Chu kỳ sản xuất (ngày)' },
  { id: 'contractDate', zh: '下发合同时间', vi: 'Ngày gửi hợp đồng' },
  { id: 'etaDate', zh: '预计完成时间', vi: 'Ngày dự kiến hoàn thành' },
  { id: 'status', zh: '当前状态', vi: 'Trạng thái hiện tại' },
  { id: 'actualDate', zh: '实际完成时间', vi: 'Ngày hoàn thành thực tế' },
  { id: 'balance', zh: '订单尾款', vi: 'Thanh toán còn lại' },
  { id: 'note', zh: '备注', vi: 'Ghi chú' },
  { id: 'stockLoc', zh: '库存位置', vi: 'Vị trí tồn kho' },
  { id: 'stockDetail', zh: '库存详情', vi: 'Chi tiết tồn kho' },
  { id: 'stockQty', zh: '库存数量', vi: 'Số lượng tồn kho' },
  { id: 'focus', zh: '重点关注', vi: 'Chú ý đặc biệt' },
  { id: 'codeLog', zh: '代码更换记录', vi: 'Lịch sử đổi mã' }
]

export const CATEGORIES = [
  { id: 'c1', zh: '产品', vi: 'Sản phẩm' },
  { id: 'c2', zh: '模具', vi: 'Khuôn' },
  { id: 'c3', zh: '本地配件', vi: 'Phụ kiện trong nước' },
  { id: 'c4', zh: '海外配件', vi: 'Phụ kiện nhập khẩu' },
  { id: 'c5', zh: '内包装', vi: 'Bao bì trong' },
  { id: 'c6', zh: '外包装', vi: 'Bao bì ngoài' },
  { id: 'c7', zh: '运输', vi: 'Vận chuyển' },
  { id: 'c8', zh: '图纸', vi: 'Bản vẽ' },
  { id: 'c9', zh: '印刷品', vi: 'Bản in' },
  { id: 'c10', zh: '作业指导书', vi: 'Hướng dẫn công việc' }
]

export const FIXED_COLS = 3; // ba cột đầu là dữ liệu hệ thống (PO, phân loại, mã vật tư)
export const DEFAULT_CELL = 100;
export const MIN_CELL = 10;
export const MAX_CELL = 5000;
export const MIN_ZOOM = 0.03;
export const MAX_ZOOM = 8;
export const DRAG_THRESHOLD = 4;
export const TOUCH_DRAG_THRESHOLD = 10; // ngón tay khi chạm thường xê dịch nhiều hơn chuột

export const MAP_MAX_SIZE = 2400; // kích thước tối đa (px) của ảnh chụp bản vẽ
