/* Trang PO: bộ lọc dòng, menu trạng thái, thẻ chỉ số (kèm biểu đồ phân bố trạng thái) và hộp đổi ngưỡng cảnh báo. */
import { useState } from 'react';
import { patch, toggleItem, STATUS_LABEL, fmtMoney } from '../../api';
import type { LineStatus, Po, PoLine, PoSummary } from '../../types';
import { useAuth } from '../../auth';
import { useI18n, type Tx } from '../../i18n';
import { Icon } from '../../icons';
import {
  ErrorMsg,
  Modal,
  ModalFooter,
  Progress,
  StatCard,
  statRowClass,
  useAction,
  useDismiss,
  chipClass,
  linkButtonClass,
  STATUS_FILL,
} from '../../ui';

export const STATUSES = Object.keys(STATUS_LABEL) as LineStatus[];

/** Bộ lọc dòng: các trạng thái được chọn (rỗng = tất cả), dòng quá hạn và/hoặc sắp đến hạn, chỉ Key Focus. Lọc ngay trên trình duyệt.
    Quá hạn và Sắp đến hạn không trùng nhau nên chọn cả hai thì hiện dòng thuộc một trong hai. */
export interface LineFilter {
  statuses: LineStatus[];
  overdue: boolean;
  dueSoon: boolean;
  keyFocus: boolean;
}
export const NO_FILTER: LineFilter = { statuses: [], overdue: false, dueSoon: false, keyFocus: false };
export const passes = (l: PoLine, f: LineFilter) =>
  (!f.statuses.length || f.statuses.includes(l.status)) &&
  ((!f.overdue && !f.dueSoon) || (f.overdue && l.is_overdue) || (f.dueSoon && l.is_due_soon)) &&
  (!f.keyFocus || l.is_key_focus);

export const Swatch = ({ status }: { status: string }) => (
  <span aria-hidden="true" className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: STATUS_FILL[status] }} />
);

