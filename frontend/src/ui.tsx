import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type SelectHTMLAttributes,
  type InputHTMLAttributes,
} from 'react';
import { Link } from 'react-router-dom';
import { errorText, getPage } from './api';
import { useI18n } from './i18n';
import { Icon, type IconName } from './icons';

/** Bỏ tiêu điểm để trình duyệt không vẽ viền quanh nút sau khi người dùng nhấn Esc. */
const blurFocused = () => (document.activeElement as HTMLElement | null)?.blur?.();

/** Khung nổi (menu, thông báo): đang mở thì bấm ra ngoài hoặc nhấn Esc sẽ đóng.
    Gắn `ref` trả về vào phần tử bọc cả nút mở và khung (bấm lại nút do nút tự xử lý). */
export function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const onClose = useRef(close);
  onClose.current = close;

  useEffect(() => {
    if (!open) return;
    // pointerdown: vẫn nhận được ở nơi chặn sự kiện chuột mặc định (khu vẽ BOM) và trên màn hình cảm ứng
    const onPointerDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose.current();
    };
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      if (ref.current?.contains(document.activeElement)) blurFocused();
      onClose.current();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return ref;
}

/** Đóng bằng nút ✕, phím Esc hoặc bấm ra ngoài khung. Điện thoại: khung trượt sát đáy, rộng hết cỡ. */
export function Modal({
  title,
  onClose,
  children,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean | 'xl';
}) {
  const { tx } = useI18n();
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      // Bỏ qua nếu bên trong đã dùng phím Esc (ví dụ đóng danh sách gợi ý) hoặc đang gõ bằng bộ gõ
      if (e.key === 'Escape' && !e.defaultPrevented && !e.isComposing) {
        blurFocused();
        close.current();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div
      // Khoảng hở trên dưới đặt ở hộp thoại (margin), không ở lớp nền: padding sẽ đẩy chân dính lên và lộ nội dung bên dưới
      className="fixed inset-0 z-50 flex items-start justify-center overflow-auto bg-ink/35 px-3 backdrop-blur-[2px] phone:px-0 phone:pt-10"
      // clientWidth không gồm thanh cuộn: bấm vào thanh cuộn của lớp nền thì không đóng
      onMouseDown={(e) => {
        if (e.button === 0 && e.target === e.currentTarget && e.clientX < e.currentTarget.clientWidth) onClose();
      }}
    >
      {/* Lề tự động ở trên đẩy khung xuống đáy; nội dung cao hơn màn hình thì vẫn cuộn tới được đầu khung */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={
          'my-[5vh] max-w-full rounded-3xl bg-white px-5 pb-4 text-ink shadow-pop phone:mt-auto phone:mb-0 phone:w-full phone:rounded-b-none ' +
          (wide === 'xl' ? 'w-220' : wide ? 'w-190 phone:max-w-190' : 'w-110 phone:max-w-140')
        }
      >
        <div className="-mx-5 mb-3 flex items-center justify-between gap-3 border-b border-line py-3 pr-3 pl-5">
          <h2 className="min-w-0 wrap-break-word">{title}</h2>
          <button type="button" className={iconButtonClass} aria-label={tx('Đóng')} onClick={onClose}>
            <Icon name="close" size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Chân hộp thoại: nút chính nằm bên phải (điện thoại: các nút chia hết bề ngang), dính đáy khi nội dung dài. */
export const ModalFooter = ({ children }: { children: ReactNode }) => (
  <div className="sticky bottom-0 -mx-5 mt-4 -mb-4 flex flex-wrap items-center justify-end gap-2 rounded-b-3xl border-t border-line bg-white px-5 py-3 phone:rounded-none phone:pb-[calc(0.75rem+env(safe-area-inset-bottom))] phone:*:flex-1">
    {children}
  </div>
);

interface ConfirmRequest {
  title: string;
  message: ReactNode;
  okText: string;
  danger?: boolean;
}

/** Hỏi lại trước thao tác khó hoàn tác: `const [confirmDialog, confirm] = useConfirm()`, đặt `{confirmDialog}` vào trang,
    rồi `if (!(await confirm({ ... }))) return;`. Esc, bấm nền hoặc "Hủy" đều là không đồng ý. */
export function useConfirm() {
  const { tx } = useI18n();
  const [req, setReq] = useState<(ConfirmRequest & { resolve: (ok: boolean) => void }) | null>(null);
  const confirm = (r: ConfirmRequest) => new Promise<boolean>((resolve) => setReq({ ...r, resolve }));
  const answer = (ok: boolean) => {
    req?.resolve(ok);
    setReq(null);
  };
  const dialog = req && (
    <Modal title={req.title} onClose={() => answer(false)}>
      <div className="text-body">{req.message}</div>
      <ModalFooter>
        <button type="button" className={secondaryButtonClass} onClick={() => answer(false)}>
          {tx('Hủy')}
        </button>
        <button type="button" autoFocus className={req.danger ? 'bg-danger hover:bg-danger/85' : ''} onClick={() => answer(true)}>
          {req.okText}
        </button>
      </ModalFooter>
    </Modal>
  );
  return [dialog, confirm] as const;
}

/** Hộp thoại <dialog> gốc của trình duyệt (modal, Esc để đóng). Chỉ gắn vào cây khi cần hiện:
    mount → showModal(); đóng (nút submit của form method="dialog", Esc, hoặc bấm nền) → onClose(returnValue).
    Nội dung phải có sẵn nút đóng (✕). Nơi dùng gỡ component này ra khỏi cây trong onClose. */
export function Dialog({ id, onClose, children }: { id?: string; onClose: (returnValue: string) => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const pressedOutside = useRef(false);

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  /** Lớp nền cũng là sự kiện của chính <dialog>, nên phải so toạ độ với khung hộp thoại. */
  const isOutside = (e: MouseEvent) => {
    if (e.target !== ref.current) return false;
    const r = ref.current!.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  return (
    <dialog
      ref={ref}
      id={id}
      onClose={() => onClose(ref.current?.returnValue ?? '')}
      // Chỉ đóng khi cả lúc nhấn và lúc thả đều ở ngoài (kéo bôi chữ từ trong ra không đóng)
      onMouseDown={(e) => {
        pressedOutside.current = isOutside(e);
      }}
      onClick={(e) => {
        if (pressedOutside.current && isOutside(e)) ref.current?.close('cancel');
      }}
    >
      {children}
    </dialog>
  );
}

const Message = ({ tone, icon, children }: { tone: string; icon: IconName; children: ReactNode }) => (
  <div role={icon === 'alert' ? 'alert' : 'status'} className={'my-2 flex items-start gap-2 rounded-xl px-3.5 py-2.5 ' + tone}>
    <Icon name={icon} className="mt-0.5" />
    <div className="min-w-0">{children}</div>
  </div>
);
export const ErrorMsg = ({ error }: { error?: string }) =>
  error ? (
    <Message tone="bg-danger-soft text-danger" icon="alert">
      {error}
    </Message>
  ) : null;
export const OkMsg = ({ children }: { children?: ReactNode }) =>
  children ? (
    <Message tone="bg-ok-soft text-ok" icon="check">
      {children}
    </Message>
  ) : null;

/** Hook chạy một hành động async, giữ trạng thái lỗi/đang chạy. */
export function useAction() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setError('');
    setBusy(true);
    try {
      return await fn();
    } catch (e) {
      setError(errorText(e));
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  return { error, busy, run, setError };
}

/** Số dòng mỗi trang của các danh sách. */
export const PAGE_SIZE = 10;

/** Điều kiện `phone:` trong styles.css (chép nguyên văn), cho chỗ phải đổi bố cục bằng JS chứ không chỉ bằng CSS. */
const PHONE_QUERY = '(width < 40rem), (pointer: coarse) and (height < 32rem)';
/** Đang ở bố cục điện thoại; tự cập nhật khi xoay máy hoặc đổi cỡ cửa sổ. */
export function usePhone() {
  const [phone, setPhone] = useState(() => window.matchMedia(PHONE_QUERY).matches);
  useEffect(() => {
    const media = window.matchMedia(PHONE_QUERY);
    const update = () => setPhone(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return phone;
}

/** Danh sách dài phân trang. `url` chứa ô tìm và bộ lọc: đổi `url` thì về trang đầu; đổi `refresh` thì tải lại trang
    đang xem. Đưa `pager` cho `<Pagination>`. */
export function usePaged<T>(url: string, refresh?: unknown) {
  const [at, setAt] = useState({ url, page: 1 });
  if (at.url !== url) setAt({ url, page: 1 });
  const page = at.url === url ? at.page : 1;
  const [data, setData] = useState<{ items: T[]; total: number; loaded: boolean }>({ items: [], total: 0, loaded: false });
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let alive = true;
    getPage<T>(`${url}${url.includes('?') ? '&' : '?'}offset=${(page - 1) * PAGE_SIZE}`, PAGE_SIZE)
      .then(({ items, total }) => {
        if (!alive) return;
        setData({ items, total, loaded: true });
        setError('');
        // Số dòng giảm (xóa, đổi phân công…) làm trang đang xem không còn: lùi về trang cuối
        const last = Math.max(1, Math.ceil(total / PAGE_SIZE));
        if (page > last) setAt({ url, page: last });
      })
      .catch((e) => {
        if (alive) setError(errorText(e));
      });
    return () => {
      alive = false;
    };
  }, [url, page, refresh, version]);
  const goTo = (n: number) => setAt({ url, page: n });
  return {
    ...data,
    error,
    goTo,
    pager: { page, size: PAGE_SIZE, total: data.total, onChange: goTo },
    reload: () => setVersion((v) => v + 1),
  };
}

/** Số trang hiện trên thanh phân trang: đầu, cuối và quanh trang đang xem; `null` là chỗ lược bớt.
    Luôn đủ 7 ô khi có nhiều hơn 7 trang, để nút không nhảy chỗ khi chuyển trang. */
function pageNumbers(page: number, pages: number): (number | null)[] {
  const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  if (pages <= 7) return range(1, pages);
  if (page <= 4) return [...range(1, 5), null, pages];
  if (page >= pages - 3) return [1, null, ...range(pages - 4, pages)];
  return [1, null, page - 1, page, page + 1, null, pages];
}

/** Chân bảng phân trang theo số trang. `total`: số dòng khớp bộ lọc (máy chủ đếm); ẩn khi chỉ có một trang. */
export function Pagination({
  page,
  size,
  total,
  onChange,
}: {
  page: number;
  size: number;
  total: number;
  onChange: (page: number) => void;
}) {
  const { tx } = useI18n();
  const ref = useRef<HTMLElement>(null);
  const pages = Math.ceil(total / size);
  if (pages <= 1) return null;
  /** Chuyển trang; đầu bảng đã khuất phía trên (sau thanh đầu trang) thì cuộn về đầu bảng. */
  const go = (n: number) => {
    const top = ref.current?.parentElement?.getBoundingClientRect().top ?? 0;
    if (top < 64) window.scrollBy(0, top - 64);
    onChange(n);
  };
  const button = 'size-10 shrink-0 p-0 tabular-nums touch:size-11 phone:w-9';
  const plain = button + ' border border-line-strong bg-white text-body hover:bg-soft hover:text-ink';
  return (
    <nav
      ref={ref}
      aria-label={tx('Phân trang')}
      className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-[13px] text-mute phone:justify-center phone:px-1"
    >
      <span>{tx('{a}–{b} trên {n}', { a: (page - 1) * size + 1, b: Math.min(page * size, total), n: total })}</span>
      <div className="flex flex-wrap items-center justify-center gap-1 phone:gap-0.5">
        <button type="button" className={plain} aria-label={tx('Trang trước')} disabled={page <= 1} onClick={() => go(page - 1)}>
          <Icon name="next" className="rotate-180" />
        </button>
        {pageNumbers(page, pages).map((n, i) =>
          n === null ? (
            <span key={`gap${i}`} aria-hidden="true" className="w-6 text-center phone:w-5">
              …
            </span>
          ) : (
            <button
              key={n}
              type="button"
              className={n === page ? button : plain}
              aria-label={tx('Trang {n}', { n })}
              aria-current={n === page ? 'page' : undefined}
              onClick={() => go(n)}
            >
              {n}
            </button>
          ),
        )}
        <button type="button" className={plain} aria-label={tx('Trang sau')} disabled={page >= pages} onClick={() => go(page + 1)}>
          <Icon name="next" />
        </button>
      </div>
    </nav>
  );
}

export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="my-2.5 flex min-w-0 flex-col gap-1.5 [&>span]:text-xs [&>span]:font-medium [&>span]:text-body [&_input]:w-full [&_select]:w-full">
    <span>{label}</span>
    {children}
  </label>
);

type NumProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> & {
  value: number | null | undefined;
  onChange: (v: number | null) => void;
};
export const Num = ({ value, onChange, ...p }: NumProps) => (
  <input type="number" value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} {...p} />
);

type SelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange'> & {
  value: number | null | undefined;
  onChange: (v: number | null) => void;
  options: { value: number; label: string }[];
  placeholder?: string;
};
export function Select({ value, onChange, options, placeholder, ...rest }: SelectProps) {
  const { tx } = useI18n();
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} {...rest}>
      <option value="">{placeholder ?? tx('— chọn —')}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** So khớp không phân biệt hoa thường và dấu tiếng Việt. */
const plain = (v: string) => v.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();

export interface ComboOption<T> {
  value: T;
  label: string;
  hint?: string;
}

/** Số mục hiện cùng lúc trong danh sách gợi ý (gõ thêm để thu hẹp). */
const COMBO_SHOWN = 60;

/** Ô chọn có tìm kiếm, thay cho <select> khi danh sách dài: gõ để lọc, ↑ ↓ chọn, Enter xác nhận, Esc đóng.
    Không có `onQuery` thì lọc ngay trong `options`; có thì nơi dùng tự tải lại `options` theo chữ đã gõ (tìm trên máy chủ).
    `more`: máy chủ còn mục chưa tải về (nhắc gõ thêm). Nằm trong <Field> thì nhãn của Field là tên ô. */
export function Combo<T extends string | number>({
  value,
  options,
  onChange,
  onQuery,
  placeholder,
  more,
  disabled,
  emptyText,
}: {
  value: T | null;
  options: ComboOption<T>[];
  onChange: (v: T | null, option: ComboOption<T> | null) => void;
  onQuery?: (text: string) => void;
  placeholder?: string;
  more?: boolean;
  disabled?: boolean;
  emptyText?: string;
}) {
  const { tx } = useI18n();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const [picked, setPicked] = useState<ComboOption<T> | null>(null); // nhớ nhãn khi danh sách đổi theo chữ gõ
  const ref = useDismiss(open, () => {
    setOpen(false);
    setText('');
    onQuery?.('');
  });
  const selected = value === null ? null : (options.find((o) => o.value === value) ?? (picked?.value === value ? picked : null));
  const words = plain(text).split(/\s+/).filter(Boolean);
  const matches =
    onQuery || !words.length
      ? options
      : options.filter((o) => {
          const p = plain(o.label + ' ' + (o.hint ?? ''));
          return words.every((w) => p.includes(w));
        });
  const shown = matches.slice(0, COMBO_SHOWN);
  const current = Math.min(active, shown.length - 1);

  const choose = (o: ComboOption<T> | null) => {
    setPicked(o);
    onChange(o ? o.value : null, o);
    setOpen(false);
    setText('');
    onQuery?.('');
  };
  const type = (v: string) => {
    setText(v);
    setActive(0);
    setOpen(true);
    onQuery?.(v);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!open) setOpen(true);
      else if (shown.length) setActive((current + (e.key === 'ArrowDown' ? 1 : shown.length - 1)) % shown.length);
    } else if (e.key === 'Enter' && open && shown[current]) choose(shown[current]);
    else if (e.key === 'Escape' && open) {
      setOpen(false);
      setText('');
      onQuery?.('');
    } else return;
    e.preventDefault();
  };

  return (
    <div className="relative" ref={ref}>
      <div className="relative">
        <input
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          disabled={disabled}
          aria-activedescendant={open && shown[current] ? `${listId}-${current}` : undefined}
          className={'w-full pr-16 ' + (selected && !open ? 'font-medium' : '')}
          placeholder={selected ? selected.label : (placeholder ?? tx('Gõ để tìm…'))}
          value={open ? text : (selected?.label ?? '')}
          onChange={(e) => type(e.target.value)}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onKeyDown={onKeyDown}
        />
        <span className="absolute inset-y-0 right-1 flex items-center">
          {selected && !disabled && (
            <button
              type="button"
              className={iconButtonClass + ' size-8! touch:size-10!'}
              aria-label={tx('Bỏ chọn')}
              onClick={() => choose(null)}
            >
              <Icon name="close" size={14} />
            </button>
          )}
          <Icon name="down" size={14} className="pointer-events-none mr-2 text-mute" />
        </span>
      </div>
      {open && !disabled && (
        <ul
          id={listId}
          role="listbox"
          className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-auto rounded-2xl border border-line bg-white p-1.5 shadow-pop"
        >
          {shown.map((o, i) => (
            <li
              key={String(o.value)}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={o.value === value}
              className={
                'flex cursor-pointer flex-col rounded-xl px-2.5 py-1.5 touch:py-2.5 ' +
                (i === current ? 'bg-soft' : '') +
                (o.value === value ? ' font-semibold text-brand-strong' : '')
              }
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(o);
              }}
            >
              <span className="wrap-break-word">{o.label}</span>
              {o.hint && <span className="text-xs font-normal text-mute">{o.hint}</span>}
            </li>
          ))}
          {shown.length === 0 && <li className="px-2.5 py-2 text-mute">{emptyText ?? tx('Không có mục nào khớp')}</li>}
          {(more || matches.length > shown.length) && (
            <li className="border-t border-line px-2.5 pt-1.5 text-xs text-mute">{tx('Còn mục khác, gõ thêm để thu hẹp')}</li>
          )}
        </ul>
      )}
    </div>
  );
}

