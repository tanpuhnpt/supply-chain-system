import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { get, post, patch, errorText, toggleItem, STATUS_LABEL, MANUAL_STATUSES, fmtDate, fmtDay, fmtMoney, fmtPrice } from '../api';
import type { Comment, CommentThread, LineStatus, Po, PoLine, PoSummary } from '../types';
import { useAuth } from '../auth';
import { msg, pickName, useI18n, type Tx } from '../i18n';
import { Icon, type IconName } from '../icons';
import { MentionInput, MentionText, type Mentionable } from '../mentions';
import { useServerEvents } from '../serverEvents';
import type { SheetChanges, SheetField, SheetValue } from './LineSheet';
import {
  Avatar,
  EmptyRow,
  ErrorMsg,
  Field,
  Modal,
  ModalFooter,
  Num,
  PageHeader,
  Person,
  Progress,
  SearchInput,
  StatCard,
  statRowClass,
  formGridClass,
  TableCard,
  useAction,
  useConfirm,
  useDismiss,
  chipClass,
  commentClass,
  iconButtonClass,
  linkButtonClass,
  rowClick,
  rowIconClass,
  segmentClass,
  segmentGroupClass,
  statusClass,
  textButtonClass,
  STATUS_FILL,
} from '../ui';

// Gantt chỉ tải khi người dùng chuyển sang cách xem này
const Gantt = lazy(() => import('./gantt/Gantt'));
// Bảng tính: sửa trực tiếp từng ô của mọi dòng
const LineSheet = lazy(() => import('./LineSheet'));

const STATUSES = Object.keys(STATUS_LABEL) as LineStatus[];

/** Bộ lọc dòng: các trạng thái được chọn (rỗng = tất cả), dòng quá hạn và/hoặc sắp đến hạn, chỉ Key Focus. Lọc ngay trên trình duyệt.
    Quá hạn và Sắp đến hạn không trùng nhau nên chọn cả hai thì hiện dòng thuộc một trong hai. */
interface LineFilter {
  statuses: LineStatus[];
  overdue: boolean;
  dueSoon: boolean;
  keyFocus: boolean;
}
const NO_FILTER: LineFilter = { statuses: [], overdue: false, dueSoon: false, keyFocus: false };
const passes = (l: PoLine, f: LineFilter) =>
  (!f.statuses.length || f.statuses.includes(l.status)) &&
  ((!f.overdue && !f.dueSoon) || (f.overdue && l.is_overdue) || (f.dueSoon && l.is_due_soon)) &&
  (!f.keyFocus || l.is_key_focus);

const Swatch = ({ status }: { status: string }) => (
  <span aria-hidden="true" className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: STATUS_FILL[status] }} />
);

