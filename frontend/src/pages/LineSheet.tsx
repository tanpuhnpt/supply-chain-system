/* Chế độ "Bảng tính" ở trang theo dõi đơn hàng: mọi dòng vật tư thành một lưới ô như Excel, sửa ngay tại ô.
   Thứ tự cột theo bảng theo dõi người dùng đưa (tên gốc tiếng Trung ghi cạnh từng cột bên dưới); cột Danh mục đứng đầu,
   các dòng cùng danh mục được xếp liền nhau và gộp chung một ô Danh mục.
   Sửa ô chỉ đổi trên màn hình (ô nền vàng = chưa lưu); bấm "Lưu" thì mọi thay đổi gửi một lượt (PATCH /pos/:id/lines,
   một transaction: lỗi một dòng thì không dòng nào được ghi). Cùng quy tắc với modal "Sửa dòng":
   tên, quy cách, chất liệu chỉ sửa được ở dòng sinh từ BOM; Giao một phần và Đã giao đủ do hệ thống đặt;
   bước thanh toán tick hoặc bỏ tick tự do và ghi ngay, không chờ nút Lưu (do trang gọi `onTogglePayment`).
   Bàn phím: Enter / Shift+Enter lưu rồi xuống / lên một hàng, ↑ ↓ cũng chuyển hàng, Esc bỏ thay đổi, Tab sang ô bên cạnh.
   Kéo để sao chép (như Excel): ô đang chọn có tay nắm vuông ở góc dưới phải; kéo lên/xuống trong cùng cột rồi thả thì giá trị
   của ô đó được chép vào các ô trong vùng (bỏ qua ô bị khóa ở dòng đó), cũng chờ nút Lưu. Không áp dụng cho bước thanh toán. */
