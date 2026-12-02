import { describe, expect, it } from 'vitest';
import { compactNumbers, itemCode } from './model';
import type { BomState } from './types';

/* Cùng dữ liệu với test "sinh dòng vật tư" ở backend (test/suites/6-bom.ts), nơi máy chủ sinh mã PO-GEN-1-01-A01 và
   PO-GEN-2-02-D03: mã hiển thị trên bàn làm việc phải khớp mã dòng do máy chủ sinh (bomLines.ts). */
const state = (): BomState =>
  ({
    po: 'PO-GEN',
    zoom: 1,
    pan: { x: 0, y: 0 },
    grid: true,
    cell: 100,
    current: 0,
    seq: 2,
    cats: [
      { id: 'c1', names: { vi: 'Sản phẩm', zh: '产品' }, color: '#000', open: true },
      { id: 'cx', names: { vi: 'Danh mục riêng', zh: '自定义' }, color: '#000', open: true },
    ],
    images: [{ id: 'im1', src: 'x', ox: 0, oy: 0, w: 1000, h: 1000 }],
    items: [
      { id: 'a', no: 1, catId: 'c1', imgId: 'im1', x: 0.05, y: 0.05, data: {} },
      { id: 'b', no: 2, catId: 'cx', imgId: 'im1', x: 0.35, y: 0.25, data: {} },
    ],
  }) as BomState;

describe('mã dòng trên BOM', () => {
  it('khớp mã máy chủ sinh', () => {
    const s = state();
    expect(s.items.map((it) => itemCode(s, it))).toEqual(['PO-GEN-1-01-A01', 'PO-GEN-2-02-D03']);
  });

  it('marker không có ảnh thì tọa độ là —', () => {
    const s = state();
    s.items[0].imgId = 'missing';
    expect(itemCode(s, s.items[0])).toBe('PO-GEN-1-01-—');
  });

  it('đánh số liên tục theo thứ tự nhóm; nhóm đã xóa thì về nhóm đầu', () => {
    const s = state();
    s.items.unshift({ id: 'z', no: 9, catId: 'gone', imgId: 'im1', x: 0.5, y: 0.5, data: {} });
    compactNumbers(s);
    expect(s.items.map((it) => [it.id, it.catId, it.no])).toEqual([
      ['z', 'c1', 1],
      ['a', 'c1', 2],
      ['b', 'cx', 3],
    ]);
  });
});
