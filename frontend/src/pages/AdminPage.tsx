import { useEffect, useState } from 'react';
import { get, post, patch, ROLE_LABEL, fmtDay } from '../api';
import { useAuth } from '../auth';
import CatalogTable from '../CatalogTable';
import type { Role, User } from '../types';
import { msg, useI18n } from '../i18n';
import { Icon } from '../icons';
import {
  Badge,
  EmptyRow,
  ErrorMsg,
  Field,
  Modal,
  ModalFooter,
  Person,
  TableCard,
  Tabs,
  useAction,
  useConfirm,
  linkButtonClass,
  rowIconClass,
} from '../ui';

const ROLES = Object.keys(ROLE_LABEL) as Role[];

function RoleSelect({ value, onChange, label }: { value: Role; onChange: (r: Role) => void; label?: string }) {
  const { tx } = useI18n();
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as Role)}>
      {/* Không cấp được quyền quản trị viên: chỉ hiện mục này ở tài khoản đang là quản trị viên */}
      {ROLES.filter((k) => k !== 'admin' || value === 'admin').map((k) => (
        <option key={k} value={k}>
          {tx(ROLE_LABEL[k])}
        </option>
      ))}
    </select>
  );
}

function ResetPasswordModal({ user, onClose, onDone }: { user: User; onClose: () => void; onDone: () => void }) {
  const { tx } = useI18n();
  const [password, setPassword] = useState('');
  const { error, busy, run } = useAction();
  const save = () =>
    run(async () => {
      await patch(`/users/${user.id}`, { password });
      onDone();
    });
  return (
    <Modal title={tx('Đặt lại mật khẩu — {user}', { user: user.username })} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label={tx('Mật khẩu mới (tối thiểu 6 ký tự)')}>
          <input type="password" autoFocus autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <p className="text-xs text-mute">{tx('Tài khoản này sẽ bị đăng xuất trên mọi thiết bị.')}</p>
        <ErrorMsg error={error} />
        <ModalFooter>
          <button type="submit" disabled={busy || password.length < 6}>
            {tx('Lưu')}
          </button>
        </ModalFooter>
      </form>
    </Modal>
  );
}

