import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { get, post, put, patch, errorText, toggleItem, fmtDay } from '../api';
import type { Po, PoRow, User } from '../types';
import { useAuth } from '../auth';
import { msg, useI18n } from '../i18n';
import { Icon } from '../icons';
import {
  Badge,
  Check,
  EmptyRow,
  ErrorMsg,
  Field,
  Modal,
  ModalFooter,
  Pagination,
  Person,
  Progress,
  SearchInput,
  StatCard,
  StatGrid,
  TableCard,
  useAction,
  useConfirm,
  usePaged,
  chipClass,
  rowClick,
  rowIconClass,
  rowLinkClass,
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
    if (
      removed.length &&
      !(await confirm({
        title: tx('Bỏ người phụ trách?'),
        danger: true,
        okText: tx('Bỏ và lưu'),
        message: tx('{names} sẽ mất quyền xem PO {po} ngay lập tức.', {
          names: removed.map((a) => a.full_name).join(', '),
          po: po.po_number,
        }),
      }))
    )
      return;
    void run(async () => {
      await put(`/pos/${po.id}/assignments`, { user_ids: ids });
      onDone();
    });
  };
  return (
    <Modal title={tx('Giao PO {po}', { po: po.po_number })} onClose={onClose}>
      {buyers.length === 0 && <p className="text-mute">{tx('Chưa có người mua hàng đang hoạt động. Tạo ở Quản trị → Người dùng.')}</p>}
      {buyers.map((b) => (
        <Check
          key={b.id}
          checked={ids.includes(b.id)}
          onChange={() => setIds(toggleItem(ids, b.id))}
          label={
            <>
              {b.full_name} <span className="text-mute">({b.username})</span>
            </>
          }
        />
      ))}
      <p className="mt-2 text-xs text-mute">{tx('Người bị bỏ chọn sẽ mất quyền xem PO này ngay lập tức.')}</p>
      <ErrorMsg error={error} />
      <ModalFooter>
        <button disabled={busy} onClick={() => void save()}>
          {tx('Lưu')}
        </button>
      </ModalFooter>
      {confirmDialog}
    </Modal>
  );
}

function CreateModal({ buyers, isAdmin, onClose, onDone }: { buyers: User[]; isAdmin: boolean; onClose: () => void; onDone: () => void }) {
  const { tx } = useI18n();
  const [f, setF] = useState<{ po_number: string; customer: string; note: string; assignee_ids: number[] }>({
    po_number: '',
    customer: '',
    note: '',
    assignee_ids: [],
  });
  const { error, busy, run } = useAction();
  const save = () =>
    run(async () => {
      await post('/pos', f);
      onDone();
    });
  return (
    <Modal title={tx('Tạo PO')} onClose={onClose}>
      <Field label={tx('Mã PO')}>
        <input value={f.po_number} onChange={(e) => setF({ ...f, po_number: e.target.value })} />
      </Field>
      <Field label={tx('Khách hàng')}>
        <input value={f.customer} onChange={(e) => setF({ ...f, customer: e.target.value })} />
      </Field>
      <Field label={tx('Ghi chú')}>
        <input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
      </Field>
      {isAdmin ? (
        <fieldset className="my-2.5">
          <legend className="text-xs font-medium text-body">{tx('Giao cho')}</legend>
          {buyers.map((b) => (
            <Check
              key={b.id}
              label={b.full_name}
              checked={f.assignee_ids.includes(b.id)}
              onChange={() => setF({ ...f, assignee_ids: toggleItem(f.assignee_ids, b.id) })}
            />
          ))}
        </fieldset>
      ) : (
        <p className="text-xs text-mute">{tx('PO bạn tạo sẽ tự động được giao cho bạn.')}</p>
      )}
      <ErrorMsg error={error} />
      <ModalFooter>
        <button disabled={busy || !f.po_number} onClick={save}>
          {tx('Tạo')}
        </button>
      </ModalFooter>
    </Modal>
  );
}

const STATUS_FILTERS = [
  ['', msg('Tất cả')],
  ['open', msg('Đang mở')],
  ['closed', msg('Đã đóng')],
] as const;

