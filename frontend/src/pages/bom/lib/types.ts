/* Kiểu dữ liệu của bàn làm việc BOM (cũng là cấu trúc JSON lưu ở máy chủ theo từng PO). */
import type { LocalizedName } from '../../../i18n';

export interface Category {
  id: string;
  names: LocalizedName;
  color: string;
  open: boolean;
}

/** Cột thông tin vật tư. `id` cố định để dữ liệu không mất khi đổi tên cột. */
export interface Column {
  id: string;
  names: LocalizedName;
}

/** Bản vẽ đặt trên lưới. ox/oy: vị trí (px của lưới); w/h: kích thước hiện tại; nw/nh: kích thước gốc. */
export interface BomImage {
  id: string;
  /** Địa chỉ ảnh trên máy chủ (hoặc data URL trong lúc chờ tải lên). */
  src: string;
  w: number;
  h: number;
  nw: number;
  nh: number;
  ox: number;
  oy: number;
}

/** Marker. x, y: tỉ lệ 0..1 trên bản vẽ `imgId`; data: giá trị theo id cột. */
export interface BomItem {
  id: string;
  no: number;
  catId: string;
  imgId: string | null;
  x: number;
  y: number;
  data: Record<string, string>;
}

export interface BomState {
  /** Số PO — lấy từ máy chủ, không sửa được. */
  po: string;
  zoom: number;
  pan: { x: number; y: number };
  grid: boolean;
  /** Kích thước một ô lưới (px của bản vẽ). */
  cell: number;
  images: BomImage[];
  /** Chỉ số nhóm đang chọn. */
  current: number;
  /** Bộ đếm tạo id marker. */
  seq: number;
  cats: Category[];
  columns: Column[];
  items: BomItem[];
}

/** Trạng thái tạm (không lưu). */
export interface BomUi {
  imageSelected: string | null;
  selected: string | null;
  dragging: string | null;
}

export type LayerMove = 'top' | 'up' | 'down' | 'bottom';
export interface Size { w: number; h: number }
