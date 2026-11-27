import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { get, post, put, errorText, toggleItem, fmtDay } from '../api';
import type { Po, PoRow, User } from '../types';
import { useAuth } from '../auth';
import { msg, useI18n } from '../i18n';
import { Icon } from '../icons';
import {
  Badge, Check, EmptyRow, ErrorMsg, Field, Modal, ModalFooter, MoreRows, Person, Progress, SearchInput, StatCard, StatGrid,
  TableCard, useAction, useConfirm, usePaged, chipClass, linkButtonClass, rowClick, rowIconClass, rowLinkClass,
} from '../ui';

/** Người mua hàng đang hoạt động (được giao PO). Chỉ Admin gọi được. */
export const loadBuyers = () => get<User[]>('/users').then((u) => u.filter((x) => x.role === 'purchaser' && x.is_active));

export function AssignModal({ po, buyers, onClose, onDone }: { po: Po; buyers: User[]; onClose: () => void; onDone: () => void }) {
  const { tx } = useI18n();
  const [ids, setIds] = useState(po.assignees.map((a) => a.id));
  const { error, busy, run } = useAction();
  const [confirmDialog, confirm] = useConfirm();
  const save = async () => {
    // Bỏ người đang phụ trách thì họ mất quyền xem PO ngay: hỏi lại trước
    const removed = po.assignees.filter((a) => !ids.includes(a.id));
    if (removed.length && !(await confirm({
      title: tx('Bỏ người phụ trách?'), danger: true, okText: tx('Bỏ và lưu'),
      message: tx('{names} sẽ mất quyền xem PO {po} ngay lập tức.', { names: removed.map((a) => a.full_name).join(', '), po: po.po_number }),
    }))) return;
    void run(async () => { await put(`/pos/${po.id}/assignments`, { user_ids: ids }); onDone(); });
  };
  return (
    <Modal title={tx('Giao PO {po}', { po: po.po_number })} onClose={onClose}>
      {buyers.length === 0 && <p className="text-mute">{tx('Chưa có người mua hàng đang hoạt động. Tạo ở Quản trị → Người dùng.')}</p>}
      {buyers.map((b) => (
        <Check key={b.id} checked={ids.includes(b.id)} onChange={() => setIds(toggleItem(ids, b.id))}
          label={<>{b.full_name} <span className="text-mute">({b.username})</span></>} />
      ))}
      <p className="mt-2 text-xs text-mute">{tx('Người bị bỏ chọn sẽ mất quyền xem PO này ngay lập tức.')}</p>
      <ErrorMsg error={error} />
      <ModalFooter><button disabled={busy} onClick={() => void save()}>{tx('Lưu')}</button></ModalFooter>
      {confirmDialog}
    </Modal>
  );
}

function CreateModal({ buyers, isAdmin, onClose, onDone }: { buyers: User[]; isAdmin: boolean; onClose: () => void; onDone: () => void }) {
  const { tx } = useI18n();
  const [f, setF] = useState<{ po_number: string; customer: string; note: string; assignee_ids: number[] }>({ po_number: '', customer: '', note: '', assignee_ids: [] });
  const { error, busy, run } = useAction();
  const save = () => run(async () => { await post('/pos', f); onDone(); });
  return (
    <Modal title={tx('Tạo PO')} onClose={onClose}>
      <Field label={tx('Mã PO')}><input value={f.po_number} onChange={(e) => setF({ ...f, po_number: e.target.value })} /></Field>
      <Field label={tx('Khách hàng')}><input value={f.customer} onChange={(e) => setF({ ...f, customer: e.target.value })} /></Field>
      <Field label={tx('Ghi chú')}><input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      {isAdmin ? (
        <fieldset className="my-2.5">
          <legend className="text-xs font-medium text-body">{tx('Giao cho')}</legend>
          {buyers.map((b) => (
            <Check key={b.id} label={b.full_name} checked={f.assignee_ids.includes(b.id)}
              onChange={() => setF({ ...f, assignee_ids: toggleItem(f.assignee_ids, b.id) })} />
          ))}
        </fieldset>
      ) : <p className="text-xs text-mute">{tx('PO bạn tạo sẽ tự động được giao cho bạn.')}</p>}
      <ErrorMsg error={error} />
      <ModalFooter><button disabled={busy || !f.po_number} onClick={save}>{tx('Tạo')}</button></ModalFooter>
    </Modal>
  );
}

