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
  '#65a30d',
];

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
  { id: 'c10', zh: '作业指导书', vi: 'Hướng dẫn công việc' },
];

export const DEFAULT_CELL = 100;
export const MIN_CELL = 10;
export const MAX_CELL = 5000;
export const MIN_ZOOM = 0.03;
export const MAX_ZOOM = 8;
export const DRAG_THRESHOLD = 4;
export const TOUCH_DRAG_THRESHOLD = 10; // ngón tay khi chạm thường xê dịch nhiều hơn chuột

export const MAP_MAX_SIZE = 2400; // kích thước tối đa (px) của ảnh chụp bản vẽ