/** Nút "Trạng thái" mở menu chọn nhiều trạng thái, kèm số dòng của từng trạng thái. */
export function StatusMenu({
  value,
  counts,
  onChange,
}: {
  value: LineStatus[];
  counts: Record<string, number> | null;
  onChange: (v: LineStatus[]) => void;
}) {
  const { tx } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  const label =
    value.length === 0 ? tx('Tất cả') : value.length === 1 ? tx(STATUS_LABEL[value[0]]) : tx('{n} trạng thái', { n: value.length });
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen(!open)}
        className={chipClass(value.length > 0) + ' gap-1.5'}
      >
        {value.length === 1 && <Swatch status={value[0]} />}
        {tx('Trạng thái:')} <strong className="font-semibold">{label}</strong>
        <Icon name="down" size={14} />
      </button>
      {open && (
        <div
          className="absolute top-full left-0 z-30 mt-1.5 w-64 rounded-2xl border border-line bg-white p-1.5 shadow-pop"
          role="group"
          aria-label={tx('Chọn trạng thái')}
        >
          {STATUSES.map((s) => (
            <label key={s} className="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-xl px-2.5 hover:bg-soft touch:min-h-11">
              <input type="checkbox" checked={value.includes(s)} onChange={() => onChange(toggleItem(value, s))} />
              <Swatch status={s} />
              <span className="flex-1">{tx(STATUS_LABEL[s])}</span>
              {counts && <span className="text-xs text-mute tabular-nums">{counts[s] ?? 0}</span>}
            </label>
          ))}
          <div className="mt-1 flex justify-between gap-2 border-t border-line px-1 pt-1.5">
            <button type="button" className={linkButtonClass + ' text-xs'} onClick={() => onChange([...STATUSES])}>
              {tx('Chọn tất cả')}
            </button>
            <button type="button" className={linkButtonClass + ' text-xs'} disabled={!value.length} onClick={() => onChange([])}>
              {tx('Bỏ chọn')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Biểu đồ tròn (dạng vành khuyên) phân bố trạng thái: mỗi trạng thái một cung theo số dòng, giữa vòng là tổng số dòng.
    Giữa hai cung có khe 2px màu nền; trạng thái không được chọn khi đang lọc thì mờ đi. */
export function Donut({
  parts,
  total,
  selected,
  tx,
}: {
  parts: { st: LineStatus; n: number }[];
  total: number;
  selected: LineStatus[];
  tx: Tx;
}) {
  const R = 38;
  const C = 2 * Math.PI * R;
  const gap = parts.length > 1 ? 1.6 : 0; // khe giữa các cung, theo đơn vị của viewBox (≈2px ở cỡ hiển thị)
  let start = 0;
  return (
    <svg viewBox="0 0 100 100" className="size-24 shrink-0 -rotate-90 phone:size-20" aria-hidden="true">
      <circle cx="50" cy="50" r={R} fill="none" stroke="var(--color-soft)" strokeWidth="16" />
      {parts.map((p) => {
        const len = (p.n / total) * C;
        const arc = (
          <circle
            key={p.st}
            cx="50"
            cy="50"
            r={R}
            fill="none"
            strokeWidth="16"
            stroke={STATUS_FILL[p.st]}
            strokeDasharray={`${Math.max(0.5, len - gap)} ${C}`}
            strokeDashoffset={-start}
            className={'transition-opacity ' + (selected.length && !selected.includes(p.st) ? 'opacity-25' : '')}
          >
            <title>{tx('{status}: {n} dòng ({p}%)', { status: tx(STATUS_LABEL[p.st]), n: p.n, p: Math.round((p.n / total) * 100) })}</title>
          </circle>
        );
        start += len;
        return arc;
      })}
      <g className="rotate-90" style={{ transformOrigin: '50px 50px' }}>
        <text x="50" y="49" textAnchor="middle" className="fill-ink text-[19px] font-bold">
          {total}
        </text>
        <text x="50" y="64" textAnchor="middle" className="fill-[var(--color-mute)] text-[10px]">
          {tx('dòng')}
        </text>
      </g>
    </svg>
  );
}

/** Thẻ phân bố trạng thái: biểu đồ tròn và chú thích tỷ lệ; bấm một mục chú thích để lọc theo trạng thái đó.
    Rộng gấp đôi thẻ số liệu, thiếu chỗ thì chiếm cả hàng; chú thích tự chia cột để tên trạng thái dài không bị cắt. */
export function StatusMix({ s, selected, onToggle }: { s: PoSummary; selected: LineStatus[]; onToggle: (st: LineStatus) => void }) {
  const { tx } = useI18n();
  const total = s.line_count;
  const parts = STATUSES.map((st) => ({ st, n: s.by_status[st] ?? 0 })).filter((p) => p.n > 0);
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  const summary = parts.map((p) => tx('{status}: {n} dòng ({p}%)', { status: tx(STATUS_LABEL[p.st]), n: p.n, p: pct(p.n) })).join(', ');
  return (
    <section
      className="flex min-w-0 grow-2! basis-96! items-center gap-4 rounded-2xl border border-line bg-white px-4 py-3 shadow-card max-lg:col-span-2"
      aria-label={tx('Phân bố trạng thái')}
      data-status-mix
    >
      <div role="img" aria-label={total ? tx('Phân bố trạng thái: {summary}', { summary }) : tx('Chưa có dòng nào')}>
        <Donut parts={parts} total={total} selected={selected} tx={tx} />
      </div>
      <div className="min-w-0 flex-1">
        <h2 className="mb-1 text-xs font-medium text-mute">{tx('Phân bố trạng thái')}</h2>
        <ul className="grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-x-3">
          {STATUSES.map((st) => {
            const n = s.by_status[st] ?? 0;
            const on = selected.includes(st);
            // Điện thoại: ẩn trạng thái không có dòng nào (trừ khi đang lọc theo nó) để thẻ không quá cao; lọc đủ trạng thái vẫn có ở nút "Trạng thái"
            return (
              <li key={st} className={!n && !on ? 'phone:hidden' : undefined}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => onToggle(st)}
                  title={tx('Lọc {status}', { status: tx(STATUS_LABEL[st]) })}
                  className={
                    'flex min-h-6 w-full justify-start gap-1.5 rounded-md bg-transparent px-1 py-0 text-left text-xs font-normal hover:bg-soft touch:min-h-10 ' +
                    (on ? 'text-ink ring-1 ring-brand' : n ? 'text-body' : 'text-mute')
                  }
                >
                  <Swatch status={st} />
                  <span className="min-w-0 flex-1 truncate">{tx(STATUS_LABEL[st])}</span>
                  <span className="font-semibold text-ink tabular-nums">{pct(n)}%</span>
                  <span className="w-5 text-right text-mute tabular-nums">{n}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
/** Admin bấm thẻ "Sắp đến hạn" để đổi ngưỡng cảnh báo; vai trò khác thì thẻ chỉ hiện số. */
export function Cards({
  s,
  filter,
  onFilter,
  onEditWarning,
  onOpenGantt,
}: {
  s: PoSummary | null;
  filter: LineFilter;
  onFilter: (f: LineFilter) => void;
  onEditWarning: () => void;
  onOpenGantt: () => void;
}) {
  const { tx } = useI18n();
  const isAdmin = useAuth().role === 'admin';
  if (!s) return null;
  return (
    <div className={statRowClass + ' max-lg:grid max-lg:grid-cols-2 max-lg:*:basis-auto phone:grid-cols-2'}>
      <StatCard label={tx('Tổng tiền')} value={fmtMoney(s.total_amount)} icon="money" tone="teal">
        <span className="block text-xs text-mute">{tx('theo số lượng hợp đồng')}</span>
      </StatCard>
      <StatCard
        label={tx('Tỷ lệ giao hàng')}
        icon="truck"
        tone="sky"
        value={
          <>
            {Math.round(s.delivered_ratio * 100)}%{' '}
            <span className="text-xs font-normal text-mute phone:block phone:text-[11px] phone:leading-tight">
              {tx('{a}/{b} dòng giao đủ', { a: s.delivered_count, b: s.line_count })}
            </span>
          </>
        }
      >
        <Progress value={s.delivered_count} max={s.line_count} label={tx('Tỷ lệ giao hàng')} />
      </StatCard>
      <StatCard label={tx('Sắp đến hạn')} value={s.due_soon_count} icon="clock" tone="amber" onClick={isAdmin ? onEditWarning : undefined}>
        <span className="block text-xs text-mute">{tx('vật tư')}</span>
      </StatCard>
      {/* Luôn hiện; chỉ đổi sang kiểu cảnh báo khi có giai đoạn trễ. Bấm để mở Gantt xem chi tiết */}
      <StatCard
        label={tx('Làm mẫu trễ')}
        value={s.stage_late_count}
        icon="alert"
        tone="amber"
        alert={s.stage_late_count > 0}
        onClick={onOpenGantt}
      >
        <span className={s.stage_late_count > 0 ? 'block text-xs' : 'block text-xs text-mute'}>{tx('giai đoạn')}</span>
      </StatCard>
      <StatusMix s={s} selected={filter.statuses} onToggle={(st) => onFilter({ ...filter, statuses: toggleItem(filter.statuses, st) })} />
    </div>
  );
}

/** Ngưỡng cảnh báo của một PO, tính bằng ngày: dòng chưa giao đủ còn không quá N ngày tới ngày hoàn thành dự kiến
    (ngày phát hợp đồng + chu kỳ sản xuất) thì hiện "Sắp đến hạn"; qua ngày đó mà chưa giao đủ thì là "Quá hạn". */
export function DueWarningModal({ po, onClose, onSaved }: { po: Po; onClose: () => void; onSaved: () => void }) {
  const { tx } = useI18n();
  const value = String(po.due_warning_days);
  const [text, setText] = useState(value);
  const { error, busy, run } = useAction();
  const n = Number(text);
  const valid = text.trim() !== '' && Number.isInteger(n) && n >= 0 && n <= 365;
  const save = () =>
    run(async () => {
      await patch(`/pos/${po.id}`, { due_warning_days: n });
      onSaved();
    });
  const step = (d: number) => setText(String(Math.min(365, Math.max(0, (valid ? n : 0) + d))));
  return (
    <Modal title={tx('Ngưỡng cảnh báo của PO {po}', { po: po.po_number })} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && text !== value) void save();
        }}
      >
        <p className="text-[13px] text-body">
          {tx(
            'Dòng chưa giao đủ được cảnh báo "Sắp đến hạn" khi còn không quá số ngày này tới ngày hoàn thành dự kiến (ngày phát hợp đồng + chu kỳ sản xuất). Qua ngày đó thì thành "Quá hạn".',
          )}
        </p>
        <div className="my-4 flex flex-col items-center gap-2">
          <label htmlFor="due-warning-days" className="text-xs font-medium text-body">
            {tx('Cảnh báo trước hạn')}
          </label>
          <div className="inline-flex items-center gap-1 rounded-full border border-line-strong bg-white p-1 shadow-card">
            <button type="button" className={stepButtonClass} aria-label={tx('Giảm')} disabled={!valid || n <= 0} onClick={() => step(-1)}>
              <Icon name="minus" size={16} />
            </button>
            <input
              id="due-warning-days"
              type="number"
              min={0}
              max={365}
              step={1}
              inputMode="numeric"
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="h-10 w-20 min-w-0 rounded-full border-0 bg-transparent px-1 text-center text-xl font-bold tabular-nums shadow-none [appearance:textfield] focus:ring-2 focus:ring-brand [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            />
            <button type="button" className={stepButtonClass} aria-label={tx('Tăng')} disabled={!valid || n >= 365} onClick={() => step(1)}>
              <Icon name="plus" size={16} />
            </button>
          </div>
          <span className="text-xs text-mute">{tx('ngày')}</span>
        </div>
        {!valid && text !== '' && <p className="text-center text-xs text-danger">{tx('Nhập số nguyên từ 0 đến 365')}</p>}
        <ErrorMsg error={error} />
        <ModalFooter>
          <button type="submit" disabled={busy || !valid || text === value}>
            {tx('Lưu')}
          </button>
        </ModalFooter>
      </form>
    </Modal>
  );
}

/** Nút tròn − / + cạnh ô số. */
export const stepButtonClass =
  'size-10 shrink-0 rounded-full bg-soft p-0 text-ink hover:bg-brand-soft hover:text-brand-strong disabled:opacity-40';
