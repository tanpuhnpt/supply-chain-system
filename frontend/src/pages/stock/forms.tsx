/* Trang Kho: nhập kho, xuất kho và kiểm kê. Mỗi màn hai cột: biểu mẫu theo bước bên trái, khung bối cảnh bên phải
   (danh sách để bấm chọn khi chưa chọn gì, tồn theo từng chỗ khi đã chọn). Điện thoại: khung bối cảnh nằm trên. */
import { useEffect, useState, type ReactNode } from 'react';
import { get, getPage, post, STATUS_LABEL, whileActive } from '../../api';
import type { Balance, LineStatus, Location, Material, MaterialDetail, MaterialLine, ReceivableLine } from '../../types';
import { useI18n } from '../../i18n';
import { Icon, type IconName } from '../../icons';
import {
  Combo,
  ErrorMsg,
  Field,
  Num,
  OkMsg,
  SearchInput,
  Select,
  formGridClass,
  locationOptions,
  materialOptions,
  panelClass,
  secondaryButtonClass,
  textButtonClass,
  useAction,
} from '../../ui';

export type DocSource = import('../documents/CreateDoc').DocSource;
/** Cộng trừ số lượng rồi làm tròn, để số lẻ không ra đuôi kiểu 0.30000000000000004. */
export const add = (a: number, b: number) => Number((a + b).toFixed(6));

/** So tên vị trí cụ thể như máy chủ: không phân biệt hoa thường, khoảng trắng thừa. */
const samePosition = (a: string, b: string) => {
  const norm = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
  return norm(a) === norm(b);
};

/** `material`: vật tư đang mở; các biểu mẫu chỉ hiện dữ liệu của vật tư đó. */
export interface FormProps {
  material: MaterialDetail | null;
  onDone: () => void;
  onLabel: (materialId: number) => void;
  onDocument: (from: DocSource) => void;
}

/* ---------- Khung dùng chung ---------- */

type Tone = 'in' | 'out' | 'count';
/** Màu riêng mỗi màn: nhập xanh lá, xuất cam, kiểm kê xanh dương. */
const TONE: Record<Tone, { badge: string; bar: string; button: string }> = {
  in: { badge: 'bg-ok-soft text-ok', bar: 'bg-emerald-500', button: 'bg-emerald-700 hover:bg-emerald-800' },
  out: { badge: 'bg-warn-soft text-warn', bar: 'bg-amber-500', button: 'bg-amber-700 hover:bg-amber-800' },
  count: { badge: 'bg-sky-100 text-sky-800', bar: 'bg-sky-500', button: 'bg-sky-700 hover:bg-sky-800' },
};

/** Hai cột tự xuống hàng khi hẹp (khung bối cảnh lên trên). */
function Workbench({ form, context }: { form: ReactNode; context: ReactNode }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,21rem),1fr))] items-start gap-4">
      <div className={panelClass + ' order-2 min-w-0 p-5 lg:order-1 phone:p-4'}>{form}</div>
      <div className="order-1 flex min-w-0 flex-col gap-4 lg:order-2">{context}</div>
    </div>
  );
}

function Heading({ tone, icon, title, sub }: { tone: Tone; icon: IconName; title: string; sub: string }) {
  return (
    <div className="mb-3 flex items-center gap-3">
      <span className={'grid size-10 shrink-0 place-items-center rounded-xl ' + TONE[tone].badge}>
        <Icon name={icon} size={20} />
      </span>
      <div className="min-w-0">
        <h2 className="m-0">{title}</h2>
        <p className="text-xs text-mute">{sub}</p>
      </div>
    </div>
  );
}

/** Một bước của biểu mẫu, đánh số; bước chưa tới thì mờ. */
function Step({
  n,
  label,
  tone,
  active = true,
  children,
}: {
  n: number;
  label: string;
  tone: Tone;
  active?: boolean;
  children: ReactNode;
}) {
  return (
    <section className={'border-t border-line pt-3 first-of-type:border-t-0 first-of-type:pt-0 ' + (active ? '' : 'opacity-50')}>
      <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold text-ink">
        <span className={'grid size-6 place-items-center rounded-full text-xs tabular-nums ' + TONE[tone].badge}>{n}</span>
        {label}
      </h3>
      {children}
    </section>
  );
}