/** Ngưỡng cảnh báo quá hạn, dùng chung cho mọi PO: số dòng quá hạn của một PO vượt ngưỡng thì thẻ "Quá hạn" ở trang PO
    chuyển đỏ. Chỉ Admin đọc và đổi được (API /settings chỉ mở cho Admin), nên chỉ Admin thấy phần này. */
function ThresholdModal({ value, onClose, onSaved }: { value: string; onClose: () => void; onSaved: (v: string) => void }) {
  const { tx } = useI18n();
  const [text, setText] = useState(value);
  const { error, busy, run } = useAction();
  const valid = text.trim() !== '' && Number.isInteger(Number(text)) && Number(text) >= 0;
  const save = () => run(async () => {
    const v = String(Number(text));
    await put('/settings/overdue_threshold', { value: v });
    onSaved(v);
  });
  const n = valid ? Number(text) : 0;
  const step = (d: number) => setText(String(Math.max(0, n + d)));
  return (
    <Modal title={tx('Ngưỡng cảnh báo quá hạn')} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (valid && text !== value) void save(); }}>
        <p className="text-[13px] text-body">{tx('Một PO có số dòng quá hạn vượt ngưỡng này thì thẻ "Quá hạn" ở trang PO chuyển đỏ. Áp dụng cho mọi PO.')}</p>
        <div className="my-4 flex flex-col items-center gap-2">
          <label htmlFor="overdue-threshold" className="text-xs font-medium text-body">{tx('Số dòng quá hạn tối đa')}</label>
          <div className="inline-flex items-center gap-1 rounded-full border border-line-strong bg-white p-1 shadow-card">
            <button type="button" className={stepButtonClass} aria-label={tx('Giảm')} disabled={!valid || n <= 0} onClick={() => step(-1)}><Icon name="minus" size={16} /></button>
            <input
              id="overdue-threshold" type="number" min={0} step={1} inputMode="numeric" autoFocus value={text} onChange={(e) => setText(e.target.value)}
              className="h-10 w-20 min-w-0 rounded-full border-0 bg-transparent px-1 text-center text-xl font-bold tabular-nums shadow-none [appearance:textfield] focus:ring-2 focus:ring-brand [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            />
            <button type="button" className={stepButtonClass} aria-label={tx('Tăng')} disabled={!valid} onClick={() => step(1)}><Icon name="plus" size={16} /></button>
          </div>
          <span className="text-xs text-mute">{tx('dòng / PO')}</span>
        </div>
        {!valid && text !== '' && <p className="text-center text-xs text-danger">{tx('Nhập số nguyên từ 0 trở lên')}</p>}
        <ErrorMsg error={error} />
        <ModalFooter><button type="submit" disabled={busy || !valid || text === value}>{tx('Lưu')}</button></ModalFooter>
      </form>
    </Modal>
  );
}

/** Nút tròn − / + cạnh ô số. */
const stepButtonClass = 'size-10 shrink-0 rounded-full bg-soft p-0 text-ink hover:bg-brand-soft hover:text-brand-strong disabled:opacity-40';

const STATUS_FILTERS = [['', msg('Tất cả')], ['open', msg('Đang mở')], ['closed', msg('Đã đóng')]] as const;

/** Số liệu trên toàn bộ PO khớp bộ lọc (máy chủ tính, không phụ thuộc số PO đã tải). */
interface PoStats { po_count: number; open_count: number; unassigned_count: number; line_count: number; delivered_count: number; overdue_count: number }

/** Số PO mỗi lần tải. */
const STEP = 100;