/** Ô tick kèm nhãn. */
export const Check = ({ label, checked, onChange }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void }) => (
  <label className="flex min-h-8 cursor-pointer items-center gap-2 touch:min-h-11">
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {label}
  </label>
);

/** Thanh tab của trang: chọn một trong nhiều khu nội dung. Nhãn đã dịch sẵn.
    Điện thoại: lưới chia đều bề ngang, thiếu chỗ thì xuống hàng, nên luôn thấy đủ mọi tab. */
export function Tabs<K extends string>({
  tabs,
  value,
  onChange,
  className = 'mb-3',
  icons,
}: {
  tabs: readonly (readonly [K, string])[];
  value: K;
  onChange: (k: K) => void;
  className?: string;
  /** Có biểu tượng: điện thoại xếp một hàng cuộn ngang, biểu tượng nằm trên chữ. Không có: điện thoại xếp lưới. */
  icons?: Record<K, IconName>;
}) {
  const box = useRef<HTMLDivElement>(null);
  /* Thẻ đang chọn có thể nằm ngoài phần đang thấy (chọn từ nơi khác): cuộn hàng thẻ tới nó. */
  useEffect(() => {
    if (icons) box.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [value, icons]);
  return (
    <div
      ref={box}
      className={
        className +
        ' flex w-fit max-w-full gap-1 overflow-x-auto rounded-full border border-line bg-white p-1 shadow-card phone:w-full phone:rounded-3xl phone:*:leading-tight ' +
        (icons
          ? 'phone:[scrollbar-width:none] phone:*:min-w-[4.75rem] phone:*:grow phone:*:flex-col phone:*:gap-0.5 phone:*:rounded-2xl phone:*:px-2.5 phone:*:py-1.5 phone:*:text-xs'
          : 'phone:grid phone:grid-cols-[repeat(auto-fit,minmax(6.5rem,1fr))] phone:*:px-2 phone:*:whitespace-normal')
      }
    >
      {tabs.map(([k, label]) => (
        <button
          key={k}
          type="button"
          aria-pressed={value === k}
          onClick={() => onChange(k)}
          className={
            'min-h-9 shrink-0 px-4 whitespace-nowrap touch:min-h-11 ' + (value === k ? '' : 'bg-transparent text-body hover:bg-soft')
          }
        >
          {icons && <Icon name={icons[k]} size={18} className="hidden phone:block" />}
          {label}
        </button>
      ))}
    </div>
  );
}

/** Nút chọn cách xem (hai, ba mục liền nhau trên một nền). */
export const segmentGroupClass = 'inline-flex shrink-0 gap-0.5 rounded-full bg-soft p-1';
export const segmentClass = (active: boolean) =>
  'min-h-8 px-3.5 py-1 text-[13px] ' +
  (active ? 'bg-white text-brand-strong shadow-card hover:bg-white' : 'bg-transparent text-mute hover:bg-white/60 hover:text-ink');

/** Nút quay về: chỉ có mũi tên, tên đích nằm ở `aria-label` và khi rê chuột. */
export const BackLink = ({ to, label, className = '' }: { to: string; label: string; className?: string }) => (
  <Link to={to} aria-label={label} title={label} className={backLinkClass + ' ' + className}>
    <Icon name="back" size={18} />
  </Link>
);

/** Đầu trang: nút quay về, tiêu đề, dòng phụ và các thao tác chính ở bên phải. Không có tiêu đề thì chỉ còn hàng thao tác. */
export const PageHeader = ({
  title,
  subtitle,
  back,
  actions,
}: {
  title?: string;
  subtitle?: ReactNode;
  back?: { to: string; label: string };
  actions?: ReactNode;
}) => (
  <div className="mb-3">
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="flex min-w-0 items-center gap-2">
        {back && <BackLink to={back.to} label={back.label} className="self-start" />}
        <div className={title ? 'min-w-0' : 'flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1'}>
          {title && <h1 className="wrap-break-word">{title}</h1>}
          {subtitle && <div className="mt-0.5 text-[13px] text-mute">{subtitle}</div>}
        </div>
      </div>
      {actions && <div className="ml-auto flex min-w-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  </div>
);

/** Thẻ trắng chứa một khối nội dung; có `title` thì kèm đầu thẻ. */
export const Card = ({
  title,
  actions,
  children,
  className = '',
}: {
  title?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) => (
  <section className={panelClass + ' ' + className}>
    {title && (
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <h2>{title}</h2>
        {actions}
      </div>
    )}
    {children}
  </section>
);

/** Thẻ chứa bảng: `toolbar` là hàng lọc/tìm phía trên bảng, `footer` nằm dưới bảng.
    Điện thoại mỗi dòng thành một thẻ: mỗi ô cần `data-label` là tên cột (xem .ui-cards trong styles.css). */
export const TableCard = ({ toolbar, footer, children }: { toolbar?: ReactNode; footer?: ReactNode; children: ReactNode }) => (
  <div className={panelClass + ' overflow-hidden'}>
    {toolbar && <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">{toolbar}</div>}
    <div className="ui-scroll ui-cards">{children}</div>
    {footer}
  </div>
);

/** Dòng "không có dữ liệu" trong bảng. */
export const EmptyRow = ({ cols, children }: { cols: number; children: ReactNode }) => (
  <tr>
    <td colSpan={cols} className="py-10! text-center text-mute">
      {children}
    </td>
  </tr>
);

/** Ô tìm kiếm có biểu tượng kính lúp. */
export const SearchInput = ({ className = '', ...p }: InputHTMLAttributes<HTMLInputElement>) => (
  <div className={'relative min-w-0 ' + className}>
    <Icon name="search" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-mute" />
    <input aria-label={p.placeholder} className="w-full pl-9" {...p} />
  </div>
);

export type Tone = 'neutral' | 'info' | 'ok' | 'warn' | 'danger' | 'accent';
const TONE: Record<Tone, string> = {
  neutral: 'bg-soft text-body',
  info: 'bg-brand-soft text-brand-strong',
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  danger: 'bg-danger-soft text-danger',
  accent: 'bg-violet-100 text-violet-800',
};

/** Nhãn trạng thái nhỏ. */
export const Badge = ({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) => (
  <span className={'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ' + TONE[tone]}>
    {children}
  </span>
);

/** Thanh tỷ lệ `value`/`max`; đầy thì chuyển xanh lá. */
export const Progress = ({ value, max, label }: { value: number; max: number; label: string }) => {
  const percent = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={percent}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-2 w-full overflow-hidden rounded-full bg-soft"
    >
      <div
        className={'h-full rounded-full ' + (percent >= 100 ? 'bg-emerald-500' : 'bg-linear-to-r from-teal-500 to-sky-500')}
        style={{ width: `${percent}%` }}
      />
    </div>
  );
};

/** Chữ cái đầu của hai từ cuối trong tên. */
const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((w) => w.charAt(0))
    .join('')
    .toUpperCase() || '?';
const AVATAR_COLORS = [
  'bg-teal-100 text-teal-800',
  'bg-sky-100 text-sky-800',
  'bg-amber-100 text-amber-900',
  'bg-rose-100 text-rose-800',
  'bg-lime-100 text-lime-900',
];
/** Mỗi tên luôn ra cùng một màu. */
const colorOf = (name: string) => AVATAR_COLORS[[...name].reduce((sum, c) => sum + c.charCodeAt(0), 0) % AVATAR_COLORS.length];
export const Avatar = ({ name }: { name: string }) => (
  <span
    aria-hidden="true"
    title={name}
    className={'inline-flex size-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ' + colorOf(name)}
  >
    {initials(name)}
  </span>
);

/** Một người: ảnh chữ cái và họ tên. */
export const Person = ({ name }: { name: string }) => (
  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
    <Avatar name={name} />
    {name}
  </span>
);

/** Màu của ô biểu tượng trên thẻ số liệu. */
const STAT_TONE = {
  teal: 'bg-teal-100 text-teal-800',
  sky: 'bg-sky-100 text-sky-800',
  amber: 'bg-amber-100 text-amber-800',
  coral: 'bg-orange-100 text-orange-800',
};

/** Thẻ số liệu gọn: biểu tượng màu bên trái; nhãn, số lớn và phần phụ (`children`) bên phải.
    `alert` = đỏ (vượt ngưỡng). Có `onClick` thì cả thẻ là nút (nút lọc thì `pressed` = đang lọc); khi đó `children` chỉ được là chữ. */
export const StatCard = ({
  label,
  value,
  alert,
  icon,
  tone = 'teal',
  children,
  onClick,
  pressed,
  className = '',
}: {
  label: string;
  value: ReactNode;
  alert?: boolean;
  icon: IconName;
  tone?: keyof typeof STAT_TONE;
  children?: ReactNode;
  onClick?: () => void;
  pressed?: boolean;
  className?: string;
}) => {
  const box =
    'flex min-w-0 items-center gap-3 rounded-2xl border px-4 py-3 shadow-card phone:not-in-[.stat-trio]:gap-2 phone:not-in-[.stat-trio]:px-2.5 phone:in-[.stat-trio]:gap-1.5 phone:in-[.stat-trio]:px-2 ' +
    (alert ? 'border-danger/30 bg-danger-soft ' : 'border-line bg-white ') +
    className;
  const Part = onClick ? 'span' : 'div'; // bên trong nút chỉ được dùng thẻ chữ
  const body = (
    <>
      <span
        className={
          'inline-flex size-10 shrink-0 items-center justify-center rounded-xl phone:not-in-[.stat-trio]:size-9 phone:in-[.stat-trio]:size-7 phone:in-[.stat-trio]:rounded-lg ' +
          (alert ? 'bg-white text-danger' : STAT_TONE[tone])
        }
      >
        <Icon name={icon} size={20} />
      </span>
      <Part className="block w-full min-w-0 flex-1 text-left">
        <Part className={'block text-xs font-medium phone:text-[11px] phone:leading-tight ' + (alert ? 'text-danger' : 'text-mute')}>
          {label}
        </Part>
        <Part className={'block text-xl leading-tight font-bold wrap-break-word tabular-nums ' + (alert ? 'text-danger' : '')}>
          {value}
        </Part>
        {children && <Part className="mt-0.5 block phone:leading-tight phone:*:text-[11px]">{children}</Part>}
      </Part>
    </>
  );
  if (!onClick) return <div className={box}>{body}</div>;
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={
        box +
        ' justify-start font-normal text-ink hover:border-brand ' +
        (alert ? 'hover:bg-danger-soft' : 'hover:bg-white') +
        (pressed ? ' ring-2 ring-brand' : '')
      }
    >
      {body}
    </button>
  );
};

/** Hàng các thẻ số liệu. Điện thoại và khi hẹp hơn `lg`: hai thẻ một hàng, thẻ lẻ cuối chiếm cả hàng. Rộng hơn:
    chia đều bề ngang, thiếu chỗ thì xuống hàng và thẻ cuối giãn cho kín hàng. */
export const statGridClass =
  'mb-3 flex flex-wrap gap-3 *:flex-[1_1_12rem] phone:grid phone:grid-cols-2 phone:gap-2 max-lg:grid max-lg:grid-cols-2 ' +
  'max-lg:*:basis-auto max-lg:[&>*:last-child:nth-child(odd)]:col-span-2';
/** `trio` (trang Kho): điện thoại ba thẻ một hàng, thẻ thu gọn hơn. */
const statTrioClass = 'stat-trio mb-3 flex flex-wrap gap-3 *:flex-[1_1_12rem] phone:grid phone:grid-cols-3 phone:gap-1.5';
export const StatGrid = ({ children, trio }: { children: ReactNode; trio?: boolean }) => (
  <div className={trio ? statTrioClass : statGridClass}>{children}</div>
);

/** Phần tử tự xử lý cú bấm; `data-no-row-click` đánh dấu ô trong dòng không kích hoạt dòng. */
const OWN_CLICK = 'a, button, input, select, textarea, label, [data-no-row-click]';
/** Cho cả dòng bảng bấm được: `<tr {...rowClick(mở)}>`. Bàn phím dùng nút hoặc liên kết sẵn có trong dòng.
    Có `href` thì Ctrl/⌘/Shift + bấm hoặc nút giữa mở thẻ mới. Đang bôi đen chữ thì không làm gì. */
export function rowClick(open: () => void, href?: string) {
  const own = (e: MouseEvent) => !!(e.target as Element).closest(OWN_CLICK);
  const newTab = () => {
    window.open(href, '_blank', 'noopener');
  };
  return {
    'data-row-click': true,
    onClick: (e: MouseEvent) => {
      if (own(e) || window.getSelection()?.toString()) return;
      if (href && (e.ctrlKey || e.metaKey || e.shiftKey)) newTab();
      else open();
    },
    // Chặn chế độ tự cuộn của nút giữa để còn mở thẻ mới
    onMouseDown: href
      ? (e: MouseEvent) => {
          if (e.button === 1 && !own(e)) e.preventDefault();
        }
      : undefined,
    onAuxClick: href
      ? (e: MouseEvent) => {
          if (e.button === 1 && !own(e)) newTab();
        }
      : undefined,
  };
}

/** Tùy chọn cho <Select>/<Combo> từ danh mục. */
export const materialOptions = (list: { id: number; code: string; name: string }[]) =>
  list.map((m) => ({ value: m.id, label: `${m.code} — ${m.name}` }));
export const locationOptions = (list: { id: number; code: string }[]) => list.map((l) => ({ value: l.id, label: l.code }));

/* ---- Lớp Tailwind dùng chung cho các biến thể lặp lại ---- */

/** Lưới biểu mẫu tối đa hai cột, tự về một cột khi khung hẹp (mỗi cột ít nhất 15rem và 40% khung nên không bao giờ thành ba). */
export const formGridClass = 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(15rem,40%)),1fr))] gap-x-4';
/** Hàng ngang các điều khiển. */
export const rowClass = 'my-2 flex items-center gap-2';
/** Khung trắng có viền: thẻ, bảng, biểu mẫu. */
export const panelClass = 'rounded-2xl border border-line bg-white shadow-card';
/** Nút phụ: nền trắng, viền xám. */
export const secondaryButtonClass = 'border border-line-strong bg-white text-ink hover:border-brand hover:bg-soft';
/** Nút dạng liên kết trong bảng. */
export const linkButtonClass =
  'min-h-8 bg-transparent px-2.5 py-1 whitespace-nowrap text-brand hover:bg-brand-soft hover:text-brand-strong';
