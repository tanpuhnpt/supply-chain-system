// Chuyển bàn làm việc BOM (JSON đã lưu) thành danh sách dòng vật tư sẽ sinh ra.
// Cách đánh mã phải khớp giao diện: itemCode trong frontend/src/pages/bom/lib/model.ts.
import { z } from './core.js';

const names = z.object({ vi: z.string().catch(''), zh: z.string().catch('') }).catch({ vi: '', zh: '' });

const stateShape = z.object({
  cell: z.number().positive().catch(100),
  cats: z.array(z.object({ id: z.string().min(1), names })),
  images: z.array(z.object({ id: z.string(), ox: z.number().catch(0), oy: z.number().catch(0), w: z.number(), h: z.number() })),
  items: z.array(
    z.object({
      id: z.string().min(1),
      no: z.number().int().positive(),
      catId: z.string(),
      imgId: z.string().nullish(),
      x: z.number(),
      y: z.number(),
      data: z.record(z.string(), z.unknown()).catch({}),
    }),
  ),
});

/** Lý do chưa sinh được dòng; giao diện tự dịch theo `code`. */
export type Issue =
  | { code: 'no_markers' }
  | { code: 'invalid_state' }
  | { code: 'category_names'; category: number; names: { vi: string; zh: string } }
  | { code: 'marker_off_drawing'; marker: number }
  | { code: 'code_taken'; value: string }
  /** Marker đã xóa nhưng dòng của nó đã có giao dịch kho hoặc kiểm kê nên không xóa dòng được. */
  | { code: 'line_in_use'; value: string };

export interface PlannedLine {
  itemId: string;
  code: string;
  categoryKey: string;
  categoryNames: { vi: string; zh: string };
  name: string;
  spec: string | null;
  material: string | null;
}

/** Tên cột kiểu Excel: 0 → A, 25 → Z, 26 → AA … */
function colName(index: number): string {
  let s = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
const pad2 = (n: number) => String(n).padStart(2, '0');
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** Mỗi dấu thành một dòng. Có bất kỳ lỗi nào thì nơi gọi không được tạo gì cả. */
export function planLines(rawState: unknown, poNumber: string): { lines: PlannedLine[]; issues: Issue[] } {
  const parsed = stateShape.safeParse(rawState);
  if (!parsed.success) {
    const items = (rawState as { items?: unknown } | null)?.items;
    const empty = !Array.isArray(items) || !items.length;
    return { lines: [], issues: [{ code: empty ? 'no_markers' : 'invalid_state' }] };
  }
  const { cell, cats, images, items } = parsed.data;
  if (!items.length) return { lines: [], issues: [{ code: 'no_markers' }] };

  const issues: Issue[] = [];
  const lines: PlannedLine[] = [];
  const badCats = new Set<number>();

  for (const item of [...items].sort((a, b) => a.no - b.no)) {
    const catIndex = cats.findIndex((c) => c.id === item.catId);
    const image = images.find((im) => im.id === item.imgId);
    if (catIndex < 0) return { lines: [], issues: [{ code: 'invalid_state' }] };
    if (!image) {
      issues.push({ code: 'marker_off_drawing', marker: item.no });
      continue;
    }

    const cat = cats[catIndex];
    const categoryNames = { vi: cat.names.vi.trim(), zh: cat.names.zh.trim() };
    if (!categoryNames.vi || !categoryNames.zh) badCats.add(catIndex);

    const col = Math.max(0, Math.floor((image.ox + item.x * image.w) / cell));
    const row = Math.max(0, Math.floor((image.oy + item.y * image.h) / cell));
    lines.push({
      itemId: item.id,
      code: `${poNumber}-${catIndex + 1}-${pad2(item.no)}-${colName(col)}${pad2(row + 1)}`,
      categoryKey: cat.id,
      categoryNames,
      // Tên mặc định ghi cả hai thứ tiếng vì cột tên vật tư chỉ có một giá trị cho mọi ngôn ngữ.
      name: text(item.data.name) || `Vật tư ${item.no} / 物料 ${item.no}`,
      spec: text(item.data.spec) || null,
      material: text(item.data.mat) || null,
    });
  }

  for (const i of [...badCats].sort((a, b) => a - b)) {
    issues.push({ code: 'category_names', category: i + 1, names: cats[i].names });
  }
  return { lines, issues };
}
