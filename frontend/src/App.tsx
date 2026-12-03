import { lazy, Suspense, useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { Navigate, NavLink, Route, Routes, useLocation, useMatch, useNavigate } from 'react-router-dom';
import { get, post, fmtDate } from './api';
import { AuthContext } from './auth';
import { LanguageSwitcher, msg, useI18n, type UiText } from './i18n';
import { Icon, type IconName } from './icons';
import { chipClass, iconButtonClass, linkButtonClass, textButtonClass, useDismiss } from './ui';
import { NOTIFICATION_GROUPS, notificationParts, type NotificationGroup } from './notifications';
import { useServerEvents } from './serverEvents';
import UserMenu from './UserMenu';
import PdfDialog from './PdfDialog';
import type { Notification, NotificationList, Role, User } from './types';
import Login from './pages/Login';

// Mỗi trang tải riêng khi mở tới lần đầu: lần vào đầu tiên không phải tải BOM, Gantt, thư viện QR…
const PosPage = lazy(() => import('./pages/PosPage'));
const PoDetail = lazy(() => import('./pages/PoDetail'));
const PoBom = lazy(() => import('./pages/PoBom'));
const StockPage = lazy(() => import('./pages/StockPage'));
const DocumentsPage = lazy(() => import('./pages/DocumentsPage'));
const AdminPage = lazy(() => import('./pages/AdminPage'));

// Menu theo vai trò (backend vẫn kiểm tra quyền; đây chỉ để ẩn mục không dùng được)
const NAV: { to: string; label: UiText; icon: IconName; roles: Role[] }[] = [
  { to: '/pos', label: msg('Mua hàng'), icon: 'purchase', roles: ['admin', 'purchaser'] },
  { to: '/stock', label: msg('Kho'), icon: 'stock', roles: ['admin', 'purchaser', 'warehouse'] },
  { to: '/documents', label: msg('Chứng từ'), icon: 'document', roles: ['admin', 'purchaser', 'warehouse'] },
  { to: '/admin', label: msg('Quản trị'), icon: 'admin', roles: ['admin'] },
];
const home = (role: Role) => (role === 'warehouse' ? '/stock' : '/pos');

/** Trang cần mở khi bấm vào một thông báo; null nếu không mở được. */
function targetOf(n: Notification): string | null {
  if (!n.can_open) return null;
  if (n.material_code) return `/stock?q=${encodeURIComponent(n.material_code)}`;
  if (!n.line_id) return `/pos/${n.po_id}`;
  const query = new URLSearchParams({ line: String(n.line_id) });
  if (n.type.startsWith('comment')) query.set('comments', '1');
  if (n.comment_id) query.set('comment', String(n.comment_id));
  return `/pos/${n.po_id}?${query}`;
}

/** Số thông báo hiện thêm mỗi lần. */
const PAGE = 15;

/** Chuông thông báo. Nút nhóm (Tất cả, Bình luận, …) lọc trên máy chủ; chỉ hiện các nhóm vai trò này nhận được. */
function Bell({ role }: { role: Role }) {
  const { tx } = useI18n();
  const nav = useNavigate();
  const [data, setData] = useState<NotificationList>({ unread: 0, has_more: false, items: [] });
  const [limit, setLimit] = useState(PAGE);
  const [group, setGroup] = useState<NotificationGroup | null>(null);
  const [open, setOpen] = useState(false);
  const groups = NOTIFICATION_GROUPS.filter((g) => (g.roles as readonly Role[]).includes(role));
  const load = () =>
    get<NotificationList>(`/notifications?limit=${limit}${group ? `&group=${group}` : ''}`)
      .then(setData)
      .catch(() => {});
  // Máy chủ báo khi có thông báo mới; hỏi lại mỗi 5 phút phòng khi kênh sự kiện bị chặn (proxy)
  useEffect(() => {
    void load();
    const t = setInterval(load, 5 * 60_000);
    return () => clearInterval(t);
  }, [limit, group]);
  useServerEvents((e) => {
    if (e.type === 'notifications' || e.type === 'sync') void load();
  });
  /* Mỗi lần mở khung bắt đầu lại từ những thông báo mới nhất (giữ nhóm đang chọn). */
  const toggle = () => {
    if (!open) {
      if (limit === PAGE) void load();
      else setLimit(PAGE);
    }
    setOpen(!open);
  };
  const pickGroup = (g: NotificationGroup | null) => {
    setGroup(g);
    setLimit(PAGE);
  };
  const readAll = async () => {
    await post('/notifications/read');
    void load();
  };
  const ref = useDismiss(open, () => setOpen(false));
  const openItem = (n: Notification) => {
    if (!n.is_read)
      void post('/notifications/read', { ids: [n.id] })
        .then(load)
        .catch(() => {});
    const to = targetOf(n);
    if (to) {
      setOpen(false);
      nav(to);
    }
  };

  return (
    <div className="relative phone:static" ref={ref}>
      <button
        className={iconButtonClass + ' relative'}
        onClick={toggle}
        aria-expanded={open}
        aria-label={data.unread > 0 ? tx('Thông báo, {n} chưa đọc', { n: data.unread }) : tx('Thông báo')}
      >
        <Icon name="bell" size={20} />
        {data.unread > 0 && (
          <span className="absolute top-0 right-0 min-w-4.5 rounded-full bg-danger px-1 text-[11px] leading-4.5 font-semibold text-white">
            {data.unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute top-12 right-0 z-40 flex max-h-[min(30rem,75vh)] w-96 flex-col overflow-hidden rounded-2xl border border-line bg-white text-ink shadow-pop phone:top-14 phone:right-2 phone:w-[min(26rem,calc(100%-1rem))]">
          <div className="flex items-center justify-between gap-2 border-b border-line py-1.5 pr-2 pl-4">
            <h2>{tx('Thông báo')}</h2>
            <button className={linkButtonClass + ' text-xs'} onClick={readAll}>
              {tx('Đọc hết')}
            </button>
          </div>
          {groups.length > 1 && (
            <div
              role="group"
              aria-label={tx('Nhóm thông báo')}
              className="flex shrink-0 gap-1.5 overflow-x-auto border-b border-line px-3 py-2"
            >
              {[{ key: null, label: msg('Tất cả') }, ...groups].map((g) => (
                <button
                  key={g.key ?? 'all'}
                  type="button"
                  aria-pressed={group === g.key}
                  className={chipClass(group === g.key) + ' min-h-7! px-2.5 py-0.5 text-xs'}
                  onClick={() => pickGroup(g.key)}
                >
                  {tx(g.label)}
                </button>
              ))}
            </div>
          )}
          <div className="overflow-auto">
            {data.items.length === 0 && (
              <p className="p-6 text-center text-mute">{group ? tx('Không có thông báo trong nhóm này') : tx('Chưa có thông báo')}</p>
            )}
            {data.items.map((n) => (
              <button
                key={n.id}
                onClick={() => openItem(n)}
                className={
                  'flex w-full items-start justify-start gap-2.5 rounded-none border-b border-line px-4 py-2.5 text-left font-normal text-ink hover:bg-soft ' +
                  (n.is_read ? 'bg-transparent' : 'bg-brand-soft/60')
                }
              >
                <span
                  aria-hidden="true"
                  className={'mt-1.5 size-2 shrink-0 rounded-full ' + (n.is_read ? 'bg-line-strong' : 'bg-orange-500')}
                />
                <span className="min-w-0">
                  {/* Máy chủ soạn sẵn câu tiếng Việt; notificationParts đổi sang ngôn ngữ đang dùng */}
                  <span className="block wrap-break-word">
                    {notificationParts(n, tx).map((p, i) =>
                      p.keep ? (
                        <span key={i} className="whitespace-nowrap">
                          {p.text}
                        </span>
                      ) : (
                        p.text
                      ),
                    )}
                  </span>
                  <span className="block text-xs text-mute">{fmtDate(n.created_at)}</span>
                  {!n.can_open && <span className="block text-xs text-danger">{tx('Bạn không còn quyền mở nội dung này')}</span>}
                </span>
              </button>
            ))}
            {data.has_more && (
              <div className="p-2 text-center">
                <button className={textButtonClass + ' text-xs touch:min-h-11'} onClick={() => setLimit(limit + PAGE)}>
                  {tx('Xem thêm')}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const Brand = () => (
  <div className="flex shrink-0 items-center gap-2.5">
    <span className="inline-flex size-9 items-center justify-center rounded-xl bg-linear-to-br from-teal-700 to-sky-700 text-lg font-bold text-white shadow-card">
      T
    </span>
    {/* Máy tính bảng rất hẹp (dưới 768px): chỉ còn biểu tượng để menu có chỗ */}
    <span className="leading-tight max-md:sr-only phone:not-sr-only">
      <span className="block text-base font-bold tracking-[2px]">TRIHO</span>
      <span className="block text-[11px] text-mute">Supply Chain</span>
    </span>
  </div>
);

/** Trang mở gần nhất trong mỗi phân hệ (đường dẫn kèm ?query). Sang phân hệ khác rồi quay lại thì menu đưa về đúng trang đó,
    ví dụ PO đang theo dõi thay vì danh sách PO; bấm menu của phân hệ đang mở thì về trang đầu của nó.
    Chỉ nhớ trong phiên làm việc này: đăng xuất là Shell bị gỡ nên quên hết. */
function useLastPaths() {
  const { pathname, search } = useLocation();
  const [last, setLast] = useState<Record<string, string>>({});
  const section = NAV.find((n) => pathname === n.to || pathname.startsWith(n.to + '/'))?.to;
  useEffect(() => {
    if (section) setLast((p) => (p[section] === pathname + search ? p : { ...p, [section]: pathname + search }));
  }, [section, pathname, search]);
  return (to: string) => (to === section ? to : (last[to] ?? to));
}

/** Khung ứng dụng cho hai loại thiết bị (xem `phone` trong styles.css).
    Máy tính bảng, laptop: thanh đầu trang một hàng, menu phân hệ nằm giữa; dưới 1024px (máy tính bảng dọc)
    menu xếp biểu tượng trên chữ và ẩn tên đăng nhập cho vừa chỗ.
    Điện thoại: thanh đầu trang chỉ còn thương hiệu, thông báo, tài khoản (chọn ngôn ngữ nằm trong menu tài khoản);
    menu phân hệ là thanh cố định ở đáy màn hình, vừa tầm ngón tay. */
function Shell({ user, onLogout, children }: { user: User; onLogout: () => void; children: ReactNode }) {
  const { tx } = useI18n();
  const target = useLastPaths();
  /* Bàn làm việc BOM dùng trọn cửa sổ: rộng hết cỡ và cao vừa khít (xem .app-fill trong styles.css). */
  const fill = useMatch('/pos/:id/bom') !== null;
  const width = fill ? 'w-full px-3 ' : 'mx-auto max-w-360 px-[clamp(.75rem,2vw,1.5rem)] ';
  return (
    <div className={fill ? 'app-fill' : ''}>
      <a
        href="#noi-dung"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-full focus:bg-white focus:px-4 focus:py-2 focus:shadow-pop"
      >
        {tx('Đến nội dung chính')}
      </a>
      {/* Điện thoại không làm mờ nền: backdrop-filter sẽ giữ thanh menu cố định ở đáy lại bên trong thanh đầu trang */}
      <header className="sticky top-0 z-30 shrink-0 border-b border-line bg-white/90 shadow-card backdrop-blur-md phone:bg-white phone:backdrop-filter-none">
        {/* Hai cột hai bên bằng nhau nên menu nằm đúng giữa thanh */}
        <div className={width + 'grid grid-cols-[1fr_auto_1fr] items-center gap-x-3 phone:flex'}>
          <div className="flex h-14 items-center">
            <Brand />
          </div>
          <nav
            aria-label={tx('Phân hệ')}
            className="flex justify-center gap-1.5 max-lg:gap-1 phone:fixed phone:inset-x-0 phone:bottom-0 phone:border-t phone:border-line phone:bg-white phone:px-2 phone:pt-1 phone:pb-[calc(0.25rem+env(safe-area-inset-bottom))] phone:shadow-pop"
          >
            {NAV.filter((n) => n.roles.includes(user.role)).map((n) => (
              <NavLink
                key={n.to}
                to={target(n.to)}
                className={({ isActive }) =>
                  'flex min-h-10 items-center justify-center gap-2 rounded-full px-4 font-medium whitespace-nowrap no-underline transition-colors hover:no-underline touch:min-h-11 max-lg:min-h-12 max-lg:flex-col max-lg:gap-0 max-lg:rounded-2xl max-lg:px-2.5 max-lg:text-xs phone:min-h-14 phone:max-w-40 phone:flex-1 phone:gap-0.5 phone:px-1 ' +
                  (isActive ? 'bg-brand text-white shadow-card' : 'text-body hover:bg-soft hover:text-ink')
                }
              >
                <Icon name={n.icon} size={18} className="phone:size-5.5" />
                {tx(n.label)}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex h-14 items-center gap-1.5">
            <span className="phone:hidden">
              <LanguageSwitcher />
            </span>
            <Bell role={user.role} />
            <UserMenu user={user} onLogout={onLogout} />
          </div>
        </div>
      </header>
      {/* Điện thoại chừa chỗ ở đáy cho thanh menu */}
      <main id="noi-dung" className={width + (fill ? 'py-2' : 'py-5 phone:py-4') + ' phone:pb-[calc(5rem+env(safe-area-inset-bottom))]'}>
        <Suspense fallback={<p className="py-10 text-center text-mute">{tx('Đang tải…')}</p>}>{children}</Suspense>
      </main>
      <PdfDialog />
    </div>
  );
}

export default function App() {
  const { t } = useI18n();
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const nav = useNavigate();

  useEffect(() => {
    // Cookie phiên là httpOnly nên JS không thấy được: hỏi server xem còn đăng nhập không
    get<User>('/auth/me')
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setReady(true));
  }, []);

  const logout = async () => {
    await post('/auth/logout').catch(() => {});
    setUser(null);
    nav('/login');
  };
  if (!ready) return <p className="p-5 text-center text-mute">{t('common.loading')}</p>;

  if (!user) {
    return (
      <Routes>
        <Route
          path="/login"
          element={
            <Login
              onLogin={(u) => {
                setUser(u);
                nav(home(u.role));
              }}
            />
          }
        />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  const allow = (roles: Role[], el: ReactElement) => (roles.includes(user.role) ? el : <Navigate to={home(user.role)} replace />);
  return (
    <AuthContext.Provider value={user}>
      <Shell user={user} onLogout={logout}>
        <Routes>
          <Route path="/pos" element={allow(['admin', 'purchaser'], <PosPage />)} />
          <Route path="/pos/:id" element={allow(['admin', 'purchaser'], <PoDetail />)} />
          <Route path="/pos/:id/bom" element={allow(['admin', 'purchaser'], <PoBom />)} />
          <Route path="/stock" element={<StockPage />} />
          <Route path="/documents" element={<DocumentsPage />} />
          <Route path="/admin" element={allow(['admin'], <AdminPage />)} />
          <Route path="*" element={<Navigate to={home(user.role)} replace />} />
        </Routes>
      </Shell>
    </AuthContext.Provider>
  );
}