/** Nút "Trạng thái" mở menu chọn nhiều trạng thái, kèm số dòng của từng trạng thái. */
function StatusMenu({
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
function Donut({ parts, total, selected, tx }: { parts: { st: LineStatus; n: number }[]; total: number; selected: LineStatus[]; tx: Tx }) {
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
function StatusMix({ s, selected, onToggle }: { s: PoSummary; selected: LineStatus[]; onToggle: (st: LineStatus) => void }) {
  const { tx } = useI18n();
  const total = s.line_count;
  const parts = STATUSES.map((st) => ({ st, n: s.by_status[st] ?? 0 })).filter((p) => p.n > 0);
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  const summary = parts.map((p) => tx('{status}: {n} dòng ({p}%)', { status: tx(STATUS_LABEL[p.st]), n: p.n, p: pct(p.n) })).join(', ');
  return (
    <section
      className="flex min-w-0 grow-2! basis-96! items-center gap-4 rounded-2xl border border-line bg-white px-4 py-3 shadow-card phone:col-span-3"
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

/** Các bước thanh toán của một dòng, theo thứ tự. */
const PAYMENT_FLAGS = [
  ['contract_done', msg('Hợp đồng'), 'document'],
  ['prepayment_done', msg('Trả trước'), 'money'],
  ['final_payment_done', msg('Tất toán'), 'seal'],
] as const;
type PaymentFlag = (typeof PAYMENT_FLAGS)[number][0];

/** Thanh bước thanh toán trong bảng: ba nút tròn nối nhau, bước xong tô màu. Mỗi bước tick hoặc bỏ tick tự do,
    không cần theo thứ tự. Đoạn nối tô khi cả hai bước hai bên đều xong. Đủ ba bước thì cả thanh chuyển xanh lá. */
function PaymentSteps({ line, onToggle }: { line: PoLine; onToggle: (k: PaymentFlag) => void }) {
  const { tx } = useI18n();
  const done = PAYMENT_FLAGS.map(([k]) => !!line[k]);
  const count = done.filter(Boolean).length;
  const all = count === PAYMENT_FLAGS.length;
  const fill = all ? 'bg-emerald-600' : 'bg-brand';
  const last = PAYMENT_FLAGS.findLast(([k]) => line[k]);
  return (
    <div className="flex flex-col items-start gap-1 phone:items-end">
      <div role="group" aria-label={tx('Thanh toán của dòng {line}', { line: line.line_code })} className="flex items-center">
        {PAYMENT_FLAGS.map(([k, label, icon], i) => {
          const title = done[i]
            ? tx('Bỏ đánh dấu bước {step}', { step: tx(label) })
            : tx('Đánh dấu bước {step} đã xong', { step: tx(label) });
          return (
            <span key={k} className="flex items-center">
              {i > 0 && (
                <span
                  aria-hidden="true"
                  className={'h-0.5 w-3 transition-colors duration-200 touch:w-4 ' + (done[i - 1] && done[i] ? fill : 'bg-line-strong')}
                />
              )}
              <button
                type="button"
                aria-label={tx(label)}
                aria-pressed={done[i]}
                title={title}
                onClick={() => onToggle(k)}
                className={
                  'size-7 min-h-0 rounded-full border-2 p-0 shadow-none touch:size-10 ' +
                  (done[i]
                    ? `border-transparent text-white ${fill}`
                    : 'border-line-strong bg-white text-mute hover:border-brand hover:bg-brand-soft hover:text-brand-strong')
                }
              >
                <Icon name={icon} size={14} strokeWidth={done[i] ? 2.2 : 1.8} />
              </button>
            </span>
          );
        })}
      </div>
      <span
        aria-hidden="true"
        className={'text-[11px] leading-none whitespace-nowrap ' + (all ? 'font-medium text-ok' : count ? 'text-body' : 'text-mute')}
      >
        {all ? tx('Hoàn tất') : last ? `${count}/3 · ${tx(last[1])}` : tx('Chưa bắt đầu')}
      </span>
    </div>
  );
}

/** Một thông tin phụ gọn: biểu tượng thay cho nhãn (nhãn vẫn có cho trình đọc màn hình và khi rê chuột). */
const Meta = ({ icon, label, children, className = '' }: { icon: IconName; label: string; children: ReactNode; className?: string }) => (
  <span className={'inline-flex items-center gap-1 ' + className} title={label}>
    <Icon name={icon} size={13} className="opacity-75" />
    <span className="sr-only">{label}:</span>
    {children}
  </span>
);

const Info = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex min-w-0 items-center gap-1.5">
    <dt className="shrink-0">{label}:</dt>
    <dd className="min-w-0 font-medium wrap-break-word text-ink">{children}</dd>
  </div>
);

/** Thông tin chung của PO, nằm ngay dưới tiêu đề; điện thoại chỉ hiện mã PO, phần còn lại thu vào nút (i).
    Giao việc chỉ làm ở trang danh sách PO. */
function Overview({ po }: { po: Po }) {
  const { tx } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="hidden min-w-0 items-center gap-1 phone:flex">
        <h1 className="min-w-0 wrap-break-word text-ink">{po.po_number}</h1>
        <button
          type="button"
          className={iconButtonClass}
          aria-label={tx('Thông tin PO')}
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
        >
          <Icon name="info" size={20} />
        </button>
      </div>
      <OverviewList po={po} className="flex flex-wrap items-center gap-x-5 gap-y-1 phone:hidden" />
      {open && (
        <Modal title={tx('Thông tin PO')} onClose={() => setOpen(false)}>
          <OverviewList po={po} className="flex flex-col gap-2.5 text-sm text-mute" />
        </Modal>
      )}
    </>
  );
}

function OverviewList({ po, className }: { po: Po; className: string }) {
  const { tx } = useI18n();
  return (
    <dl className={className}>
      <Info label={tx('Mã PO')}>{po.po_number}</Info>
      <Info label={tx('Khách hàng')}>{po.customer || '—'}</Info>
      <Info label={tx('Trạng thái')}>{po.status === 'open' ? tx('Đang mở') : tx('Đã đóng')}</Info>
      <Info label={tx('Người phụ trách')}>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {po.assignees.length ? po.assignees.map((a) => <Person key={a.id} name={a.full_name} />) : tx('Chưa giao')}
        </span>
      </Info>
      <Info label={tx('Ngày tạo')}>{fmtDay(po.created_at)}</Info>
      <Info label={tx('Cảnh báo trước hạn')}>{tx('{n} ngày', { n: po.due_warning_days })}</Info>
      {po.note && <Info label={tx('Ghi chú')}>{po.note}</Info>}
    </dl>
  );
}

/** Admin bấm thẻ "Sắp đến hạn" để đổi ngưỡng cảnh báo; vai trò khác thì thẻ chỉ hiện số. */
function Cards({
  s,
  filter,
  onFilter,
  onEditWarning,
}: {
  s: PoSummary | null;
  filter: LineFilter;
  onFilter: (f: LineFilter) => void;
  onEditWarning: () => void;
}) {
  const { tx } = useI18n();
  const isAdmin = useAuth().role === 'admin';
  if (!s) return null;
  return (
    <div className={statRowClass}>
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
      <StatusMix s={s} selected={filter.statuses} onToggle={(st) => onFilter({ ...filter, statuses: toggleItem(filter.statuses, st) })} />
    </div>
  );
}

/** Ngưỡng cảnh báo của một PO, tính bằng ngày: dòng chưa giao đủ còn không quá N ngày tới ngày hoàn thành dự kiến
    (ngày phát hợp đồng + chu kỳ sản xuất) thì hiện "Sắp đến hạn"; qua ngày đó mà chưa giao đủ thì là "Quá hạn". */
function DueWarningModal({ po, onClose, onSaved }: { po: Po; onClose: () => void; onSaved: () => void }) {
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
const stepButtonClass =
  'size-10 shrink-0 rounded-full bg-soft p-0 text-ink hover:bg-brand-soft hover:text-brand-strong disabled:opacity-40';

// --- Bình luận có trả lời ---------------------------------------------------------
function Comments({
  line,
  focusId,
  onClose,
  onChanged,
}: {
  line: PoLine;
  focusId: number | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { tx } = useI18n();
  const user = useAuth();
  const [tree, setTree] = useState<CommentThread[]>([]);
  const [people, setPeople] = useState<Mentionable[]>([]);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<{ id: number; name: string } | null>(null); // { id, name } — id luôn là bình luận gốc
  const { error, busy, run } = useAction();
  const load = () => get<CommentThread[]>(`/lines/${line.id}/comments`).then(setTree);
  useEffect(() => {
    void load();
  }, [line.id]);
  useServerEvents((e) => {
    if (e.type === 'sync' || (e.type === 'comments' && e.line === line.id)) void load().catch(() => {});
  });
  useEffect(() => {
    void get<Mentionable[]>(`/lines/${line.id}/mentionable`)
      .then(setPeople)
      .catch(() => {});
  }, [line.id]);

  /* Mở từ thông báo: cuộn tới đúng bình luận và tô nổi vài giây (chỉ một lần). */
  const [marked, setMarked] = useState(focusId);
  const loaded = tree.some((c) => c.id === focusId || c.replies.some((r) => r.id === focusId));
  useEffect(() => {
    if (!loaded) return;
    document.getElementById(`comment-${focusId}`)?.scrollIntoView({ block: 'center' });
    const timer = setTimeout(() => setMarked(null), 4000);
    return () => clearTimeout(timer);
  }, [loaded]);

  const canSend = !busy && !!text.trim();
  const send = () => {
    if (!canSend) return; // Enter không đi qua nút gửi nên phải tự chặn ô trống và gửi lặp
    void run(async () => {
      await post(`/lines/${line.id}/comments`, { body: text, parent_id: replyTo?.id ?? null });
      setText('');
      setReplyTo(null);
      await load();
      onChanged();
    });
  };

  const Item = ({ c, rootId, isReply }: { c: Comment; rootId: number; isReply?: boolean }) => (
    <div
      id={`comment-${c.id}`}
      className={
        commentClass(isReply) + ' flex items-start gap-2.5' + (c.id === marked ? ' bg-amber-100! ring-2 ring-amber-400 ring-inset' : '')
      }
    >
      <Avatar name={c.full_name} />
      <div className="min-w-0 flex-1">
        <div className="text-xs">
          <strong>{c.full_name}</strong> <span className="text-mute">{fmtDate(c.created_at)}</span>
        </div>
        <div className="wrap-break-word whitespace-pre-wrap">
          <MentionText text={c.body} people={people} />
        </div>
        <button className={textButtonClass + ' text-xs touch:min-h-11'} onClick={() => setReplyTo({ id: rootId, name: c.full_name })}>
          {tx('Trả lời')}
        </button>
      </div>
    </div>
  );

  return (
    <Modal title={tx('Bình luận — {line}', { line: line.line_code })} onClose={onClose} wide>
      <div className="mb-3 max-h-90 overflow-auto">
        {tree.length === 0 && <p className="py-4 text-center text-mute">{tx('Chưa có bình luận')}</p>}
        {tree.map((c) => (
          <div key={c.id}>
            <Item c={c} rootId={c.id} />
            {c.replies.map((r) => (
              <Item key={r.id} c={r} rootId={c.id} isReply />
            ))}
          </div>
        ))}
      </div>
      {replyTo && (
        <div className="mb-1 text-xs">
          {tx('Trả lời')} <strong>@{replyTo.name}</strong>{' '}
          <button className={textButtonClass + ' ml-1 text-xs'} onClick={() => setReplyTo(null)}>
            {tx('Hủy')}
          </button>
        </div>
      )}
      <MentionInput
        value={text}
        onChange={setText}
        onSubmit={send}
        people={people.filter((p) => p.id !== user.id)}
        placeholder={tx('Viết bình luận… (gõ @ để nhắc tên)')}
      />
      <ErrorMsg error={error} />
      <ModalFooter>
        <button disabled={!canSend} onClick={send}>
          {replyTo ? tx('Gửi trả lời') : tx('Gửi bình luận')}
        </button>
      </ModalFooter>
    </Modal>
  );
}

// --- Sửa dòng ------------------------------------------------------------------------
interface LineDraft {
  material_name: string;
  material_spec: string | null;
  material_grade: string | null;
  supplier_name: string | null;
  purchase_qty: number;
  contract_qty: number;
  unit_price: number;
  contract_date: string | null;
  lead_time_days: number | null;
  status: LineStatus;
}

function LineForm({ line, onClose, onDone }: { line: PoLine; onClose: () => void; onDone: () => void }) {
  const { tx } = useI18n();
  const [f, setF] = useState<LineDraft>(line);
  const { error, busy, run } = useAction();
  const set =
    <K extends keyof LineDraft>(k: K) =>
    (v: LineDraft[K]) =>
      setF({ ...f, [k]: v });
  const locked = ['half_delivery', 'delivered'].includes(line.status);
  const fromBom = !!line.bom_item_id; // dòng sinh từ BOM có vật tư riêng nên sửa được tên, quy cách, chất liệu

  const save = () =>
    run(async () => {
      const body: Record<string, unknown> = {
        purchase_qty: f.purchase_qty,
        contract_qty: f.contract_qty,
        unit_price: f.unit_price,
        contract_date: f.contract_date,
        lead_time_days: f.lead_time_days,
      };
      if (f.supplier_name !== line.supplier_name) body.supplier_name = f.supplier_name;
      if (fromBom) {
        for (const k of ['material_name', 'material_spec', 'material_grade'] as const) if (f[k] !== line[k]) body[k] = f[k];
      }
      if (!locked && f.status !== line.status) body.status = f.status;
      await patch(`/lines/${line.id}`, body);
      onDone();
    });

  return (
    <Modal title={tx('Sửa {line}', { line: line.line_code })} onClose={onClose} wide>
      <div className={formGridClass}>
        {fromBom && (
          <>
            <Field label={tx('Tên')}>
              <input value={f.material_name} onChange={(e) => set('material_name')(e.target.value)} />
            </Field>
            <Field label={tx('Quy cách')}>
              <input value={f.material_spec ?? ''} onChange={(e) => set('material_spec')(e.target.value)} />
            </Field>
            <Field label={tx('Chất liệu')}>
              <input value={f.material_grade ?? ''} onChange={(e) => set('material_grade')(e.target.value)} />
            </Field>
          </>
        )}
        <Field label={tx('Nhà cung cấp')}>
          <input value={f.supplier_name ?? ''} maxLength={200} onChange={(e) => set('supplier_name')(e.target.value)} />
        </Field>
        <Field label={tx('Số mua')}>
          <Num value={f.purchase_qty} onChange={(v) => set('purchase_qty')(v ?? 0)} />
        </Field>
        <Field label={tx('Số theo hợp đồng')}>
          <Num value={f.contract_qty} onChange={(v) => set('contract_qty')(v ?? 0)} />
        </Field>
        <Field label={tx('Đơn giá')}>
          <Num step="0.0001" value={f.unit_price} onChange={(v) => set('unit_price')(v ?? 0)} />
        </Field>
        <Field label={tx('Ngày phát hợp đồng')}>
          <input type="date" value={f.contract_date ?? ''} onChange={(e) => set('contract_date')(e.target.value || null)} />
        </Field>
        <Field label={tx('Chu kỳ sản xuất (ngày)')}>
          <Num value={f.lead_time_days} onChange={set('lead_time_days')} />
        </Field>
        <Field label={tx('Trạng thái')}>
          {/* Đủ 6 trạng thái; Giao một phần và Đã giao đủ chỉ hệ thống đặt theo số đã nhận nên không chọn tay được */}
          <select value={f.status} disabled={locked} onChange={(e) => set('status')(e.target.value as LineStatus)}>
            {STATUSES.map((s) => {
              const auto = !MANUAL_STATUSES.includes(s);
              return (
                <option key={s} value={s} disabled={auto}>
                  {tx(STATUS_LABEL[s])}
                  {auto && tx(' (tự động khi nhập kho)')}
                </option>
              );
            })}
          </select>
          {locked && <span>{tx('Dòng đã có hàng nhận, hệ thống tự đặt trạng thái theo số đã nhận')}</span>}
        </Field>
      </div>
      <ErrorMsg error={error} />
      <ModalFooter>
        <button disabled={busy || (fromBom && !f.material_name.trim())} onClick={save}>
          {tx('Lưu')}
        </button>
      </ModalFooter>
    </Modal>
  );
}

export default function PoDetail() {
  const { id = '' } = useParams();
  const { lang, tx } = useI18n();
  const [po, setPo] = useState<Po | null>(null);
  const [summary, setSummary] = useState<PoSummary | null>(null);
  const [lines, setLines] = useState<PoLine[]>([]);
  const [filter, setFilter] = useState<LineFilter>(NO_FILTER);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<PoLine | null>(null);
  const [commenting, setCommenting] = useState<PoLine | null>(null);
  const [focusComment, setFocusComment] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [params, setParams] = useSearchParams();
  const [highlight, setHighlight] = useState<number | null>(null);
  const [mode, setMode] = useState<'list' | 'gantt' | 'sheet'>('list');
  const [editingWarning, setEditingWarning] = useState(false);
  const [confirmDialog, confirm] = useConfirm();
  // Bảng tính: thay đổi chưa lưu (id dòng → trường), giữ ở trang để đổi cách xem không mất
  const [sheetChanges, setSheetChanges] = useState<SheetChanges>({});
  const [sheetSaving, setSheetSaving] = useState(false);
  const sheetPending = Object.keys(sheetChanges).length > 0;
  // Còn thay đổi chưa lưu thì trình duyệt hỏi lại khi đóng thẻ hoặc tải lại trang
  useEffect(() => {
    if (!sheetPending) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [sheetPending]);

  // Máy chủ chỉ tìm theo từ khóa; lọc trạng thái, quá hạn, Key Focus làm trên trình duyệt để chọn được nhiều điều kiện cùng lúc
  const loadLines = () => {
    const qs = new URLSearchParams();
    if (search) qs.set('q', search);
    return get<PoLine[]>(`/pos/${id}/lines?${qs}`)
      .then(setLines)
      .catch((e) => setError(errorText(e)));
  };
  const loadAll = () => {
    get<Po>(`/pos/${id}`)
      .then(setPo)
      .catch((e) => setError(errorText(e)));
    get<PoSummary>(`/pos/${id}/summary`)
      .then(setSummary)
      .catch(() => {});
    void loadLines();
  };
  useEffect(() => {
    loadAll();
  }, [id]);
  useEffect(() => {
    void loadLines();
  }, [search]);
  /* Có bình luận mới: chỉ cập nhật số bình luận, không thay dữ liệu khác của dòng đang xem hay đang sửa. */
  useServerEvents((e) => {
    if (e.type !== 'sync' && !(e.type === 'comments' && e.po === Number(id))) return;
    void get<PoLine[]>(`/pos/${id}/lines`)
      .then((all) => {
        const counts = new Map(all.map((l) => [l.id, l.comment_count]));
        setLines((current) => {
          const stale = (l: PoLine) => counts.has(l.id) && counts.get(l.id) !== l.comment_count;
          return current.some(stale) ? current.map((l) => (stale(l) ? { ...l, comment_count: counts.get(l.id)! } : l)) : current;
        });
      })
      .catch(() => {});
  });

  /* Mở từ thông báo: ?line=<id> làm nổi dòng đó, thêm &comments=1 thì mở luôn bình luận. */
  const targetLine = params.get('line');
  useEffect(() => {
    if (!targetLine) return;
    let alive = true;
    // Tải không kèm bộ lọc để chắc chắn tìm thấy dòng
    get<PoLine[]>(`/pos/${id}/lines`)
      .then((all) => {
        if (!alive) return;
        const line = all.find((l) => String(l.id) === targetLine);
        setFilter(NO_FILTER);
        setSearch('');
        setHighlight(line?.id ?? null);
        if (!params.get('comments')) setMode('list'); // làm nổi dòng ở bảng danh sách
        if (line && params.get('comments')) {
          setFocusComment(Number(params.get('comment')) || null);
          setCommenting(line);
        }
        setParams({}, { replace: true }); // để bấm lại cùng thông báo vẫn mở được
      })
      .catch((e) => setError(errorText(e)));
    return () => {
      alive = false;
    };
  }, [id, targetLine]);

  const visible = lines.filter((l) => passes(l, filter));
  const filtered = filter.statuses.length > 0 || filter.overdue || filter.dueSoon || filter.keyFocus;
  const shown = highlight !== null && visible.some((l) => l.id === highlight);
  useEffect(() => {
    if (!shown) return;
    document.getElementById(`line-${highlight}`)?.scrollIntoView({ block: 'center' });
    const timer = setTimeout(() => setHighlight(null), 4000);
    return () => clearTimeout(timer);
  }, [highlight, shown]);

  const back = { to: '/pos', label: tx('Danh sách PO') };
  if (error && !po)
    return (
      <div>
        <PageHeader back={back} />
        <ErrorMsg error={error} />
      </div>
    );
  if (!po) return <p className="text-mute">{tx('Đang tải…')}</p>;

  /* Bước thanh toán tick hoặc bỏ tick tự do và ghi ngay: đổi trên màn hình trước rồi mới gửi; lỗi thì tải lại dòng từ máy chủ. */
  const togglePayment = async (line: PoLine, key: PaymentFlag) => {
    const value = !line[key];
    setLines((all) => all.map((l) => (l.id === line.id ? { ...l, [key]: value } : l)));
    try {
      await patch(`/lines/${line.id}`, { [key]: value });
    } catch (e) {
      setError(errorText(e));
      void loadLines();
    }
  };
  /* Bảng tính: sửa ô chỉ ghi vào sheetChanges; trở về đúng giá trị của máy chủ thì bỏ khỏi danh sách thay đổi. */
  const changeCells = (targets: PoLine[], field: SheetField, value: SheetValue) => {
    setSheetChanges((all) => {
      const next = { ...all };
      for (const l of targets) {
        const fields = { ...next[l.id] };
        if ((l[field as keyof PoLine] ?? null) === value) delete fields[field];
        else fields[field] = value;
        if (Object.keys(fields).length) next[l.id] = fields;
        else delete next[l.id];
      }
      return next;
    });
  };
  /* Nút Lưu: gửi mọi thay đổi một lượt; máy chủ ghi trong một transaction nên lỗi thì không dòng nào đổi và thay đổi vẫn giữ để sửa. */
  const saveSheet = async () => {
    setSheetSaving(true);
    setError('');
    try {
      await patch(`/pos/${id}/lines`, {
        changes: Object.entries(sheetChanges).map(([lineId, fields]) => ({ id: Number(lineId), ...fields })),
      });
      setSheetChanges({});
      await loadLines();
      get<PoSummary>(`/pos/${id}/summary`)
        .then(setSummary)
        .catch(() => {});
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSheetSaving(false);
    }
  };
  const discardSheet = async () => {
    if (await confirm({ title: tx('Hủy thay đổi'), message: tx('Bỏ mọi thay đổi chưa lưu trong bảng tính?'), okText: tx('Hủy thay đổi') }))
      setSheetChanges({});
  };
  /* Key Focus: bật/tắt ngay trên màn hình rồi mới gửi. */
  const toggleKeyFocus = async (line: PoLine) => {
    const value = !line.is_key_focus;
    setLines((all) => all.map((l) => (l.id === line.id ? { ...l, is_key_focus: value } : l)));
    try {
      await patch(`/lines/${line.id}`, { is_key_focus: value });
    } catch (e) {
      setError(errorText(e));
      void loadLines();
    }
  };

  return (
    <div>
      <PageHeader
        back={back}
        subtitle={<Overview po={po} />}
        actions={
          <Link
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-brand px-4 font-medium text-white transition-colors hover:bg-brand-strong hover:no-underline touch:min-h-11"
            to={`/pos/${po.id}/bom`}
          >
            <Icon name="layers" />
            {tx('Mở BOM')}
          </Link>
        }
      />
      <Cards s={summary} filter={filter} onFilter={setFilter} onEditWarning={() => setEditingWarning(true)} />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusMenu
            value={filter.statuses}
            counts={summary?.by_status ?? null}
            onChange={(statuses) => setFilter({ ...filter, statuses })}
          />
          <button
            className={chipClass(filter.overdue) + ' gap-1 phone:min-w-11'}
            aria-pressed={filter.overdue}
            onClick={() => setFilter({ ...filter, overdue: !filter.overdue })}
          >
            <Icon name="alert" size={14} />
            <span className="phone:sr-only">{tx('Quá hạn')}</span>
            {summary && <span className="tabular-nums opacity-70">{summary.overdue_count}</span>}
          </button>
          <button
            className={chipClass(filter.dueSoon) + ' gap-1 phone:min-w-11'}
            aria-pressed={filter.dueSoon}
            onClick={() => setFilter({ ...filter, dueSoon: !filter.dueSoon })}
          >
            <Icon name="clock" size={14} />
            <span className="phone:sr-only">{tx('Sắp đến hạn')}</span>
            {summary && <span className="tabular-nums opacity-70">{summary.due_soon_count}</span>}
          </button>
          <button
            className={chipClass(filter.keyFocus) + ' gap-1 phone:min-w-11'}
            aria-pressed={filter.keyFocus}
            onClick={() => setFilter({ ...filter, keyFocus: !filter.keyFocus })}
          >
            <Icon name="star" size={14} filled={filter.keyFocus} />
            <span className="phone:sr-only">Key Focus</span>
          </button>
          {filtered && (
            <button className={linkButtonClass + ' text-[13px] touch:min-h-11'} onClick={() => setFilter(NO_FILTER)}>
              <Icon name="close" size={14} />
              {tx('Xóa lọc · {a}/{b} dòng', { a: visible.length, b: lines.length })}
            </button>
          )}
        </div>
        {/* Điện thoại: đổi cách xem và tìm kiếm nằm một hàng phía trên các nút lọc */}
        <div className="flex flex-wrap items-center gap-2 phone:order-first phone:w-full phone:flex-nowrap">
          <div className={segmentGroupClass} role="group" aria-label={tx('Cách xem')}>
            {(
              [
                ['list', tx('Danh sách')],
                ['gantt', 'Gantt'],
                ['sheet', tx('Bảng tính')],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                aria-pressed={mode === k}
                aria-label={label}
                title={label}
                onClick={() => setMode(k)}
                className={segmentClass(mode === k) + ' px-2.5! touch:min-h-10'}
              >
                <Icon name={k} size={17} />
              </button>
            ))}
          </div>
          <SearchInput
            className="w-64 phone:w-auto phone:flex-1"
            placeholder={tx('Tìm mã dòng, mã vật tư, tên…')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>
      <ErrorMsg error={error} />
      {mode === 'sheet' ? (
        <Suspense fallback={<p className="py-10 text-center text-mute">{tx('Đang tải…')}</p>}>
          <LineSheet
            lines={visible}
            changes={sheetChanges}
            onChange={changeCells}
            onSaveAll={() => void saveSheet()}
            onDiscard={() => void discardSheet()}
            saving={sheetSaving}
            onTogglePayment={togglePayment}
            emptyText={filtered || search ? tx('Không có dòng khớp bộ lọc') : tx('Không có dòng nào')}
          />
        </Suspense>
      ) : mode === 'gantt' ? (
        <Suspense fallback={<p className="py-10 text-center text-mute">{tx('Đang tải…')}</p>}>
          <Gantt
            key={po.id}
            poId={po.id}
            lines={visible}
            onOpenComments={(line, focusId) => {
              setFocusComment(focusId);
              setCommenting(line);
            }}
          />
        </Suspense>
      ) : (
        <TableCard>
          <table>
            <thead>
              <tr>
                <th>{tx('Mã dòng')}</th>
                <th>{tx('Vật tư / Nhà cung cấp')}</th>
                <th>{tx('Đã nhận / HĐ')}</th>
                <th className="text-right!">{tx('Đơn giá')}</th>
                <th>{tx('Lịch giao')}</th>
                <th>{tx('Trạng thái')}</th>
                <th>{tx('Thanh toán')}</th>
                <th>
                  <span className="sr-only">{tx('Thao tác')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((l) => {
                const spec = [l.material_spec, l.material_grade].filter(Boolean).join(' · ');
                const source = [l.supplier_name, pickName(lang, l.category_names)].filter(Boolean).join(' · ');
                return (
                  <tr
                    key={l.id}
                    id={`line-${l.id}`}
                    className={l.id === highlight ? 'bg-amber-100' : l.is_overdue ? 'bg-red-50' : l.is_due_soon ? 'bg-amber-50' : ''}
                    {...rowClick(() => setEditing(l))}
                  >
                    <td className="whitespace-nowrap">
                      <div className="font-semibold">{l.line_code}</div>
                      {l.material_code !== l.line_code && <div className="text-xs text-mute">{l.material_code}</div>}
                    </td>
                    <td className="min-w-40" data-label={tx('Vật tư')}>
                      <div>
                        <div>{l.material_name}</div>
                        {spec && <div className="text-xs text-mute">{spec}</div>}
                        {source && <div className="text-xs text-body">{source}</div>}
                      </div>
                    </td>
                    <td data-label={tx('Đã nhận / HĐ')}>
                      <div className="w-28">
                        <div className="mb-1 tabular-nums">
                          <strong>{l.received_qty}</strong> / {l.contract_qty} <span className="text-xs text-mute">{l.unit}</span>
                        </div>
                        <Progress
                          value={l.received_qty}
                          max={l.contract_qty}
                          label={tx('Đã nhận của dòng {line}', { line: l.line_code })}
                        />
                        <Meta icon="cart" label={tx('Số mua')} className="mt-1 text-xs text-mute tabular-nums">
                          {l.purchase_qty}
                        </Meta>
                      </div>
                    </td>
                    <td className="text-right whitespace-nowrap tabular-nums" data-label={tx('Đơn giá')}>
                      <div>
                        <div>{fmtPrice(l.unit_price)}</div>
                        <Meta icon="money" label={tx('Thành tiền')} className="text-xs text-mute">
                          {fmtMoney(l.total_amount)}
                        </Meta>
                      </div>
                    </td>
                    <td className="whitespace-nowrap" data-label={tx('Lịch giao')}>
                      <div>
                        <Meta
                          icon={l.is_overdue ? 'alert' : l.is_due_soon ? 'clock' : 'truck'}
                          label={
                            l.is_overdue
                              ? tx('Quá hạn · Ngày giao dự kiến')
                              : l.is_due_soon
                                ? tx('Sắp đến hạn · Ngày giao dự kiến')
                                : tx('Ngày giao dự kiến')
                          }
                          className={l.is_overdue ? 'font-semibold text-danger' : l.is_due_soon ? 'font-semibold text-amber-800' : ''}
                        >
                          {fmtDay(l.expected_date)}
                        </Meta>
                        <div className="flex items-center gap-2 text-xs text-mute">
                          <Meta icon="calendar" label={tx('Ngày phát hợp đồng')}>
                            {fmtDay(l.contract_date)}
                          </Meta>
                          {l.lead_time_days !== null && (
                            <Meta icon="clock" label={tx('Chu kỳ sản xuất (ngày)')}>
                              {tx('{n} ngày', { n: l.lead_time_days })}
                            </Meta>
                          )}
                        </div>
                      </div>
                    </td>
                    <td data-label={tx('Trạng thái')}>
                      <span className={statusClass(l.status)}>{tx(STATUS_LABEL[l.status])}</span>
                    </td>
                    <td data-no-row-click data-label={tx('Thanh toán')} className="cursor-default">
                      <PaymentSteps line={l} onToggle={(k) => void togglePayment(l, k)} />
                    </td>
                    <td data-no-row-click className="cursor-default">
                      <div className="flex items-center justify-end gap-0.5 phone:w-full">
                        <button
                          className={rowIconClass + (l.is_key_focus ? ' text-amber-500 hover:text-amber-600' : ' text-mute')}
                          aria-pressed={l.is_key_focus}
                          title={l.is_key_focus ? tx('Bỏ Key Focus') : tx('Đánh dấu Key Focus')}
                          aria-label={tx('Key Focus của dòng {line}', { line: l.line_code })}
                          onClick={() => void toggleKeyFocus(l)}
                        >
                          <Icon name="star" filled={l.is_key_focus} />
                        </button>
                        <button
                          className={linkButtonClass + ' gap-1 px-2 touch:min-h-11'}
                          title={tx('Bình luận')}
                          aria-label={tx('Bình luận của dòng {line}: {n}', { line: l.line_code, n: l.comment_count })}
                          onClick={() => {
                            setFocusComment(null);
                            setCommenting(l);
                          }}
                        >
                          <Icon name="chat" />
                          {l.comment_count}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {visible.length === 0 && (
                <EmptyRow cols={8}>{filtered || search ? tx('Không có dòng khớp bộ lọc') : tx('Không có dòng nào')}</EmptyRow>
              )}
            </tbody>
          </table>
        </TableCard>
      )}
      {confirmDialog}
      {editingWarning && (
        <DueWarningModal
          po={po}
          onClose={() => setEditingWarning(false)}
          onSaved={() => {
            setEditingWarning(false);
            loadAll();
          }}
        />
      )}
      {editing && (
        <LineForm
          line={editing}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            loadAll();
          }}
        />
      )}
      {commenting && (
        <Comments key={commenting.id} line={commenting} focusId={focusComment} onClose={() => setCommenting(null)} onChanged={loadLines} />
      )}
    </div>
  );
}