/** Nút chữ nằm trong dòng (mã vật tư, "Trả lời"). */
export const textButtonClass =
  'min-h-0 justify-start rounded-md bg-transparent p-0 text-left text-brand hover:bg-transparent hover:underline';
/** Liên kết trông như nút dạng liên kết trong bảng. */
export const rowLinkClass =
  'inline-flex min-h-8 items-center gap-1.5 rounded-full px-2.5 font-medium whitespace-nowrap hover:bg-brand-soft hover:no-underline touch:min-h-11';
/** Nút quay về (liên kết chỉ có mũi tên, viền tròn). */
export const backLinkClass =
  'inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-line bg-white text-body shadow-card transition-colors hover:border-brand hover:bg-soft hover:text-ink hover:no-underline touch:size-11';
/** Nút chỉ có biểu tượng. */
export const iconButtonClass = 'size-9 shrink-0 bg-transparent p-0 text-mute hover:bg-soft hover:text-ink touch:size-11';
/** Thao tác chỉ có biểu tượng trong dòng bảng (nút hoặc liên kết); luôn kèm `aria-label` và `title`. */
export const rowIconClass =
  'inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-transparent p-0 text-brand hover:bg-brand-soft hover:text-brand-strong hover:no-underline touch:size-11';

/** Hàng nút lọc: điện thoại luôn một hàng, tràn thì vuốt ngang. */
export const chipRowClass = 'phone:w-full phone:flex-nowrap phone:overflow-x-auto phone:[scrollbar-width:none] phone:*:shrink-0';
/** Nút lọc dạng viên thuốc (chọn một trong nhiều). */
export const chipClass = (active: boolean) =>
  'min-h-8 rounded-full border px-3 py-1 text-[13px] whitespace-nowrap touch:min-h-11 ' +
  (active ? 'border-brand bg-brand text-white hover:bg-brand-strong' : 'border-line bg-white text-body hover:border-brand hover:bg-soft');