const Card = ({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) => (
  <div className={panelClass + ' p-4'}>
    <div className="mb-2 flex items-center justify-between gap-2">
      <h3 className="m-0 text-sm font-semibold text-ink">{title}</h3>
      {action}
    </div>
    {children}
  </div>
);

/** Trạng thái trống có hướng dẫn, thay cho khoảng trắng. */
const Empty = ({ icon, children }: { icon: IconName; children: ReactNode }) => (
  <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-line-strong px-4 py-8 text-center text-sm text-mute">
    <Icon name={icon} size={28} />
    {children}
  </div>
);

/** Thanh hai lớp: phần đã có và phần sắp thêm (hoặc bớt); phần vượt `max` tô đỏ. */
function Bar({ base, delta, max, tone }: { base: number; delta: number; max: number; tone: Tone }) {
  const pct = (v: number) => (max > 0 ? Math.max(0, Math.min(100, (v / max) * 100)) : 0);
  const after = add(base, delta);
  const over = after > max;
  return (
    <div className="relative h-3 w-full overflow-hidden rounded-full bg-soft" aria-hidden>
      <div
        className={'absolute inset-y-0 left-0 rounded-full opacity-40 ' + TONE[tone].bar}
        style={{ width: `${pct(Math.max(base, after))}%` }}
      />
      <div
        className={'absolute inset-y-0 left-0 rounded-full ' + (over ? 'bg-danger' : TONE[tone].bar)}
        style={{ width: `${pct(Math.min(base, after))}%` }}
      />
    </div>
  );
}

/** Số lớn kèm nhãn, dùng trong khung bối cảnh. */
const Figure = ({ label, value, className = '' }: { label: string; value: ReactNode; className?: string }) => (
  <div className="min-w-0">
    <div className="text-xs text-mute">{label}</div>
    <div className={'text-xl font-semibold tabular-nums text-ink ' + className}>{value}</div>
  </div>
);

const actionsClass = 'mt-4 flex flex-wrap gap-2 phone:*:flex-[1_1_12rem]';
const tileClass = (active: boolean) =>
  'w-full rounded-xl border bg-white px-3 py-2.5 text-left font-normal text-body shadow-none transition hover:-translate-y-px hover:border-brand hover:bg-white ' +
  (active ? 'border-brand ring-2 ring-brand-soft' : 'border-line');
const quickClass = 'mt-1 h-auto px-2.5 py-1 text-xs ' + secondaryButtonClass;

/** Tồn theo từng chỗ của một vật tư; bấm một chỗ để chọn. */
function PlaceList({
  balances,
  unit,
  picked,
  onPick,
}: {
  balances: MaterialDetail['balances'];
  unit: string | null;
  picked?: (b: MaterialDetail['balances'][number]) => boolean;
  onPick?: (b: MaterialDetail['balances'][number]) => void;
}) {
  const { tx } = useI18n();
  const list = balances.filter((b) => b.qty !== 0);
  if (!list.length) return <p className="text-xs text-mute">{tx('Chưa có tồn ở chỗ nào.')}</p>;
  return (
    <ul className="flex flex-col gap-1.5">
      {list.map((b) => (
        <li key={`${b.location_id}|${b.position ?? ''}`}>
          <button
            type="button"
            disabled={!onPick}
            className={tileClass(!!picked?.(b)) + ' flex items-center justify-between gap-2 disabled:opacity-100'}
            onClick={() => onPick?.(b)}
          >
            <span className="min-w-0 truncate">
              <strong className="text-ink">{b.location_code}</strong> · {b.position ?? tx('chưa ghi vị trí')}
            </span>
            <span className="shrink-0 font-semibold tabular-nums text-ink">
              {b.qty} {unit ?? ''}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/* ---------- Nhập kho ---------- */

/** Số dòng PO tải mỗi lần ở danh sách chờ nhận. */
const LINE_STEP = 50;

interface Recent {
  txnId: number;
  materialId: number;
  label: string;
  qty: number;
  place: string;
}

export function Inbound({ locations, material, onDone, onLabel, onDocument }: FormProps & { locations: Location[] }) {
  const { tx } = useI18n();
  const [search, setSearch] = useState('');
  const [found, setFound] = useState<{ items: ReceivableLine[]; hasMore: boolean }>({ items: [], hasMore: false });
  const [line, setLine] = useState<ReceivableLine | null>(null);
  const [f, setF] = useState<{ location_id: number | null; position: string; qty: number | null; note: string }>({
    location_id: null,
    position: '',
    qty: null,
    note: '',
  });
  const { error, busy, run } = useAction();
  const [ok, setOk] = useState('');
  const [recent, setRecent] = useState<Recent[]>([]); // giao dịch nhập trong phiên này, mới nhất trước
  const [stock, setStock] = useState<MaterialDetail | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(
    () =>
      whileActive(
        getPage<ReceivableLine>(
          `/stock/receivable-lines?q=${encodeURIComponent(search)}${material ? `&material_id=${material.id}` : ''}`,
          LINE_STEP,
        ),
        setFound,
      ),
    [search, version],
  );
  useEffect(() => {
    setStock(null);
    if (line) return whileActive(get<MaterialDetail>(`/stock/material?id=${line.material_id}`), setStock);
  }, [line?.material_id, version]);
  const remaining = line ? Math.max(0, add(line.contract_qty, -line.received_qty)) : 0;
  const location = locations.find((l) => l.id === f.location_id);
  const place = f.position.trim();
  const here = stock?.balances.filter((b) => b.location_id === f.location_id) ?? [];
  const atPlace = here.filter((b) => !place || samePosition(b.position ?? '', place)).reduce((sum, b) => add(sum, b.qty), 0);
  const qty = f.qty ?? 0;

  const submit = () =>
    run(async () => {
      if (!line || !location) return;
      setOk('');
      const r = await post<{ transaction: { id: number }; received_qty: number; line_status: LineStatus }>('/stock/inbound', {
        ...f,
        po_line_id: line.id,
      });
      setOk(tx('Đã nhập kho. Số đã nhận: {n}, trạng thái dòng: {status}', { n: r.received_qty, status: tx(STATUS_LABEL[r.line_status]) }));
      setRecent((list) =>
        [
          {
            txnId: r.transaction.id,
            materialId: line.material_id,
            label: `${line.po_number} / ${line.line_code} — ${line.material_name}`,
            qty,
            place: `${location.code} · ${place}`,
          },
          ...list,
        ].slice(0, 5),
      );
      setLine(r.line_status === 'delivered' ? null : { ...line, received_qty: r.received_qty });
      setF({ ...f, position: '', qty: null, note: '' });
      setVersion((v) => v + 1);
      onDone();
    });

  const lineList = (
    <Card title={tx('Dòng PO chờ nhận')}>
      <SearchInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tx('Gõ mã PO, mã dòng hoặc tên vật tư…')} />
      <ul className="mt-2 flex max-h-[28rem] flex-col gap-1.5 overflow-y-auto">
        {found.items.map((l) => (
          <li key={l.id}>
            <button type="button" className={tileClass(false)} onClick={() => setLine(l)}>
              <div className="flex items-baseline justify-between gap-2">
                <strong className="truncate text-ink">
                  {l.po_number} / {l.line_code}
                </strong>
                <span className="shrink-0 text-xs tabular-nums">
                  {l.received_qty}/{l.contract_qty} {l.unit ?? ''}
                </span>
              </div>
              <div className="mb-1.5 truncate text-xs">{l.material_name}</div>
              <Bar base={l.received_qty} delta={0} max={l.contract_qty} tone="in" />
            </button>
          </li>
        ))}
      </ul>
      {found.items.length === 0 && (
        <Empty icon="download">{material ? tx('Vật tư này không có dòng PO nào đang chờ nhận.') : tx('Không có dòng PO nào khớp.')}</Empty>
      )}
      {found.hasMore && <p className="mt-2 text-xs text-mute">{tx('Còn nhiều dòng nữa, gõ thêm để thu hẹp.')}</p>}
    </Card>
  );

  const lineCard = line && (
    <Card
      title={`${line.po_number} / ${line.line_code}`}
      action={
        <button className={textButtonClass} onClick={() => setLine(null)}>
          {tx('Đổi dòng')}
        </button>
      }
    >
      <p className="mb-3 text-sm text-body">{line.material_name}</p>
      <div className="mb-2 grid grid-cols-3 gap-2">
        <Figure label={tx('Hợp đồng')} value={line.contract_qty} />
        <Figure label={tx('Đã nhận')} value={line.received_qty} />
        <Figure
          label={tx('Sau khi nhập')}
          value={add(line.received_qty, qty)}
          className={add(line.received_qty, qty) > line.contract_qty ? 'text-danger' : ''}
        />
      </div>
      <Bar base={line.received_qty} delta={qty} max={line.contract_qty} tone="in" />
      <p className="mt-2 text-xs text-mute" data-preview>
        {tx('Còn thiếu theo hợp đồng: {n}', { n: remaining })}
        {qty > remaining && <strong className="text-danger"> {tx('(vượt hợp đồng {n})', { n: add(qty, -remaining) })}</strong>}
      </p>
      {stock && (
        <>
          <h4 className="mt-4 mb-1.5 text-xs font-semibold text-body">
            {tx('Tồn hiện có (tổng {n}) · bấm để nhập vào chỗ đó', { n: stock.total_qty })}
          </h4>
          <PlaceList
            balances={stock.balances}
            unit={line.unit}
            picked={(b) => b.location_id === f.location_id && samePosition(b.position ?? '', place)}
            onPick={(b) => setF({ ...f, location_id: b.location_id, position: b.position ?? '' })}
          />
        </>
      )}
    </Card>
  );

  const recentCard = recent.length > 0 && (
    <Card title={tx('Vừa nhập trong phiên này')}>
      <ul className="flex flex-col divide-y divide-line">
        {recent.map((r, i) => (
          <li key={r.txnId} className="flex flex-wrap items-center gap-2 py-2 text-sm">
            <div className="min-w-0 flex-1">
              <div className="truncate text-ink">{r.label}</div>
              <div className="text-xs text-mute">
                +{r.qty} · {r.place}
              </div>
            </div>
            <button className={quickClass} onClick={() => onLabel(r.materialId)}>
              <Icon name="printer" />
              {tx('In nhãn QR')}
            </button>
            <button
              className={(i === 0 ? '' : secondaryButtonClass + ' ') + 'mt-1 h-auto px-2.5 py-1 text-xs'}
              onClick={() => onDocument({ docType: 'inbound', ids: [r.txnId] })}
            >
              <Icon name="document" />
              {tx('Phiếu nhập PDF')}
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );

  return (
    <Workbench
      context={
        <>
          {line ? lineCard : lineList}
          {recentCard}
        </>
      }
      form={
        <>
          <Heading tone="in" icon="download" title={tx('Nhập kho theo dòng PO')} sub={tx('Chọn dòng PO, nơi cất và số lượng thực nhận.')} />
          <Step n={1} tone="in" label={tx('Dòng PO')}>
            {line ? (
              <p className="my-2 text-sm text-ink">
                <strong>
                  {line.po_number} / {line.line_code}
                </strong>{' '}
                — {line.material_name}
              </p>
            ) : (
              <p className="my-2 text-sm text-mute">{tx('Chọn một dòng trong danh sách chờ nhận.')}</p>
            )}
          </Step>
          <Step n={2} tone="in" label={tx('Nơi cất')} active={!!line}>
            <div className={formGridClass}>
              <Field label={tx('Vị trí kho')}>
                <Select value={f.location_id} onChange={(v) => setF({ ...f, location_id: v })} options={locationOptions(locations)} />
              </Field>
              <Field label={tx('Vị trí cụ thể *')}>
                <input
                  list="inbound-positions"
                  placeholder={tx('VD: hàng 2, kệ 3, tầng 1')}
                  maxLength={200}
                  value={f.position}
                  onChange={(e) => setF({ ...f, position: e.target.value })}
                />
                <datalist id="inbound-positions">{here.map((b) => b.position && <option key={b.position} value={b.position} />)}</datalist>
              </Field>
            </div>
            {stock && location && (
              <p className="text-xs text-mute">
                {tx('Tồn dự kiến tại {place}: {a} → {b}.', {
                  place: place ? `${location.code} · ${place}` : location.code,
                  a: atPlace,
                  b: add(atPlace, qty),
                })}
              </p>
            )}
          </Step>
          <Step n={3} tone="in" label={tx('Số lượng')} active={!!line}>
            <div className={formGridClass}>
              <Field label={tx('Số lượng thực nhận')}>
                <Num value={f.qty} onChange={(v) => setF({ ...f, qty: v })} />
                {line && remaining > 0 && (
                  <button type="button" className={quickClass + ' self-start'} onClick={() => setF({ ...f, qty: remaining })}>
                    {tx('Nhận đủ ({n})', { n: remaining })}
                  </button>
                )}
              </Field>
              <Field label={tx('Ghi chú')}>
                <input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
              </Field>
            </div>
          </Step>
          <ErrorMsg error={error} />
          <OkMsg>{ok}</OkMsg>
          <div className={actionsClass}>
            <button className={TONE.in.button} disabled={busy || !line || !f.location_id || !place || !(qty > 0)} onClick={submit}>
              <Icon name="download" />
              {tx('Ghi nhập kho')}
            </button>
          </div>
        </>
      }
    />
  );
}

/* ---------- Xuất kho ---------- */

type PlaceKey = string;
const keyOf = (b: { material_id: number | null; location_id: number | null; position: string | null }): PlaceKey =>
  JSON.stringify([b.material_id, b.location_id, b.position]);

interface CartItem {
  balance: Balance;
  po_line_id: number | null;
  po_label: string | null;
  qty: number;
  note: string;
}

export function Outbound({ material, onDone, onDocument }: FormProps) {
  const { tx } = useI18n();
  const [balances, setBalances] = useState<{ items: Balance[]; hasMore: boolean }>({ items: [], hasMore: false });
  const [search, setSearch] = useState('');
  const [selKey, setSelKey] = useState<PlaceKey | null>(null);
  const [lines, setLines] = useState<MaterialLine[]>([]);
  const [f, setF] = useState<{ po_line_id: number | null; qty: number | null; note: string }>({ po_line_id: null, qty: null, note: '' });
  const [cart, setCart] = useState<CartItem[]>([]);
  const { error, busy, run, setError } = useAction();
  const [ok, setOk] = useState('');
  const [doneIds, setDoneIds] = useState<number[]>([]);
  const load = () =>
    getPage<Balance>(`/stock/balances${material ? `?material_id=${material.id}` : ''}`, 1000).then((r) =>
      setBalances({ items: r.items.filter((b) => b.qty > 0), hasMore: r.hasMore }),
    );
  useEffect(() => {
    void load();
  }, []);
  const sel = balances.items.find((b) => keyOf(b) === selKey) ?? null;
  useEffect(() => {
    setLines([]);
    if (sel) return whileActive(get<MaterialLine[]>(`/stock/material-lines?material_id=${sel.material_id}`), setLines);
  }, [sel?.material_id]);
  /** Số đã đưa vào phiếu: của một chỗ, và của cả vật tư. */
  const inCart = (k: PlaceKey) => cart.filter((c) => keyOf(c.balance) === k).reduce((s, c) => add(s, c.qty), 0);
  const inCartMaterial = (id: number) => cart.filter((c) => c.balance.material_id === id).reduce((s, c) => add(s, c.qty), 0);
  const available = sel ? add(sel.qty, -inCart(keyOf(sel))) : 0;
  const qty = f.qty ?? 0;
  const totalAfter = sel ? add(add(sel.total_qty, -inCartMaterial(sel.material_id)), -qty) : 0;
  const low = sel && sel.min_qty !== null && totalAfter <= sel.min_qty;

  const q = search.trim().toLowerCase();
  const shown = q
    ? balances.items.filter((b) =>
        [b.material_code, b.material_name, b.location_code ?? '', b.position ?? ''].some((s) => s.toLowerCase().includes(q)),
      )
    : balances.items;

  const addToCart = () => {
    if (!sel || !(qty > 0) || qty > available) return;
    const po = lines.find((l) => l.id === f.po_line_id);
    setCart([
      ...cart,
      { balance: sel, po_line_id: f.po_line_id, po_label: po ? `${po.po_number} / ${po.line_code}` : null, qty, note: f.note },
    ]);
    setF({ po_line_id: null, qty: null, note: '' });
    setSelKey(null);
    setOk('');
    setDoneIds([]);
  };

  /** Ghi lần lượt từng dòng; dòng lỗi và các dòng sau ở lại trong phiếu để sửa rồi ghi tiếp. */
  const submit = () =>
    run(async () => {
      setOk('');
      setDoneIds([]);
      const ids: number[] = [];
      let left = cart;
      try {
        for (const c of cart) {
          const r = await post<{ id: number }>('/stock/outbound', {
            material_id: c.balance.material_id,
            location_id: c.balance.location_id,
            position: c.balance.position,
            po_line_id: c.po_line_id,
            qty: c.qty,
            note: c.note,
          });
          ids.push(r.id);
          left = left.slice(1);
        }
      } finally {
        setCart(left);
        setDoneIds(ids);
        if (ids.length) {
          setOk(tx('Đã xuất kho {n} dòng', { n: ids.length }));
          void load();
          onDone();
        }
      }
    });

  const placeGrid = (
    <Card title={tx('Chỗ đang có hàng')}>
      <SearchInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tx('Gõ mã, tên vật tư hoặc vị trí…')} />
      <ul className="mt-2 grid max-h-[30rem] grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-1.5 overflow-y-auto">
        {shown.slice(0, 120).map((b) => {
          const k = keyOf(b);
          const left = add(b.qty, -inCart(k));
          return (
            <li key={k}>
              <button
                type="button"
                disabled={left <= 0}
                className={tileClass(k === selKey) + ' h-full disabled:opacity-50'}
                onClick={() => {
                  setSelKey(k);
                  if (sel?.material_id !== b.material_id) setF({ ...f, po_line_id: null });
                  setError('');
                }}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <strong className="truncate text-ink">{b.material_code}</strong>
                  <span className="shrink-0 font-semibold tabular-nums text-ink">
                    {left} {b.unit ?? ''}
                  </span>
                </div>
                <div className="truncate text-xs">{b.material_name}</div>
                <div className="truncate text-xs text-mute">
                  {b.location_code ?? '—'} · {b.position ?? tx('chưa ghi vị trí')}
                  {b.is_low && <span className="ml-1 text-warn">· {tx('tồn thấp')}</span>}
                </div>
              </button>
            </li>
          );
        })}
      </ul>
      {shown.length === 0 && (
        <Empty icon="truck">{material ? tx('Vật tư này không còn tồn để xuất.') : tx('Không có chỗ nào khớp.')}</Empty>
      )}
      {shown.length > 120 && <p className="mt-2 text-xs text-mute">{tx('Còn nhiều chỗ nữa, gõ thêm để thu hẹp.')}</p>}
    </Card>
  );

  const cartCard = (cart.length > 0 || doneIds.length > 0) && (
    <Card title={tx('Phiếu xuất ({n} dòng)', { n: cart.length })}>
      {cart.length > 0 && (
        <ul className="flex flex-col divide-y divide-line">
          {cart.map((c, i) => (
            <li key={i} className="flex items-center gap-2 py-2 text-sm">
              <div className="min-w-0 flex-1">
                <div className="truncate text-ink">
                  {c.balance.material_code} — {c.balance.material_name}
                </div>
                <div className="truncate text-xs text-mute">
                  {c.balance.location_code ?? '—'} · {c.balance.position ?? tx('chưa ghi vị trí')}
                  {c.po_label && <> · {c.po_label}</>}
                </div>
              </div>
              <span className="font-semibold tabular-nums text-ink">−{c.qty}</span>
              <button
                className="size-8 shrink-0 bg-transparent p-0 text-mute hover:bg-soft hover:text-danger touch:size-11"
                aria-label={tx('Bỏ khỏi phiếu')}
                onClick={() => setCart(cart.filter((_, j) => j !== i))}
              >
                <Icon name="close" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className={actionsClass + ' mt-2'}>
        {cart.length > 0 && (
          <button className={TONE.out.button} disabled={busy} onClick={submit}>
            <Icon name="truck" />
            {tx('Ghi xuất kho ({n} dòng)', { n: cart.length })}
          </button>
        )}
        {doneIds.length > 0 && (
          <button className={secondaryButtonClass} onClick={() => onDocument({ docType: 'outbound', ids: doneIds })}>
            <Icon name="document" />
            {tx('Tạo phiếu xuất PDF')}
          </button>
        )}
      </div>
    </Card>
  );

  return (
    <Workbench
      context={placeGrid}
      form={
        <>
          <Heading tone="out" icon="truck" title={tx('Xuất kho')} sub={tx('Thêm từng chỗ vào phiếu rồi ghi một lần.')} />
          <Step n={1} tone="out" label={tx('Chỗ lấy hàng')}>
            {sel ? (
              <div className="my-2">
                <p className="text-sm text-ink">
                  <strong>{sel.material_code}</strong> — {sel.material_name}
                </p>
                <p className="mb-3 text-xs text-mute">
                  {sel.location_code} · {sel.position ?? tx('chưa ghi vị trí')}
                </p>
                <div className="mb-2 grid grid-cols-3 gap-2">
                  <Figure label={tx('Tồn ở chỗ này')} value={available} />
                  <Figure label={tx('Sau khi xuất')} value={add(available, -qty)} className={qty > available ? 'text-danger' : ''} />
                  <Figure label={tx('Tổng tồn sau xuất')} value={totalAfter} className={low ? 'text-warn' : ''} />
                </div>
                <Bar base={available} delta={-qty} max={sel.qty} tone="out" />
                {low && <p className="mt-2 text-xs text-warn">{tx('Tổng tồn sẽ chạm ngưỡng tồn thấp ({n}).', { n: sel.min_qty ?? 0 })}</p>}
              </div>
            ) : (
              <p className="my-2 text-sm text-mute">{tx('Bấm một chỗ đang có hàng trong danh sách.')}</p>
            )}
          </Step>
          <Step n={2} tone="out" label={tx('Số lượng')} active={!!sel}>
            <div className={formGridClass}>
              <Field label={tx('Số lượng xuất')}>
                <Num value={f.qty} onChange={(v) => setF({ ...f, qty: v })} disabled={!sel} />
                {sel && available > 0 && (
                  <button type="button" className={quickClass + ' self-start'} onClick={() => setF({ ...f, qty: available })}>
                    {tx('Xuất hết ({n})', { n: available })}
                  </button>
                )}
              </Field>
              <Field label={tx('Dòng PO (nếu có)')}>
                <Select
                  value={f.po_line_id}
                  onChange={(v) => setF({ ...f, po_line_id: v })}
                  placeholder={tx('— không gắn —')}
                  disabled={!sel}
                  options={lines.map((l) => ({ value: l.id, label: `${l.po_number} / ${l.line_code}` }))}
                />
              </Field>
            </div>
            {sel && qty > available && <p className="text-xs text-danger">{tx('Vượt tồn ({n})', { n: available })}</p>}
            <Field label={tx('Ghi chú')}>
              <input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} disabled={!sel} />
            </Field>
          </Step>
          <div className={actionsClass}>
            <button className={secondaryButtonClass} disabled={!sel || !(qty > 0) || qty > available} onClick={addToCart}>
              <Icon name="plus" />
              {tx('Thêm vào phiếu')}
            </button>
          </div>
          <ErrorMsg error={error} />
          <OkMsg>{ok}</OkMsg>
          {cartCard && <div className="mt-4">{cartCard}</div>}
        </>
      }
    />
  );
}

/* ---------- Kiểm kê ---------- */

interface ExtraRow {
  location_id: number | null;
  position: string;
  qty: number | null;
}

export function Stocktake({ locations, material, onDone }: Pick<FormProps, 'material' | 'onDone'> & { locations: Location[] }) {
  const { tx } = useI18n();
  const [materials, setMaterials] = useState<{ items: Material[]; hasMore: boolean }>({ items: [], hasMore: false });
  const countable = material?.received ? material : null; // chỉ kiểm kê vật tư đã nhập kho theo PO
  const [materialId, setMaterialId] = useState<number | null>(countable?.id ?? null);
  const [detail, setDetail] = useState<MaterialDetail | null>(null);
  /** Số đếm theo chỗ đang có hàng, khóa `<location_id>|<position>`. */
  const [counts, setCounts] = useState<Record<string, number | null>>({});
  const [extras, setExtras] = useState<ExtraRow[]>([]);
  /** Kết quả lần ghi gần nhất: chênh lệch theo chỗ. */
  const [results, setResults] = useState<{ place: string; diff: number }[]>([]);
  const [version, setVersion] = useState(0);
  const { error, busy, run } = useAction();
  useEffect(() => {
    void getPage<Material>('/catalog/materials?received=1', 1000).then(setMaterials);
  }, []);
  useEffect(() => {
    setDetail(null);
    if (materialId) return whileActive(get<MaterialDetail>(`/stock/material?id=${materialId}`), setDetail);
  }, [materialId, version]);
  const choose = (id: number | null) => {
    setMaterialId(id);
    setCounts({});
    setExtras([]);
    setResults([]);
  };
  const places = detail?.balances.filter((b) => b.qty !== 0) ?? [];
  const rowKey = (b: { location_id: number; position: string | null }) => `${b.location_id}|${b.position ?? ''}`;
  const locCode = (id: number | null) => locations.find((l) => l.id === id)?.code ?? '—';
  /** Tồn hệ thống của một chỗ gõ tay (có thể trùng một chỗ đang có hàng). */
  const systemOf = (e: ExtraRow) =>
    detail?.balances.find((b) => b.location_id === e.location_id && samePosition(b.position ?? '', e.position.trim()))?.qty ?? 0;

  type Entry = { location_id: number; position: string | null; counted_qty: number; system: number; label: string };
  const entries: Entry[] = [
    ...places
      .filter((b) => counts[rowKey(b)] != null)
      .map((b) => ({
        location_id: b.location_id,
        position: b.position,
        counted_qty: counts[rowKey(b)]!,
        system: b.qty,
        label: `${b.location_code} · ${b.position ?? tx('chưa ghi vị trí')}`,
      })),
    ...extras
      .filter((e) => e.location_id && e.position.trim() && e.qty != null)
      .map((e) => ({
        location_id: e.location_id!,
        position: e.position.trim(),
        counted_qty: e.qty!,
        system: systemOf(e),
        label: `${locCode(e.location_id)} · ${e.position.trim()}`,
      })),
  ];
  const invalid = entries.some((e) => e.counted_qty < 0);
  const totalDiff = entries.reduce((s, e) => add(s, add(e.counted_qty, -e.system)), 0);
  const counted = places.filter((b) => counts[rowKey(b)] != null).length;

  /** Ghi lần lượt từng chỗ; dừng ở chỗ lỗi, các chỗ đã ghi vẫn giữ. */
  const submit = () =>
    run(async () => {
      const done: { place: string; diff: number }[] = [];
      try {
        for (const e of entries) {
          const r = await post<{ diff: number }>('/stock/stocktake', {
            material_id: materialId,
            location_id: e.location_id,
            position: e.position,
            counted_qty: e.counted_qty,
          });
          done.push({ place: e.label, diff: r.diff });
        }
      } finally {
        setResults(done);
        if (done.length) {
          setCounts({});
          setExtras([]);
          setVersion((v) => v + 1);
          onDone();
        }
      }
    });

  const diffText = (d: number) => (
    <span className={'tabular-nums font-semibold ' + (d > 0 ? 'text-ok' : d < 0 ? 'text-danger' : 'text-mute')}>{d > 0 ? `+${d}` : d}</span>
  );

  const choices = countable && !materials.items.some((m) => m.id === countable.id) ? [countable, ...materials.items] : materials.items;
  const selected = choices.find((m) => m.id === materialId);

  return (
    <div className={panelClass + ' p-5 phone:p-4'}>
      <Heading tone="count" icon="list" title={tx('Kiểm kê')} sub={tx('Chọn vật tư, đếm lần lượt từng chỗ rồi ghi một lần.')} />
      {material && !material.received && (
        <p className="mb-1 text-xs text-danger">
          {tx('Vật tư {code} chưa nhập kho theo PO nên chưa kiểm kê được.', { code: material.code })}
        </p>
      )}
      <Step n={1} tone="count" label={tx('Vật tư')}>
        <div className="max-w-xl">
          <Field label={tx('Vật tư')}>
            <Combo
              value={materialId}
              options={materialOptions(choices)}
              more={materials.hasMore}
              placeholder={tx('Gõ mã hoặc tên vật tư…')}
              onChange={(v) => choose(v)}
            />
          </Field>
        </div>
        {!materialId && <Empty icon="scan">{tx('Chọn vật tư ở trên, hoặc quét mã QR trên nhãn để mở thẳng vật tư cần kiểm.')}</Empty>}
      </Step>
      {materialId && (
        <Step n={2} tone="count" label={tx('Đếm từng chỗ')}>
          <div className="my-2 flex flex-wrap gap-x-6 gap-y-2">
            <Figure label={tx('Tổng tồn hệ thống')} value={detail ? `${detail.total_qty} ${selected?.unit ?? ''}` : '…'} />
            <Figure label={tx('Số chỗ đã đếm')} value={`${counted}/${places.length}`} />
            <Figure label={tx('Tổng chênh lệch')} value={diffText(totalDiff)} />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-mute">
                  <th className="py-2 font-medium">{tx('Chỗ')}</th>
                  <th className="py-2 text-right font-medium">{tx('Hệ thống')}</th>
                  <th className="w-36 py-2 font-medium">{tx('Đếm thực tế')}</th>
                  <th className="py-2 text-right font-medium">{tx('Chênh lệch')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {places.map((b) => {
                  const k = rowKey(b);
                  const c = counts[k];
                  return (
                    <tr key={k}>
                      <td className="py-2">
                        <strong className="text-ink">{b.location_code}</strong> · {b.position ?? tx('chưa ghi vị trí')}
                      </td>
                      <td className="py-2 text-right tabular-nums">{b.qty}</td>
                      <td className="py-1.5">
                        <Num aria-label={tx('Số đếm thực tế')} min={0} value={c} onChange={(v) => setCounts({ ...counts, [k]: v })} />
                      </td>
                      <td className="py-2 text-right">{c != null ? diffText(add(c, -b.qty)) : <span className="text-mute">—</span>}</td>
                    </tr>
                  );
                })}
                {extras.map((e, i) => {
                  const set = (change: Partial<ExtraRow>) => setExtras(extras.map((x, j) => (j === i ? { ...x, ...change } : x)));
                  const sys = e.location_id && e.position.trim() ? systemOf(e) : null;
                  return (
                    <tr key={`extra-${i}`}>
                      <td className="py-1.5">
                        <div className="flex gap-1.5">
                          <Select
                            aria-label={tx('Vị trí kho')}
                            className="w-28 shrink-0"
                            value={e.location_id}
                            onChange={(v) => set({ location_id: v })}
                            options={locationOptions(locations)}
                          />
                          <input
                            aria-label={tx('Tên vị trí cụ thể')}
                            placeholder={tx('VD: hàng 2, kệ 3, tầng 1')}
                            maxLength={200}
                            className="min-w-0 flex-1"
                            value={e.position}
                            onChange={(ev) => set({ position: ev.target.value })}
                          />
                        </div>
                      </td>
                      <td className="py-2 text-right tabular-nums">{sys ?? '—'}</td>
                      <td className="py-1.5">
                        <Num aria-label={tx('Số đếm thực tế')} min={0} value={e.qty} onChange={(v) => set({ qty: v })} />
                      </td>
                      <td className="py-2 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {sys !== null && e.qty != null ? diffText(add(e.qty, -sys)) : <span className="text-mute">—</span>}
                          <button
                            className="size-8 shrink-0 bg-transparent p-0 text-mute hover:bg-soft hover:text-danger touch:size-11"
                            aria-label={tx('Bỏ dòng này')}
                            onClick={() => setExtras(extras.filter((_, j) => j !== i))}
                          >
                            <Icon name="close" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {detail && places.length === 0 && extras.length === 0 && (
            <p className="mt-2 text-xs text-mute">{tx('Vật tư này đang không có tồn ở chỗ nào. Thêm chỗ đã đếm được bên dưới.')}</p>
          )}
          <button
            type="button"
            className={textButtonClass + ' mt-2'}
            onClick={() => setExtras([...extras, { location_id: null, position: '', qty: null }])}
          >
            <Icon name="plus" />
            {tx('+ Vị trí khác…')}
          </button>
        </Step>
      )}
      <ErrorMsg error={error} />
      {results.length > 0 && (
        <OkMsg>
          {tx('Đã ghi kiểm kê {n} chỗ.', { n: results.length })}{' '}
          {results.map((r, i) => (
            <span key={i} className="mr-3 whitespace-nowrap">
              {r.place}: {diffText(r.diff)}
            </span>
          ))}
        </OkMsg>
      )}
      <div className={actionsClass}>
        <button className={TONE.count.button} disabled={busy || !materialId || entries.length === 0 || invalid} onClick={submit}>
          <Icon name="check" />
          {entries.length > 0 ? tx('Ghi kiểm kê ({n} chỗ)', { n: entries.length }) : tx('Ghi kiểm kê')}
        </button>
      </div>
    </div>
  );
}