function Users() {
  const { tx } = useI18n();
  const me = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [resetting, setResetting] = useState<User | null>(null);
  const [creating, setCreating] = useState(false);
  const [f, setF] = useState<{ full_name: string; username: string; password: string; role: Role }>({
    full_name: '',
    username: '',
    password: '',
    role: 'purchaser',
  });
  const { error, run } = useAction();
  const [confirmDialog, confirm] = useConfirm();
  // Tài khoản đang đăng nhập không nằm trong bảng: thông tin và đổi mật khẩu ở menu trên thanh đầu trang
  const load = () => get<User[]>('/users').then((all) => setUsers(all.filter((u) => u.id !== me.id)));
  useEffect(() => {
    void load();
  }, []);

  const create = () =>
    run(async () => {
      await post('/users', f);
      setCreating(false);
      setF({ ...f, full_name: '', username: '', password: '' });
      void load();
    });
  const update = (id: number, body: Partial<User> & { password?: string }) =>
    run(async () => {
      await patch(`/users/${id}`, body);
      void load();
    });

  /* Đổi vai trò và khóa tài khoản có hiệu lực ngay (người đó mất quyền hoặc bị đăng xuất): hỏi lại trước. */
  const changeRole = async (u: User, role: Role) => {
    if (role === u.role) return;
    if (
      !(await confirm({
        title: tx('Đổi vai trò của {user}?', { user: u.full_name }),
        okText: tx('Đổi vai trò'),
        message:
          tx('{from} → {to}. Quyền mới có hiệu lực ngay ở lần thao tác kế tiếp của người này.', {
            from: tx(ROLE_LABEL[u.role]),
            to: tx(ROLE_LABEL[role]),
          }) + (u.role === 'admin' ? ' ' + tx('Sau khi đổi, không cấp lại được quyền quản trị viên.') : ''),
      }))
    )
      return;
    void update(u.id, { role });
  };
  const toggleLock = async (u: User) => {
    if (
      u.is_active &&
      !(await confirm({
        title: tx('Khóa tài khoản {user}?', { user: u.full_name }),
        danger: true,
        okText: tx('Khóa'),
        message: tx('Người này bị đăng xuất ngay và không đăng nhập được cho tới khi mở khóa.'),
      }))
    )
      return;
    void update(u.id, { is_active: !u.is_active });
  };

  return (
    <div>
      <ErrorMsg error={error} />
      <TableCard
        toolbar={
          <>
            <h2>{tx('Người dùng')}</h2>
            <span className="text-xs text-mute">
              {tx('{a} đang hoạt động / {b} tài khoản', { a: users.filter((u) => u.is_active).length, b: users.length })}
            </span>
            <button className="ml-auto" onClick={() => setCreating(true)}>
              <Icon name="plus" />
              {tx('Thêm')}
            </button>
          </>
        }
      >
        <table>
          <thead>
            <tr>
              <th>{tx('Họ tên')}</th>
              <th>{tx('Tài khoản')}</th>
              <th>{tx('Vai trò')}</th>
              <th>{tx('Trạng thái')}</th>
              <th>{tx('Ngày tạo')}</th>
              <th>
                <span className="sr-only">{tx('Thao tác')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>
                  <Person name={u.full_name} />
                </td>
                <td data-label={tx('Tài khoản')}>{u.username}</td>
                <td data-label={tx('Vai trò')}>
                  <RoleSelect
                    label={tx('Vai trò của {user}', { user: u.username })}
                    value={u.role}
                    onChange={(role) => void changeRole(u, role)}
                  />
                </td>
                <td data-label={tx('Trạng thái')}>
                  <Badge tone={u.is_active ? 'ok' : 'danger'}>{u.is_active ? tx('Hoạt động') : tx('Đã khóa')}</Badge>
                </td>
                <td className="whitespace-nowrap text-mute" data-label={tx('Ngày tạo')}>
                  {fmtDay(u.created_at)}
                </td>
                <td>
                  <div className="flex justify-end gap-1">
                    <button
                      className={rowIconClass}
                      title={u.is_active ? tx('Khóa') : tx('Mở khóa')}
                      aria-label={u.is_active ? tx('Khóa {user}', { user: u.username }) : tx('Mở khóa {user}', { user: u.username })}
                      onClick={() => void toggleLock(u)}
                    >
                      <Icon name={u.is_active ? 'lock' : 'unlock'} />
                    </button>
                    <button
                      className={rowIconClass}
                      title={tx('Đặt lại mật khẩu')}
                      aria-label={tx('Đặt lại mật khẩu {user}', { user: u.username })}
                      onClick={() => setResetting(u)}
                    >
                      <Icon name="key" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {users.length === 0 && <EmptyRow cols={6}>{tx('Chưa có người dùng khác')}</EmptyRow>}
          </tbody>
        </table>
      </TableCard>
      {resetting && (
        <ResetPasswordModal
          user={resetting}
          onClose={() => setResetting(null)}
          onDone={() => {
            setResetting(null);
            void load();
          }}
        />
      )}
      {creating && (
        <Modal title={tx('Thêm người dùng')} onClose={() => setCreating(false)}>
          <Field label={tx('Họ tên')}>
            <input value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} />
          </Field>
          <Field label={tx('Tài khoản')}>
            <input value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} />
          </Field>
          <Field label={tx('Mật khẩu')}>
            <input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
          </Field>
          <Field label={tx('Vai trò')}>
            <RoleSelect value={f.role} onChange={(role) => setF({ ...f, role })} />
          </Field>
          <ErrorMsg error={error} />
          <ModalFooter>
            <button onClick={create}>{tx('Tạo')}</button>
          </ModalFooter>
        </Modal>
      )}
      {confirmDialog}
    </div>
  );
}

// Ngưỡng cảnh báo sắp đến hạn đặt riêng cho từng PO, ở trang chi tiết PO (PoDetail.tsx)

const LOCATION_COLS = [
  ['code', msg('Mã')],
  ['note', msg('Ghi chú')],
] as const;

function Locations() {
  return (
    <CatalogTable
      name="locations"
      cols={LOCATION_COLS}
      required="code"
      canWrite
      canDeactivate
      searchPlaceholder={msg('Tìm theo mã vị trí kho…')}
      addDialog={{ title: msg('Thêm vị trí kho'), required: ['code'] }}
    />
  );
}

const TABS = [
  ['users', msg('Người dùng')],
  ['locations', msg('Vị trí kho')],
] as const;

export default function AdminPage() {
  const { tx } = useI18n();
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('users');
  return (
    <div>
      <Tabs tabs={TABS.map(([k, l]) => [k, tx(l)] as const)} value={tab} onChange={setTab} />
      {tab === 'users' && <Users />}
      {tab === 'locations' && <Locations />}
    </div>
  );
}