import { useRef, useState, type CSSProperties, type FocusEvent, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { errorText, fmtDate, fmtDay, fmtMoney, fmtPrice, MANUAL_STATUSES, STATUS_LABEL } from '../api';
import { Icon } from '../icons';
import { msg, pickName, useI18n, type UiText } from '../i18n';
import type { LineStatus, PoLine } from '../types';
import { linkButtonClass, panelClass } from '../ui';

const STATUSES = Object.keys(STATUS_LABEL) as LineStatus[];

/** Trường sửa được trong bảng; khớp các trường `PATCH /lines/:id` nhận. */
export type SheetField =
  | 'material_name'
  | 'material_spec'
  | 'material_grade'
  | 'supplier_name'
  | 'drawing_no'
  | 'price_compare_url'
  | 'note'
  | 'code_change_log'
  | 'purchase_qty'
  | 'contract_qty'
  | 'qty_per_set'
  | 'unit_price'
  | 'contract_date'
  | 'lead_time_days'
  | 'status'
  | 'is_confirmed'
  | 'is_key_focus';
export type PaymentStep = 'contract_done' | 'prepayment_done' | 'final_payment_done';
export type SheetValue = string | number | boolean | null;
/** Thay đổi chưa lưu: id dòng → các trường đã sửa. */
export type SheetChanges = Record<number, Partial<Record<SheetField, SheetValue>>>;

/** Kiểu ô sửa được. `check`: ô tick lưu ngay; `step`: bước thanh toán. */
type Kind = 'text' | 'required' | 'url' | 'num' | 'numNull' | 'int' | 'date' | 'status' | 'check' | 'step';
type Parsed = { value: SheetValue } | { error: UiText };

interface Col {
  label: UiText;
  width: number; // px
  right?: boolean;
  /** Ô sửa được: trường và kiểu; không có thì là ô chỉ xem. */
  field?: SheetField | PaymentStep;
  kind?: Kind;
  /** Ô sửa được ở dòng này không (mặc định có). */
  editable?: (l: PoLine) => boolean;
  /** Lý do khóa, hiện khi rê chuột vào ô bị khóa. */
  lockedWhy?: UiText;
  /** Nội dung ô chỉ xem (hoặc ô sửa được nhưng bị khóa ở dòng này). */
  view: (l: PoLine) => ReactNode;
}

const fromBom = (l: PoLine) => !!l.bom_item_id;
const URL_RE = /^https?:\/\/\S+$/i;
const place = (p: PoLine['stock_places'][number]) => (p.position ? `${p.location} · ${p.position}` : p.location);

const COLS: Col[] = [
  // 物料代码 là cột đầu, đứng yên khi cuộn ngang (vẽ riêng ở dưới)
  { label: msg('Số theo hợp đồng'), width: 110, right: true, field: 'contract_qty', kind: 'num', view: (l) => l.contract_qty }, // 合同数量
  {
    label: msg('Tên'),
    width: 200,
    field: 'material_name',
    kind: 'required',
    editable: fromBom,
    lockedWhy: msg('Chỉ dòng sinh từ BOM mới sửa được thông tin vật tư'),
    view: (l) => l.material_name,
  }, // 名称
  {
    label: msg('Chất liệu'),
    width: 120,
    field: 'material_grade',
    kind: 'text',
    editable: fromBom,
    lockedWhy: msg('Chỉ dòng sinh từ BOM mới sửa được thông tin vật tư'),
    view: (l) => l.material_grade,
  }, // 材质
  {
    label: msg('Quy cách'),
    width: 150,
    field: 'material_spec',
    kind: 'text',
    editable: fromBom,
    lockedWhy: msg('Chỉ dòng sinh từ BOM mới sửa được thông tin vật tư'),
    view: (l) => l.material_spec,
  }, // 规格
  { label: msg('Số bản vẽ'), width: 120, field: 'drawing_no', kind: 'text', view: (l) => l.drawing_no }, // 图号
  { label: msg('Số lượng/bộ'), width: 100, right: true, field: 'qty_per_set', kind: 'numNull', view: (l) => l.qty_per_set }, // 数量/套
  { label: msg('Link so sánh giá'), width: 200, field: 'price_compare_url', kind: 'url', view: (l) => l.price_compare_url }, // 比价链接
  { label: msg('Đơn giá'), width: 110, right: true, field: 'unit_price', kind: 'num', view: (l) => fmtPrice(l.unit_price) }, // 批准单价
  { label: msg('Số mua dư'), width: 90, right: true, view: (l) => Math.round((l.purchase_qty - l.contract_qty) * 1e4) / 1e4 }, // 采购放量 = Số mua − Số theo hợp đồng
  { label: msg('Số mua'), width: 90, right: true, field: 'purchase_qty', kind: 'num', view: (l) => l.purchase_qty }, // 采购数量
  { label: msg('Thành tiền'), width: 120, right: true, view: (l) => fmtMoney(l.contract_qty * l.unit_price) }, // 采购金额 = Số theo hợp đồng × Đơn giá, tính lại ngay khi sửa
  { label: msg('Nhà cung cấp'), width: 170, field: 'supplier_name', kind: 'text', view: (l) => l.supplier_name }, // 批准供应商/执行
  { label: msg('Xác nhận'), width: 80, field: 'is_confirmed', kind: 'check', view: (l) => l.is_confirmed }, // 确认
  { label: msg('Hợp đồng'), width: 90, field: 'contract_done', kind: 'step', view: (l) => l.contract_done }, // 合同下发/已开始生产
  { label: msg('Trả trước'), width: 90, field: 'prepayment_done', kind: 'step', view: (l) => l.prepayment_done }, // 预付款
  { label: msg('Chu kỳ sản xuất (ngày)'), width: 110, right: true, field: 'lead_time_days', kind: 'int', view: (l) => l.lead_time_days }, // 生产周期(天)
  { label: msg('Ngày phát hợp đồng'), width: 150, field: 'contract_date', kind: 'date', view: (l) => fmtDay(l.contract_date) }, // 下发合同时间
  { label: msg('Ngày giao dự kiến'), width: 120, view: (l) => fmtDay(l.expected_date) }, // 预计完成时间
  {
    label: msg('Trạng thái'),
    width: 190,
    field: 'status',
    kind: 'status',
    editable: (l) => MANUAL_STATUSES.includes(l.status),
    lockedWhy: msg('Dòng đã có hàng nhận, hệ thống tự đặt trạng thái theo số đã nhận'),
    view: (l) => l.status,
  }, // 当前状态
  { label: msg('Ngày hoàn thành thực tế'), width: 150, view: (l) => (l.actual_done_at ? fmtDate(l.actual_done_at) : null) }, // 实际完成时间: lúc nhận đủ hàng
  { label: msg('Tất toán'), width: 90, field: 'final_payment_done', kind: 'step', view: (l) => l.final_payment_done }, // 订单尾款
  { label: msg('Ghi chú'), width: 200, field: 'note', kind: 'text', view: (l) => l.note }, // 备注
  { label: msg('Vị trí kho'), width: 150, view: (l) => [...new Set(l.stock_places.map((p) => p.location))].join(', ') || null }, // 库存位置
  { label: msg('Chi tiết tồn'), width: 220, view: (l) => l.stock_places.map((p) => `${place(p)}: ${p.qty}`).join('; ') || null }, // 库存详情
  { label: msg('Số lượng tồn'), width: 100, right: true, view: (l) => l.stock_qty }, // 库存数量
  { label: msg('Key Focus'), width: 90, field: 'is_key_focus', kind: 'check', view: (l) => l.is_key_focus }, // 重点关注
  { label: msg('Lịch sử đổi mã'), width: 200, field: 'code_change_log', kind: 'text', view: (l) => l.code_change_log }, // 代码更换记录
];
const CAT_WIDTH = 140; // 类别: cột Danh mục, đứng yên ở mép trái
const FIRST_WIDTH = 130; // 物料代码: cột Mã vật tư, đứng yên ngay sau Danh mục

/** Gom các dòng cùng danh mục lại liền nhau để gộp ô Danh mục: danh mục xếp theo lần xuất hiện đầu tiên,
    trong mỗi danh mục giữ thứ tự dòng. Trả về dòng đã xếp và số hàng ô Danh mục phủ (0 = hàng nằm dưới ô đã gộp). */
function groupByCategory(lines: PoLine[]) {
  const groups = new Map<string, PoLine[]>();
  for (const l of lines) {
    const key = l.category_key ?? '';
    groups.set(key, [...(groups.get(key) ?? []), l]);
  }
  const rows = [...groups.values()].flat();
  const spans = [...groups.values()].flatMap((g) => g.map((_, i) => (i === 0 ? g.length : 0)));
  return { rows, spans };
}

/** Giá trị đang lưu của ô, dạng chữ để so với bản nháp. */
const rawOf = (l: PoLine, f: SheetField) => {
  const v = l[f as keyof PoLine];
  return v === null || v === undefined ? '' : String(v);
};

/** Chữ người dùng gõ → giá trị gửi máy chủ. Số chấp nhận dấu phẩy ngăn cách hàng nghìn. */
function parse(kind: Kind, text: string): Parsed {
  const t = text.trim();
  if (kind === 'text' || kind === 'date') return { value: t || null };
  if (kind === 'required') return t ? { value: t } : { error: msg('Không được để trống') };
  if (kind === 'url') return !t || URL_RE.test(t) ? { value: t || null } : { error: msg('Link phải bắt đầu bằng http:// hoặc https://') };
  if (!t) return kind === 'num' ? { error: msg('Không được để trống') } : { value: null };
  const n = Number(t.replace(/,/g, ''));
  if (!Number.isFinite(n) || n < 0) return { error: msg('Phải là số không âm') };
  if (kind === 'int' && !Number.isInteger(n)) return { error: msg('Phải là số nguyên không âm') };
  return { value: n };
}

/** Đưa con trỏ tới ô (hàng, cột) nếu ô đó sửa được. */
function focusCell(row: number, col: number) {
  const el = document.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-sheet-cell="${row}:${col}"]`);
  if (!el) return;
  el.focus();
  if (el instanceof HTMLInputElement && el.type === 'text') el.select();
}

const cellBase =
  'block h-8 w-full min-h-0 rounded-none border-0 bg-transparent px-2 py-0 text-[13px] text-ink outline-none touch:h-11 ' +
  'focus:bg-white focus:ring-2 focus:ring-brand focus:ring-inset';
const errorRing = ' ring-2 ring-danger ring-inset';

/** Đổi giá trị một trường trên màn hình (chưa gửi máy chủ). `lines`: dòng gốc từ máy chủ. */
type Change = (lines: PoLine[], field: SheetField, value: SheetValue) => void;

/** Phần kéo để sao chép gắn vào một ô: tay nắm (chỉ ô đang chọn) và ô có nằm trong vùng đang kéo không. */
interface Fx {
  handle: ReactNode;
  range: boolean;
}
const NO_FX: Fx = { handle: null, range: false };
const fxClass = (fx: Fx) => ' relative' + (fx.range ? ' bg-brand-soft! shadow-[inset_0_0_0_1px_var(--color-brand)]' : '');
const dirtyClass = (dirty: boolean) => (dirty ? ' bg-amber-100' : '');

/** Ô chữ, số, ngày. Bản nháp chỉ tồn tại khi đang gõ, nên tải lại danh sách không làm mất chữ ở ô đang sửa. */
/** Ô chữ, số, ngày. `line`: dòng gốc; `shown`: dòng đã gộp thay đổi chưa lưu. */
function EditCell({
  line,
  shown,
  dirty,
  col,
  field,
  row,
  ci,
  onChange,
  fx,
}: {
  line: PoLine;
  shown: PoLine;
  dirty: boolean;
  col: Col;
  field: SheetField;
  row: number;
  ci: number;
  onChange: Change;
  fx: Fx;
}) {
  const { tx } = useI18n();
  const kind = col.kind!;
  const saved = rawOf(shown, field);
  const [draft, setDraftState] = useState<string | null>(null);
  const draftRef = useRef<string | null>(null); // Enter rồi chuyển ô cũng sinh blur: đọc bản nháp mới nhất qua ref để không lưu hai lần
  const setDraft = (v: string | null) => {
    draftRef.current = v;
    setDraftState(v);
  };
  const [error, setError] = useState('');

  const commit = (move = 0) => {
    const d = draftRef.current;
    if (d === null || d === saved) {
      setDraft(null);
      if (move) focusCell(row + move, ci);
      return;
    }
    const p = parse(kind, d);
    if ('error' in p) {
      setError(tx(p.error));
      return;
    } // giữ bản nháp để người dùng sửa
    setDraft(null);
    setError('');
    onChange([line], field, p.value);
    if (move) focusCell(row + move, ci);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit(e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      setDraft(null);
      setError('');
    } else if (kind !== 'date' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      commit(e.key === 'ArrowDown' ? 1 : -1);
    }
  };

  const numeric = kind === 'num' || kind === 'numNull' || kind === 'int';
  // Link hợp lệ đã lưu: nút mở ở mép phải ô (link do backend kiểm tra chỉ là http/https)
  const link = kind === 'url' && draft === null && URL_RE.test(saved) ? saved : null;
  return (
    <td
      className={'p-0!' + dirtyClass(dirty) + (error ? errorRing : '') + fxClass(fx)}
      title={error || (dirty ? tx('Chưa lưu') : undefined)}
    >
      <input
        data-sheet-cell={`${row}:${ci}`}
        aria-label={`${tx(col.label)} — ${line.line_code}`}
        aria-invalid={!!error || undefined}
        type={kind === 'date' ? 'date' : 'text'}
        inputMode={numeric ? 'decimal' : kind === 'url' ? 'url' : undefined}
        className={cellBase + (col.right ? ' text-right tabular-nums' : '') + (link ? ' pr-8' : '')}
        value={draft ?? saved}
        onFocus={(e) => {
          if (e.target.type === 'text') e.target.select();
        }}
        onChange={(e) => {
          setDraft(e.target.value);
          if (error) setError('');
        }}
        onBlur={() => commit()}
        onKeyDown={onKeyDown}
      />
      {link && (
        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer"
          title={tx('Mở link')}
          aria-label={tx('Mở link')}
          className="absolute inset-y-0 right-0 flex w-7 items-center justify-center text-brand hover:bg-brand-soft touch:w-11"
        >
          <Icon name="next" size={14} />
        </a>
      )}
      {fx.handle}
    </td>
  );
}

/** Ô trạng thái: đổi là lưu ngay. */
function StatusCell({
  line,
  shown,
  dirty,
  row,
  ci,
  onChange,
  fx,
}: {
  line: PoLine;
  shown: PoLine;
  dirty: boolean;
  row: number;
  ci: number;
  onChange: Change;
  fx: Fx;
}) {
  const { tx } = useI18n();
  return (
    <td className={'p-0!' + dirtyClass(dirty) + fxClass(fx)} title={dirty ? tx('Chưa lưu') : undefined}>
      <select
        data-sheet-cell={`${row}:${ci}`}
        aria-label={`${tx('Trạng thái')} — ${line.line_code}`}
        className={cellBase + ' cursor-pointer pr-7'}
        value={shown.status}
        onChange={(e) => onChange([line], 'status', e.target.value)}
      >
        {STATUSES.map((s) => (
          <option key={s} value={s} disabled={!MANUAL_STATUSES.includes(s)}>
            {tx(STATUS_LABEL[s])}
          </option>
        ))}
      </select>
      {fx.handle}
    </td>
  );
}

/** Ô tick, tick/bỏ tự do. `check`: chờ nút Lưu. `step`: bước thanh toán, ghi ngay. */
function CheckCell({
  line,
  shown,
  dirty = false,
  col,
  row,
  ci,
  onToggle,
  fx = NO_FX,
}: {
  line: PoLine;
  shown: PoLine;
  dirty?: boolean;
  col: Col;
  row: number;
  ci: number;
  onToggle: () => Promise<void> | void;
  fx?: Fx;
}) {
  const { tx } = useI18n();
  const [error, setError] = useState('');
  const checked = !!shown[col.field as keyof PoLine];
  return (
    <td
      className={'p-0! text-center ' + dirtyClass(dirty) + (error ? errorRing : '') + fxClass(fx)}
      title={error || (dirty ? tx('Chưa lưu') : undefined)}
    >
      <label className="flex h-8 w-full cursor-pointer items-center justify-center touch:h-11">
        <input
          type="checkbox"
          data-sheet-cell={`${row}:${ci}`}
          aria-label={`${tx(col.label)} — ${line.line_code}`}
          checked={checked}
          onChange={() => {
            setError('');
            Promise.resolve(onToggle()).catch((err) => setError(errorText(err)));
          }}
        />
      </label>
      {fx.handle}
    </td>
  );
}

export default function LineSheet({
  lines,
  changes,
  onChange,
  onSaveAll,
  onDiscard,
  saving,
  onTogglePayment,
  emptyText,
}: {
  lines: PoLine[];
  /** Thay đổi chưa lưu (trang giữ, để đổi cách xem không mất). */
  changes: SheetChanges;
  onChange: Change;
  /** Gửi mọi thay đổi một lượt. */
  onSaveAll: () => void;
  /** Bỏ mọi thay đổi chưa lưu. */
  onDiscard: () => void;
  saving: boolean;
  /** Tick hoặc bỏ tick một bước thanh toán, ghi ngay. */
  onTogglePayment: (line: PoLine, step: PaymentStep) => Promise<void>;
  emptyText: string;
}) {
  const { lang, tx } = useI18n();
  const total = CAT_WIDTH + FIRST_WIDTH + COLS.reduce((s, c) => s + c.width, 0);
  const { rows, spans } = groupByCategory(lines);
  const shownOf = (l: PoLine) => (changes[l.id] ? ({ ...l, ...changes[l.id] } as PoLine) : l);
  const isDirty = (l: PoLine, f: SheetField) => !!changes[l.id] && f in changes[l.id];
  const pending = Object.values(changes).reduce((n, f) => n + Object.keys(f).length, 0);

  /* ---- Kéo để sao chép ---- */
  const scrollRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<{ row: number; ci: number } | null>(null); // ô đang chọn (lần cuối được focus)
  const [drag, setDrag] = useState<{ row: number; ci: number; to: number } | null>(null);
  const openAt = (l: PoLine, c: Col) => !!c.field && (!c.editable || c.editable(l));
  const fillable = (c: Col) => !!c.field && c.kind !== 'step';

  const onFocusCapture = (e: FocusEvent<HTMLElement>) => {
    const key = (e.target as HTMLElement).dataset.sheetCell;
    if (key) {
      const [row, ci] = key.split(':').map(Number);
      setActive({ row, ci });
    }
  };
  const startFill = (e: PointerEvent<HTMLSpanElement>, row: number, ci: number) => {
    e.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur(); // lưu ô đang gõ trước, để chép đúng giá trị mới
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ row, ci, to: row });
  };
  const moveFill = (e: PointerEvent<HTMLSpanElement>) => {
    if (!drag) return;
    const box = scrollRef.current?.getBoundingClientRect();
    // Kéo sát mép trên/dưới khung thì tự cuộn
    if (box && e.clientY > box.bottom - 24) scrollRef.current!.scrollTop += 16;
    else if (box && e.clientY < box.top + 48) scrollRef.current!.scrollTop -= 16;
    const tr = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-sheet-index]');
    if (tr && Number(tr.dataset.sheetIndex) !== drag.to) setDrag({ ...drag, to: Number(tr.dataset.sheetIndex) });
  };
  const endFill = () => {
    if (!drag) return;
    setDrag(null);
    const c = COLS[drag.ci];
    const field = c.field as SheetField;
    const src = rows[drag.row];
    const value = (shownOf(src)[field as keyof PoLine] ?? null) as SheetValue;
    const [from, to] = [Math.min(drag.row, drag.to), Math.max(drag.row, drag.to)];
    const targets = rows.slice(from, to + 1).filter((l) => l.id !== src.id && openAt(l, c));
    if (targets.length) onChange(targets, field, value);
  };
  const fxOf = (l: PoLine, c: Col, row: number, ci: number): Fx => {
    const range = !!drag && drag.ci === ci && row >= Math.min(drag.row, drag.to) && row <= Math.max(drag.row, drag.to) && openAt(l, c);
    const here = drag ? drag.row === row && drag.ci === ci : active?.row === row && active?.ci === ci;
    const handle =
      here && fillable(c) ? (
        <span
          data-fill-handle
          aria-hidden="true"
          title={tx('Kéo để sao chép sang các ô khác')}
          className="absolute right-0 bottom-0 z-[5] size-2.5 cursor-crosshair touch-none border border-white bg-brand touch:size-4"
          onPointerDown={(e) => startFill(e, row, ci)}
          onPointerMove={moveFill}
          onPointerUp={endFill}
          onPointerCancel={() => setDrag(null)}
        />
      ) : null;
    return { handle, range };
  };

  const cell = (l: PoLine, c: Col, row: number, ci: number) => {
    const open = openAt(l, c);
    const fx = open ? fxOf(l, c, row, ci) : NO_FX;
    const shown = shownOf(l);
    const f = c.field as SheetField;
    const dirty = open ? isDirty(l, f) : false;
    if (open && c.kind === 'status')
      return <StatusCell key={ci} line={l} shown={shown} dirty={dirty} row={row} ci={ci} onChange={onChange} fx={fx} />;
    if (open && c.kind === 'step')
      return (
        <CheckCell key={ci} line={l} shown={l} col={c} row={row} ci={ci} onToggle={() => onTogglePayment(l, c.field as PaymentStep)} />
      );
    if (open && c.kind === 'check') {
      return (
        <CheckCell
          key={ci}
          line={l}
          shown={shown}
          dirty={dirty}
          col={c}
          row={row}
          ci={ci}
          fx={fx}
          onToggle={() => onChange([l], f, !shown[f as keyof PoLine])}
        />
      );
    }
    if (open)
      return <EditCell key={ci} line={l} shown={shown} dirty={dirty} col={c} field={f} row={row} ci={ci} onChange={onChange} fx={fx} />;
    const v = c.view(shown);
    return (
      <td
        key={ci}
        className={'h-8 truncate bg-soft/60 px-2! text-body touch:h-11 ' + (c.right ? 'text-right tabular-nums' : '')}
        title={c.field ? tx(c.lockedWhy!) : typeof v === 'string' ? v : undefined}
      >
        {c.kind === 'status' ? tx(STATUS_LABEL[v as LineStatus]) : (v ?? <span className="text-mute">—</span>)}
      </td>
    );
  };

  return (
    <div className={panelClass + ' overflow-hidden'}>
      {/* Thanh lưu: thay đổi chỉ gửi máy chủ khi bấm Lưu */}
      <div className="flex flex-wrap items-center justify-end gap-2 border-b border-line px-3 py-2" data-sheet-bar>
        <span className={'mr-auto text-xs ' + (pending ? 'font-medium text-warn' : 'text-mute')} role="status" aria-live="polite">
          {pending ? tx('{n} ô chưa lưu', { n: pending }) : tx('Không có thay đổi chưa lưu')}
        </span>
        <button type="button" className={linkButtonClass + ' touch:min-h-11'} disabled={!pending || saving} onClick={onDiscard}>
          {tx('Hủy thay đổi')}
        </button>
        <button type="button" className="touch:min-h-11" disabled={!pending || saving} onClick={onSaveAll}>
          {saving ? tx('Đang lưu…') : tx('Lưu')}
        </button>
      </div>
      <div
        ref={scrollRef}
        className={'max-h-[70vh] overflow-auto' + (drag ? ' cursor-crosshair select-none' : '')}
        data-line-sheet
        onFocusCapture={onFocusCapture}
      >
        {/* Điện thoại chỉ giữ cột Mã vật tư đứng yên (cột Danh mục cuộn theo) để còn chỗ xem các cột khác */}
        <table
          className="table-fixed [&_td]:border [&_td]:border-line [&_td]:py-0 [&_th]:border [&_th]:border-line"
          style={{ width: total, minWidth: '100%', '--cat': `${CAT_WIDTH}px` } as CSSProperties}
        >
          <colgroup>
            <col style={{ width: CAT_WIDTH }} />
            <col style={{ width: FIRST_WIDTH }} />
            {COLS.map((c, i) => (
              <col key={i} style={{ width: c.width }} />
            ))}
          </colgroup>
          <thead className="sticky top-0 z-20">
            <tr>
              <th className="sticky left-0 z-10 bg-soft! px-2! py-2! phone:static">{tx('Danh mục')}</th>
              <th className="sticky left-(--cat) z-10 bg-soft! px-2! py-2! phone:left-0">{tx('Mã vật tư')}</th>
              {COLS.map((c, i) => (
                <th
                  key={i}
                  className={
                    'bg-soft! px-2! py-2! whitespace-normal! ' +
                    (c.right ? 'text-right! ' : '') +
                    (c.kind === 'check' || c.kind === 'step' ? 'text-center!' : '')
                  }
                >
                  {tx(c.label)}
                  {!c.field && <span className="sr-only"> ({tx('chỉ xem')})</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((l, row) => (
              <tr
                key={l.id}
                data-sheet-row={l.id}
                data-sheet-index={row}
                className={l.is_overdue ? 'bg-red-50' : l.is_due_soon ? 'bg-amber-50' : 'bg-white'}
              >
                {spans[row] > 0 && (
                  // Ô gộp: phủ mọi hàng cùng danh mục, chữ đứng ở đầu nhóm
                  <td
                    rowSpan={spans[row]}
                    className="sticky left-0 z-10 bg-white px-2! py-1.5! align-top font-medium text-ink phone:static"
                    data-sheet-category
                  >
                    {pickName(lang, l.category_names) || <span className="text-mute">{tx('Chưa phân loại')}</span>}
                  </td>
                )}
                <td className="sticky left-(--cat) z-10 bg-inherit px-2! font-semibold whitespace-nowrap phone:left-0" title={l.line_code}>
                  <span className="block truncate">{l.material_code}</span>
                </td>
                {COLS.map((c, ci) => cell(l, c, row, ci))}
              </tr>
            ))}
            {lines.length === 0 && (
              <tr>
                <td colSpan={COLS.length + 2} className="py-10! text-center text-mute">
                  {emptyText}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="border-t border-line px-3 py-2 text-xs text-mute">
        {tx(
          'Sửa trong ô rồi bấm Lưu để ghi; ô nền vàng là chưa lưu, Esc bỏ chữ đang gõ. Kéo ô vuông ở góc ô đang chọn để sao chép lên/xuống. Ô nền xám chỉ xem. Bước thanh toán ghi ngay sau khi xác nhận.',
        )}
      </p>
    </div>
  );
}