export default function PosPage() {
  const { tx } = useI18n();
  const user = useAuth();
  const nav = useNavigate();
  const isAdmin = user.role === 'admin';
  const [buyers, setBuyers] = useState<User[]>([]);
  const [search, setSearch] = useState('');
  const [unassigned, setUnassigned] = useState(false);
  const [status, setStatus] = useState<(typeof STATUS_FILTERS)[number][0]>('');
  const [assigning, setAssigning] = useState<PoRow | null>(null);
  const [creating, setCreating] = useState(false);
  const [version, setVersion] = useState(0);
  const [stats, setStats] = useState<PoStats | null>(null);
  const [statsError, setStatsError] = useState('');

  const query = `q=${encodeURIComponent(search)}${status ? `&status=${status}` : ''}${unassigned ? '&unassigned=1' : ''}`;
  const list = usePaged<PoRow>(`/pos?${query}`, STEP, version);
  useEffect(() => {
    let alive = true;
    get<PoStats>(`/pos/stats?${query}`).then((s) => { if (alive) setStats(s); }).catch((e) => { if (alive) setStatsError(errorText(e)); });
    return () => { alive = false; };
  }, [query, version]);
  useEffect(() => {
    if (isAdmin) void loadBuyers().then(setBuyers);
  }, [isAdmin]);
  const [threshold, setThreshold] = useState<string | null>(null); // chỉ Admin tải được
  const [editingThreshold, setEditingThreshold] = useState(false);
  useEffect(() => {
    if (isAdmin) void get<{ overdue_threshold?: string }>('/settings').then((s) => setThreshold(s.overdue_threshold ?? '7')).catch(() => {});
  }, [isAdmin]);

  const done = () => { setAssigning(null); setCreating(false); setVersion((v) => v + 1); };
  const pos = list.items;

  return (
    <div>
      {stats && (
        <StatGrid>
          <StatCard label={tx('PO đang mở')} value={stats.open_count} icon="purchase" tone="teal"><span className="block text-xs text-mute">{tx('trên {n} PO khớp bộ lọc', { n: stats.po_count })}</span></StatCard>
          <StatCard label={tx('Dòng đã giao đủ')} value={`${stats.delivered_count}/${stats.line_count}`} icon="truck" tone="sky">
            <Progress value={stats.delivered_count} max={stats.line_count} label={tx('Tỷ lệ dòng đã giao đủ')} />
          </StatCard>
          <StatCard label={tx('Dòng quá hạn')} value={stats.overdue_count} alert={stats.overdue_count > 0} icon="clock" tone="coral">
            {isAdmin && threshold !== null && (
              <span className="flex flex-wrap items-center gap-x-1 text-xs text-body" data-overdue-threshold>
                {tx('Ngưỡng cảnh báo: {n} dòng', { n: threshold })}
                <button
                  type="button" className={rowIconClass + ' size-7'}
                  aria-label={tx('Đổi ngưỡng cảnh báo quá hạn')} title={tx('Đổi ngưỡng cảnh báo quá hạn')} onClick={() => setEditingThreshold(true)}
                >
                  <Icon name="edit" size={14} />
                </button>
              </span>
            )}
          </StatCard>
          {!isAdmin && <StatCard label={tx('Tổng dòng vật tư')} value={stats.line_count} icon="layers" tone="amber"><span className="block text-xs text-mute">{tx('cộng trên các PO khớp bộ lọc')}</span></StatCard>}
        </StatGrid>
      )}
      <ErrorMsg error={list.error || statsError} />
      <TableCard cards footer={<MoreRows count={pos.length} hasMore={list.hasMore} busy={list.busy} onMore={list.loadMore} />} toolbar={<>
        <SearchInput className="w-72 max-sm:w-full" placeholder={tx('Tìm mã PO, khách hàng…')} value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="flex flex-wrap gap-1.5">
          {STATUS_FILTERS.map(([k, label]) => <button key={k} className={chipClass(status === k)} aria-pressed={status === k} onClick={() => setStatus(k)}>{tx(label)}</button>)}
        </div>
        {isAdmin && <Check label={tx('Chưa giao')} checked={unassigned} onChange={setUnassigned} />}
        <button className="ml-auto max-sm:w-full" onClick={() => setCreating(true)}><Icon name="plus" />{tx('Tạo PO')}</button>
      </>}>
        <table>
          <thead><tr><th>{tx('Mã PO')}</th><th>{tx('Khách hàng')}</th><th>{tx('Trạng thái')}</th><th>{tx('Giao hàng')}</th><th>{tx('Quá hạn')}</th><th>{tx('Người phụ trách')}</th><th>{tx('Ngày tạo')}</th><th><span className="sr-only">{tx('Thao tác')}</span></th></tr></thead>
          <tbody>
            {pos.map((p) => (
              <tr key={p.id} {...rowClick(() => nav(`/pos/${p.id}`), `/pos/${p.id}`)}>
                <td>
                  <Link to={`/pos/${p.id}`} className="font-semibold hover:no-underline">{p.po_number}</Link>
                  {p.note && <div className="max-w-56 truncate text-xs text-mute" title={p.note}>{p.note}</div>}
                </td>
                <td data-label={tx('Khách hàng')}>{p.customer || <span className="text-mute">—</span>}</td>
                <td data-label={tx('Trạng thái')}><Badge tone={p.status === 'open' ? 'info' : 'neutral'}>{p.status === 'open' ? tx('Đang mở') : tx('Đã đóng')}</Badge></td>
                <td data-label={tx('Giao hàng')}>
                  <div className="w-32">
                    <div className="mb-1 text-xs text-mute tabular-nums">{tx('{a}/{b} dòng', { a: p.delivered_count, b: p.line_count })}</div>
                    <Progress value={p.delivered_count} max={p.line_count} label={tx('Giao hàng PO {po}', { po: p.po_number })} />
                  </div>
                </td>
                <td data-label={tx('Quá hạn')}>{p.overdue_count > 0 ? <Badge tone="danger">{tx('{n} dòng', { n: p.overdue_count })}</Badge> : <span className="text-mute">0</span>}</td>
                <td data-label={tx('Người phụ trách')}>
                  {p.assignees.length
                    ? <div className="flex flex-col items-start gap-1 max-sm:items-end">{p.assignees.map((a) => <Person key={a.id} name={a.full_name} />)}</div>
                    : <Badge tone="warn">{tx('Chưa giao')}</Badge>}
                </td>
                <td data-label={tx('Ngày tạo')} className="whitespace-nowrap text-mute">{fmtDay(p.created_at)}</td>
                <td>
                  <div className="flex items-center justify-end gap-1">
                    <Link to={`/pos/${p.id}/bom`} className={rowLinkClass}><Icon name="layers" />BOM</Link>
                    {isAdmin && <button className={rowIconClass} title={tx('Giao việc')} aria-label={tx('Giao việc PO {po}', { po: p.po_number })} onClick={() => setAssigning(p)}><Icon name="users" /></button>}
                    <Icon name="next" size={16} className="text-mute max-sm:hidden" />
                  </div>
                </td>
              </tr>
            ))}
            {list.loaded && pos.length === 0 && <EmptyRow cols={8}>{search || status || unassigned ? tx('Không có PO khớp bộ lọc') : isAdmin ? tx('Chưa có PO') : tx('Bạn chưa được giao PO nào')}</EmptyRow>}
          </tbody>
        </table>
      </TableCard>
      {assigning && <AssignModal po={assigning} buyers={buyers} onClose={() => setAssigning(null)} onDone={done} />}
      {editingThreshold && threshold !== null && (
        <ThresholdModal value={threshold} onClose={() => setEditingThreshold(false)} onSaved={(v) => { setThreshold(v); setEditingThreshold(false); }} />
      )}
      {creating && <CreateModal buyers={buyers} isAdmin={isAdmin} onClose={() => setCreating(false)} onDone={done} />}
    </div>
  );
}