/** Màu của từng trạng thái dòng PO, theo thứ tự các bước. Dùng chung cho biểu đồ phân bố, chấm màu trong menu lọc
    và nhãn trạng thái, để một trạng thái luôn mang một màu. Bộ màu đã kiểm tra: hai bước liền nhau vẫn phân biệt được
    với người mù màu đỏ-lục; màu nhạt luôn đi kèm chữ (nhãn, chú thích) nên không chỉ dựa vào màu. */
export const STATUS_FILL: Record<string, string> = {
  pending: '#f47230',
  inquiry: '#00b894',
  prototyping: '#257de0',
  in_production: '#ee7fac',
  half_delivery: '#f2a600',
  delivered: '#008a17',
};
const STATUS_COLOR: Record<string, string> = {
  pending: 'bg-orange-100 text-orange-900',
  inquiry: 'bg-emerald-100 text-emerald-900',
  prototyping: 'bg-blue-100 text-blue-900',
  in_production: 'bg-pink-100 text-pink-900',
  half_delivery: 'bg-amber-100 text-amber-900',
  delivered: 'bg-green-100 text-green-900',
};
/** Nhãn trạng thái dòng PO. */
export const statusClass = (status: string) =>
  'inline-block rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ' + (STATUS_COLOR[status] ?? 'bg-soft');

/** Một bình luận; `reply` = trả lời (thụt vào, viền xanh). */
export const commentClass = (reply = false) =>
  'my-2 rounded-2xl px-3.5 py-2.5 ' + (reply ? 'ml-8 border-l-[3px] border-brand bg-brand-soft/60' : 'bg-soft/70');