/** Số liệu trên toàn bộ PO khớp bộ lọc (máy chủ tính, không phụ thuộc số PO đã tải). */
interface PoStats {
  po_count: number;
  open_count: number;
  open_line_count: number;
  open_delivered_count: number;
  unassigned_count: number;
  line_count: number;
  overdue_count: number;
  due_soon_count: number;
  stage_late_po_count: number;
}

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
  const list = usePaged<PoRow>(`/pos?${query}`, version); // mới tạo xếp trước (máy chủ sắp theo ngày tạo)
  useEffect(() => {
    let alive = true;
    get<PoStats>(`/pos/stats?${query}`)
      .then((s) => {
        if (alive) setStats(s);
      })
      .catch((e) => {
        if (alive) setStatsError(errorText(e));
      });
    return () => {
      alive = false;
    };
  }, [query, version]);
  useEffect(() => {
    if (isAdmin) void loadBuyers().then(setBuyers);
  }, [isAdmin]);

  const [confirmDialog, confirm] = useConfirm();
  const [actionError, setActionError] = useState('');
  /* Đóng hoặc mở lại PO ngay trên bảng. Đóng thì hỏi lại trước; PO đã đóng không sửa được BOM. */
  const toggleClosed = async (po: PoRow) => {
    const closing = po.status === 'open';
    if (
      closing &&
      !(await confirm({
        title: tx('Đóng PO {po}?', { po: po.po_number }),
        message: tx('PO đã đóng thì không sửa được BOM. Có thể mở lại sau.'),
        okText: tx('Đóng PO'),
        danger: true,
      }))
    )
      return;
    try {
      await patch(`/pos/${po.id}`, { status: closing ? 'closed' : 'open' });
      setActionError('');
      setVersion((v) => v + 1);
    } catch (e) {
      setActionError(errorText(e));
    }
  };

  const done = () => {
    if (creating) list.goTo(1); // PO vừa tạo nằm ở trang đầu
    setAssigning(null);
    setCreating(false);
    setVersion((v) => v + 1);
  };
  const pos = list.items;

  return (
    <div>
      {stats && (
        <StatGrid>
          <StatCard label={tx('PO đang mở')} value={stats.open_count} icon="purchase" tone="teal" />
          <StatCard
            label={tx('Dòng đã giao đủ')}
            value={`${stats.open_delivered_count}/${stats.open_line_count}`}
            icon="truck"
            tone="sky"
          />
          <StatCard label={tx('Dòng sắp đến hạn')} value={stats.due_soon_count} icon="clock" tone="amber" />
          <StatCard
            label={tx('PO làm mẫu trễ')}
            value={stats.stage_late_po_count}
            icon="alert"
            tone="coral"
            alert={stats.stage_late_po_count > 0}
          />
        </StatGrid>
      )}
      <ErrorMsg error={actionError || list.error || statsError} />
      <TableCard
        footer={<Pagination {...list.pager} />}
        toolbar={
          <>
            <SearchInput
              className="w-72 phone:w-auto phone:flex-1"
              placeholder={tx('Tìm mã PO, khách hàng…')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {/* Điện thoại: ô tìm và nút tạo ở hàng trên, bộ lọc xuống hàng dưới */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 phone:order-last phone:w-full">
              <div className="flex flex-wrap gap-1.5">
                {STATUS_FILTERS.map(([k, label]) => (
                  <button key={k} className={chipClass(status === k)} aria-pressed={status === k} onClick={() => setStatus(k)}>
                    {tx(label)}
                  </button>
                ))}
              </div>
              {isAdmin && <Check label={tx('Chưa giao')} checked={unassigned} onChange={setUnassigned} />}
            </div>
            <button className="ml-auto" onClick={() => setCreating(true)}>
              <Icon name="plus" />
              {tx('Tạo')}
            </button>
          </>
        }
      >
        <table>
          <thead>
            <tr>
              <th>{tx('Mã PO')}</th>
              <th>{tx('Khách hàng')}</th>
              <th>{tx('Trạng thái')}</th>
              <th>{tx('Giao hàng')}</th>
              <th>{tx('Sắp đến hạn')}</th>
              <th>{tx('Người phụ trách')}</th>
              <th>{tx('Ngày tạo')}</th>
              <th>
                <span className="sr-only">{tx('Thao tác')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {pos.map((p) => (
              <tr key={p.id} {...rowClick(() => nav(`/pos/${p.id}`), `/pos/${p.id}`)}>
                <td>
                  <Link to={`/pos/${p.id}`} className="font-semibold hover:no-underline">
                    {p.po_number}
                  </Link>
                  {p.note && (
                    <div className="max-w-56 truncate text-xs text-mute" title={p.note}>
                      {p.note}
                    </div>
                  )}
                </td>
                <td data-label={tx('Khách hàng')}>{p.customer || <span className="text-mute">—</span>}</td>
                <td data-label={tx('Trạng thái')}>
                  <Badge tone={p.status === 'open' ? 'info' : 'neutral'}>{p.status === 'open' ? tx('Đang mở') : tx('Đã đóng')}</Badge>
                </td>
                <td data-label={tx('Giao hàng')}>
                  <div className="w-32 phone:w-auto">
                    <div className="mb-1 text-xs text-mute tabular-nums phone:mb-0">
                      {tx('{a}/{b} dòng', { a: p.delivered_count, b: p.line_count })}
                    </div>
                    {/* Điện thoại chỉ ghi số dòng */}
                    <div className="phone:hidden">
                      <Progress value={p.delivered_count} max={p.line_count} label={tx('Giao hàng PO {po}', { po: p.po_number })} />
                    </div>
                  </div>
                </td>
                <td data-label={tx('Sắp đến hạn')}>
                  {p.due_soon_count > 0 ? (
                    <Badge tone="warn">{tx('{n} dòng', { n: p.due_soon_count })}</Badge>
                  ) : (
                    <Badge>{tx('Chưa có')}</Badge>
                  )}
                </td>
                <td data-label={tx('Người phụ trách')}>
                  {p.assignees.length ? (
                    <div className="flex flex-col items-start gap-1 phone:items-end">
                      {p.assignees.map((a) => (
                        <Person key={a.id} name={a.full_name} />
                      ))}
                    </div>
                  ) : (
                    <Badge tone="accent">{tx('Chưa giao')}</Badge>
                  )}
                </td>
                <td data-label={tx('Ngày tạo')} className="whitespace-nowrap text-mute">
                  {fmtDay(p.created_at)}
                </td>
                <td>
                  <div className="flex items-center justify-end gap-1">
                    <Link to={`/pos/${p.id}/bom`} className={rowLinkClass}>
                      <Icon name="layers" />
                      BOM
                    </Link>
                    {isAdmin && (
                      <button
                        className={rowIconClass}
                        title={tx('Giao việc')}
                        aria-label={tx('Giao việc PO {po}', { po: p.po_number })}
                        onClick={() => setAssigning(p)}
                      >
                        <Icon name="users" />
                      </button>
                    )}
                    <button
                      className={rowIconClass}
                      title={p.status === 'open' ? tx('Đóng PO') : tx('Mở lại PO')}
                      aria-label={p.status === 'open' ? tx('Đóng PO {po}', { po: p.po_number }) : tx('Mở lại PO {po}', { po: p.po_number })}
                      onClick={() => void toggleClosed(p)}
                    >
                      <Icon name={p.status === 'open' ? 'lock' : 'unlock'} />
                    </button>
                    <Icon name="next" size={16} className="text-mute phone:hidden" />
                  </div>
                </td>
              </tr>
            ))}
            {list.loaded && pos.length === 0 && (
              <EmptyRow cols={8}>
                {search || status || unassigned
                  ? tx('Không có PO khớp bộ lọc')
                  : isAdmin
                    ? tx('Chưa có PO')
                    : tx('Bạn chưa được giao PO nào')}
              </EmptyRow>
            )}
          </tbody>
        </table>
      </TableCard>
      {confirmDialog}
      {assigning && <AssignModal po={assigning} buyers={buyers} onClose={() => setAssigning(null)} onDone={done} />}
      {creating && <CreateModal buyers={buyers} isAdmin={isAdmin} onClose={() => setCreating(false)} onDone={done} />}
    </div>
  );
}
