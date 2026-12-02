import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { get, getPage, post, fmtDate, openPdf, errorText, STATUS_LABEL } from '../api';
import type {
  Balance,
  Doc,
  LineStatus,
  Location,
  Material,
  MaterialDetail,
  MaterialLine,
  ReceivableLine,
  StockStats,
  StockTransaction,
} from '../types';
import { useAuth } from '../auth';
import { msg, useI18n, type UiText } from '../i18n';
import { Icon } from '../icons';
import {
  Badge,
  Combo,
  EmptyRow,
  ErrorMsg,
  Field,
  Num,
  OkMsg,
  Pagination,
  SearchInput,
  Select,
  StatCard,
  StatGrid,
  TableCard,
  Tabs,
  chipClass,
  formGridClass,
  locationOptions,
  materialOptions,
  panelClass,
  rowClick,
  secondaryButtonClass,
  textButtonClass,
  useAction,
  usePaged,
  usePhone,
  type ComboOption,
  type Tone,
} from '../ui';
import { MaterialPanel, ScanButton } from './stock/MaterialPanel';

// Chỉ tải khi mở: in nhãn (thư viện QR) và lập phiếu
const CreateDoc = lazy(() => import('./documents/CreateDoc'));
const LabelDialog = lazy(() => import('./stock/LabelDialog'));
type DocSource = import('./documents/CreateDoc').DocSource;

/** Cộng trừ số lượng rồi làm tròn, để số lẻ không ra đuôi kiểu 0.30000000000000004. */
const add = (a: number, b: number) => Number((a + b).toFixed(6));

/** So tên vị trí cụ thể như máy chủ: không phân biệt hoa thường, khoảng trắng thừa. */
const samePosition = (a: string, b: string) => {
  const norm = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
  return norm(a) === norm(b);
};

/** Khung biểu mẫu nhập, xuất, kiểm kê: đủ rộng để xếp ô thành hai cột, đỡ phải cuộn. */
const formClass = panelClass + ' max-w-4xl p-5 phone:p-4';
/** Hàng nút của biểu mẫu: điện thoại thì nút giãn hết bề ngang cho dễ bấm. */
const formActionsClass = 'mt-3 flex flex-wrap gap-2 phone:*:flex-[1_1_12rem]';

/** Màu hạng 1, 2, 3 trong bảng xuất nhiều. */
const RANK_COLORS = ['bg-amber-200 text-amber-950', 'bg-teal-100 text-teal-800', 'bg-sky-100 text-sky-800'];

/** Bảng xếp hạng vật tư xuất nhiều. Luôn đủ 5 hàng để khung không đổi chiều cao khi dữ liệu ít hay nhiều. */
/** `collapse`: thu gọn được (điện thoại), chỉ còn tiêu đề; bấm tiêu đề để mở hoặc gọn lại. */
function TopUsed({
  items,
  onOpen,
  collapse,
}: {
  items: StockStats['top5'];
  onOpen: (code: string) => void;
  collapse?: { open: boolean; onToggle: () => void };
}) {
  const { tx } = useI18n();
  const most = Math.max(0, ...items.map((t) => t.used));
  const shown = !collapse || collapse.open;
  return (
    <section className={panelClass + ' overflow-hidden'} data-top5>
      {collapse ? (
        <button
          type="button"
          aria-expanded={collapse.open}
          onClick={collapse.onToggle}
          className={
            'flex w-full justify-between gap-2 rounded-none bg-transparent px-4 py-3 text-left font-normal text-ink hover:bg-soft ' +
            (collapse.open ? 'border-b border-line' : '')
          }
        >
          <h2>{tx('Top 5 xuất nhiều')}</h2>
          <Icon name="down" className={'text-mute transition-transform ' + (collapse.open ? 'rotate-180' : '')} />
        </button>
      ) : (
        <div className="flex items-baseline justify-between gap-2 border-b border-line px-4 py-3">
          <h2>{tx('Top 5 xuất nhiều')}</h2>
          <span className="text-xs text-mute">{tx('Số lượng đã xuất')}</span>
        </div>
      )}
      {!shown ? null : items.length === 0 ? (
        <p className="px-4 py-10 text-center text-mute">{tx('Chưa có giao dịch xuất kho')}</p>
      ) : (
        <ol className="p-2">
          {Array.from({ length: 5 }, (_, i) => {
            const t = items[i];
            const rank = (
              <span
                className={
                  'inline-flex size-6 shrink-0 items-center justify-center rounded-lg text-xs font-bold tabular-nums ' +
                  (t ? (RANK_COLORS[i] ?? 'bg-soft text-body') : 'bg-soft/60 text-mute')
                }
              >
                {i + 1}
              </span>
            );
            if (!t)
              return (
                <li key={i} aria-hidden="true" className="flex h-13 items-center gap-3 px-2">
                  {rank}
                  <span className="h-px flex-1 border-t border-dashed border-line-strong" />
                </li>
              );
            const share = most > 0 ? (t.used / most) * 100 : 0;
            return (
              <li key={t.code}>
                <button
                  type="button"
                  title={tx('Mở vật tư {code}: {name}', { code: t.code, name: t.name })}
                  onClick={() => onOpen(t.code)}
                  className="flex h-13 w-full justify-start gap-3 rounded-xl bg-transparent px-2 py-0 text-left font-normal text-ink hover:bg-soft"
                >
                  {rank}
                  <span className="block min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-[13px] font-semibold">{t.code}</span>
                      <span className="shrink-0 text-[13px] font-bold tabular-nums">{t.used.toLocaleString('en-US')}</span>
                    </span>
                    <span className="block truncate text-xs text-mute">{t.name}</span>
                    <span className="mt-0.5 block h-1 overflow-hidden rounded-full bg-soft" aria-hidden="true">
                      <span
                        className="block h-full rounded-full bg-linear-to-r from-teal-500 to-sky-500"
                        style={{ width: `${Math.max(1, share)}%` }}
                      />
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

/** '' = mọi vật tư; 'stocked' = vật tư trong kho (đã có biến động kho hoặc đã đặt ngưỡng); 'unstocked' = các vật tư còn lại;
    'low', 'empty' lọc tiếp trong số vật tư trong kho. */
type Level = '' | 'stocked' | 'unstocked' | 'low' | 'empty';
const SCOPES: readonly (readonly [Level, UiText])[] = [
  ['', msg('Tất cả')],
  ['stocked', msg('Trong kho')],
  ['unstocked', msg('Chưa trong kho')],
];
const STOCK_LEVELS: readonly (readonly [Level, UiText])[] = [
  ['low', msg('Tồn thấp')],
  ['empty', msg('Hết hàng')],
];
const inStock = (level: Level) => level === 'stocked' || level === 'low' || level === 'empty';
/** Tham số lọc gửi máy chủ (xem GET /stock/balances). */
const LEVEL_QUERY: Record<Level, string> = {
  '': '&all=1',
  stocked: '',
  unstocked: '&level=unstocked',
  low: '&level=low',
  empty: '&level=empty',
};

/** Tab Vật tư: số liệu chung và bảng vật tư kèm tồn từng chỗ; bấm dòng để mở khung vật tư. */
/** `side`: khung vật tư hoặc bảng xuất nhiều, đặt giữa thẻ số liệu và bảng vật tư (điện thoại); màn hình khác để
    chúng ở cột bên phải (xem StockPage). */
function Overview({
  version,
  stats,
  side,
  initialSearch,
  onOpen,
}: {
  version: number;
  stats: StockStats | null;
  side?: ReactNode;
  initialSearch: string;
  onOpen: (by: MaterialKey) => void;
}) {
  const { tx } = useI18n();
  const [level, setLevel] = useState<Level>('');
  return (
    <>
      {stats && (
        <StatGrid>
          <StatCard label={tx('Số loại vật tư có tồn')} value={stats.material_count} icon="stock" tone="teal" />
          <StatCard
            label={tx('Cảnh báo tồn thấp')}
            value={stats.low_count}
            alert={stats.low_count > 0}
            icon="alert"
            tone="coral"
            pressed={level === 'low'}
            onClick={() => setLevel(level === 'low' ? '' : 'low')}
          >
            <span className="block text-xs text-mute">{level === 'low' ? tx('Đang lọc, bấm để bỏ') : tx('Bấm để lọc')}</span>
          </StatCard>
          <StatCard label={tx('Biến động 24 giờ')} value={stats.moves_24h} icon="swap" tone="sky" />
        </StatGrid>
      )}
      {side}
      {/* Sau mỗi giao dịch (`version` đổi) dựng lại bảng; khung vật tư ở trên giữ nguyên trạng thái */}
      <Balances key={version} initialSearch={initialSearch} level={level} onLevel={setLevel} onOpen={(id) => onOpen({ id })} />
    </>
  );
}

function Balances({
  initialSearch,
  level,
  onLevel,
  onOpen,
}: {
  initialSearch: string;
  level: Level;
  onLevel: (l: Level) => void;
  onOpen: (materialId: number) => void;
}) {
  const { tx } = useI18n();
  const [search, setSearch] = useState(initialSearch);
  // Lọc tồn thấp, hết hàng trên máy chủ để đúng cả khi danh sách dài hơn một trang
  const list = usePaged<Balance>(`/stock/balances?q=${encodeURIComponent(search)}${LEVEL_QUERY[level]}`);
  const rows = list.items;
  return (
    <TableCard
      footer={<Pagination {...list.pager} />}
      toolbar={
        <>
          <SearchInput
            className="w-72 phone:w-full"
            placeholder={tx('Tìm mã, tên, vị trí…')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="flex flex-wrap gap-1.5">
            {SCOPES.map(([k, label]) => {
              const active = k === 'stocked' ? inStock(level) : level === k;
              return (
                <button key={k} className={chipClass(active)} aria-pressed={active} onClick={() => onLevel(k)}>
                  {tx(label)}
                </button>
              );
            })}
          </div>
          {/* Chỉ vật tư trong kho mới lọc được theo mức tồn; bấm lại nút đang chọn để bỏ */}
          {inStock(level) && (
            <div role="group" aria-label={tx('Mức tồn')} className="flex flex-wrap gap-1.5 border-l border-line-strong pl-2">
              {STOCK_LEVELS.map(([k, label]) => (
                <button
                  key={k}
                  className={chipClass(level === k)}
                  aria-pressed={level === k}
                  onClick={() => onLevel(level === k ? 'stocked' : k)}
                >
                  {tx(label)}
                </button>
              ))}
            </div>
          )}
        </>
      }
    >
      <ErrorMsg error={list.error} />
      <table>
        <thead>
          <tr>
            <th>{tx('Mã')}</th>
            <th>{tx('Tên')}</th>
            <th>{tx('Vị trí')}</th>
            <th>{tx('Vị trí cụ thể')}</th>
            <th className="text-right!">{tx('Tồn')}</th>
            <th className="text-right!">{tx('Tổng tồn')}</th>
            <th className="text-right!">{tx('Ngưỡng')}</th>
            <th>{tx('Tình trạng')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={`${r.material_id}-${r.location_id}-${r.position}`}
              className={r.is_low ? 'bg-red-50' : ''}
              {...rowClick(() => onOpen(r.material_id))}
            >
              <td className="whitespace-nowrap">
                <button
                  className={textButtonClass + ' font-semibold touch:min-h-11'}
                  title={tx('Mở vật tư')}
                  onClick={() => onOpen(r.material_id)}
                >
                  {r.material_code}
                </button>
              </td>
              <td data-label={tx('Tên')}>{r.material_name}</td>
              <td data-label={tx('Vị trí')}>{r.location_code ?? <span className="text-mute">—</span>}</td>
              <td data-label={tx('Vị trí cụ thể')}>{r.position ?? <span className="text-mute">—</span>}</td>
              <td className="text-right whitespace-nowrap tabular-nums" data-label={tx('Tồn')}>
                <span>
                  <strong>{r.qty}</strong> <span className="text-xs text-mute">{r.unit}</span>
                </span>
              </td>
              <td className="text-right tabular-nums" data-label={tx('Tổng tồn')}>
                {r.total_qty}
              </td>
              <td className="text-right tabular-nums" data-label={tx('Ngưỡng')}>
                {r.min_qty ?? <span className="text-mute">—</span>}
              </td>
              <td data-label={tx('Tình trạng')}>
                <div className="flex flex-wrap gap-1 phone:justify-end">
                  {r.is_empty && <Badge>{tx('Hết hàng')}</Badge>}
                  {r.is_low && (
                    <Badge tone="danger">
                      <Icon name="alert" size={12} />
                      {tx('Tồn thấp')}
                    </Badge>
                  )}
                  {/* Không có chỗ để và không đặt ngưỡng: chưa từng vào kho */}
                  {r.location_code === null && r.min_qty === null ? (
                    <Badge>{tx('Chưa trong kho')}</Badge>
                  ) : (
                    !r.is_empty && !r.is_low && <Badge tone="ok">{tx('Còn hàng')}</Badge>
                  )}
                </div>
              </td>
            </tr>
          ))}
          {list.loaded && rows.length === 0 && (
            <EmptyRow cols={8}>{search || level ? tx('Không có vật tư khớp bộ lọc') : tx('Chưa có vật tư')}</EmptyRow>
          )}
        </tbody>
      </table>
    </TableCard>
  );
}

/** `material`: vật tư đang mở; các biểu mẫu chỉ hiện dữ liệu của vật tư đó. */
interface FormProps {
  material: MaterialDetail | null;
  onDone: () => void;
  onLabel: (materialId: number) => void;
  onDocument: (from: DocSource) => void;
}

/** Số dòng PO gợi ý mỗi lần tìm ở ô "Dòng PO chờ nhận". */
const LINE_STEP = 50;

function Inbound({ locations, material, onDone, onLabel, onDocument }: FormProps & { locations: Location[] }) {
  const { tx } = useI18n();
  const [search, setSearch] = useState('');
  const [found, setFound] = useState<{ items: ReceivableLine[]; hasMore: boolean }>({ items: [], hasMore: false });
  const [line, setLine] = useState<ReceivableLine | null>(null); // giữ dòng đã chọn khi danh sách gợi ý đổi theo chữ gõ
  const [f, setF] = useState<{ location_id: number | null; position: string; qty: number | null; note: string }>({
    location_id: null,
    position: '',
    qty: null,
    note: '',
  });
  const { error, busy, run } = useAction();
  const [ok, setOk] = useState('');
  const [done, setDone] = useState<{ txnId: number; materialId: number } | null>(null);
  const [stock, setStock] = useState<MaterialDetail | null>(null); // tồn hiện tại của vật tư thuộc dòng đang chọn
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let alive = true;
    getPage<ReceivableLine>(
      `/stock/receivable-lines?q=${encodeURIComponent(search)}${material ? `&material_id=${material.id}` : ''}`,
      LINE_STEP,
    )
      .then((r) => {
        if (alive) setFound(r);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [search, version]);
  const remaining = line ? add(line.contract_qty, -line.received_qty) : 0;
  useEffect(() => {
    let alive = true;
    setStock(null);
    if (line)
      void get<MaterialDetail>(`/stock/material?id=${line.material_id}`)
        .then((m) => {
          if (alive) setStock(m);
        })
        .catch(() => {});
    return () => {
      alive = false;
    };
  }, [line?.material_id, version]);
  const location = locations.find((l) => l.id === f.location_id);
  const place = f.position.trim();
  const here = stock?.balances.filter((b) => b.location_id === f.location_id) ?? []; // các chỗ ở vị trí kho đang chọn
  const atPlace = here.filter((b) => !place || samePosition(b.position ?? '', place)).reduce((sum, b) => add(sum, b.qty), 0);
  const options: ComboOption<number>[] = found.items.map((l) => ({
    value: l.id,
    label: `${l.po_number} / ${l.line_code} — ${l.material_name}`,
    hint: tx('Đã nhận {a}/{b} {unit}', { a: l.received_qty, b: l.contract_qty, unit: l.unit ?? '' }),
  }));

  const submit = () =>
    run(async () => {
      if (!line) return;
      setOk('');
      setDone(null);
      const r = await post<{ transaction: { id: number }; received_qty: number; line_status: LineStatus }>('/stock/inbound', {
        ...f,
        po_line_id: line.id,
      });
      setOk(tx('Đã nhập kho. Số đã nhận: {n}, trạng thái dòng: {status}', { n: r.received_qty, status: tx(STATUS_LABEL[r.line_status]) }));
      setDone({ txnId: r.transaction.id, materialId: line.material_id });
      // Dòng đã nhận đủ thì không còn trong danh sách chờ nhận
      setLine(r.line_status === 'delivered' ? null : { ...line, received_qty: r.received_qty });
      setF({ ...f, position: '', qty: null, note: '' });
      setVersion((v) => v + 1);
      onDone();
    });

  return (
    <div className={formClass}>
      <h2 className="mb-1">{tx('Nhập kho theo dòng PO')}</h2>
      <Field label={tx('Dòng PO chờ nhận')}>
        <Combo
          value={line?.id ?? null}
          options={options}
          onQuery={setSearch}
          more={found.hasMore}
          placeholder={tx('Gõ mã PO, mã dòng hoặc tên vật tư…')}
          onChange={(_, o) => setLine(o ? (found.items.find((l) => l.id === o.value) ?? null) : null)}
        />
      </Field>
      {material && !search && found.items.length === 0 && (
        <p className="text-xs text-mute">{tx('Vật tư này không có dòng PO nào đang chờ nhận.')}</p>
      )}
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
        <Field label={tx('Số lượng thực nhận')}>
          <Num value={f.qty} onChange={(v) => setF({ ...f, qty: v })} />
        </Field>
        <Field label={tx('Ghi chú')}>
          <input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
      </div>
      {line && f.qty != null && f.qty > 0 && (
        <div className="my-2 rounded-xl bg-brand-soft px-3.5 py-2.5 text-[13px] text-body" data-preview>
          <p>
            {tx('Còn thiếu theo hợp đồng: {a}. Sau khi nhập: {b}/{c}', {
              a: remaining,
              b: add(line.received_qty, f.qty),
              c: line.contract_qty,
            })}
            {f.qty > remaining && <strong className="text-danger"> {tx('(vượt hợp đồng {n})', { n: add(f.qty, -remaining) })}</strong>}
            {f.qty < remaining && <> {tx('(còn thiếu {n})', { n: add(remaining, -f.qty) })}</>}
          </p>
          {stock && (
            <p>
              {location
                ? tx('Tồn dự kiến tại {place}: {a} → {b}.', {
                    place: place ? `${location.code} · ${place}` : location.code,
                    a: atPlace,
                    b: add(atPlace, f.qty),
                  })
                : tx('Tồn dự kiến')}{' '}
              {tx('Tổng tồn: {a} → {b}', { a: stock.total_qty, b: add(stock.total_qty, f.qty) })}
            </p>
          )}
        </div>
      )}
      <ErrorMsg error={error} />
      <OkMsg>{ok}</OkMsg>
      <div className={formActionsClass}>
        <button disabled={busy || !line || !f.location_id || !f.position.trim() || !((f.qty ?? 0) > 0)} onClick={submit}>
          <Icon name="download" />
          {tx('Ghi nhập kho')}
        </button>
        {done && (
          <button className={secondaryButtonClass} onClick={() => onLabel(done.materialId)}>
            <Icon name="printer" />
            {tx('In nhãn QR')}
          </button>
        )}
        {done && (
          <button className={secondaryButtonClass} onClick={() => onDocument({ docType: 'inbound', ids: [done.txnId] })}>
            <Icon name="document" />
            {tx('Tạo phiếu nhập PDF')}
          </button>
        )}
      </div>
    </div>
  );
}

function Outbound({ material, onDone, onDocument }: FormProps) {
  const { tx } = useI18n();
  const [balances, setBalances] = useState<{ items: Balance[]; hasMore: boolean }>({ items: [], hasMore: false });
  const [lines, setLines] = useState<MaterialLine[]>([]);
  const [f, setF] = useState<{
    material_id: number | null;
    location_id: number | null;
    position: string | null;
    po_line_id: number | null;
    qty: number | null;
    note: string;
  }>({ material_id: null, location_id: null, position: null, po_line_id: null, qty: null, note: '' });
  const { error, busy, run } = useAction();
  const [ok, setOk] = useState('');
  const [doneId, setDoneId] = useState<number | null>(null);
  const load = () =>
    getPage<Balance>(`/stock/balances${material ? `?material_id=${material.id}` : ''}`, 1000).then((r) =>
      setBalances({ items: r.items.filter((b) => b.qty > 0), hasMore: r.hasMore }),
    );
  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    let alive = true;
    setLines([]);
    if (f.material_id)
      void get<MaterialLine[]>(`/stock/material-lines?material_id=${f.material_id}`)
        .then((r) => {
          if (alive) setLines(r);
        })
        .catch(() => {});
    return () => {
      alive = false;
    };
  }, [f.material_id]);
  const key = (b: { material_id: number | null; location_id: number | null; position: string | null }) =>
    JSON.stringify([b.material_id, b.location_id, b.position]);
  const sel = balances.items.find((b) => key(b) === key(f));
  const options: ComboOption<string>[] = balances.items.map((b) => ({
    value: key(b),
    label: `${b.material_code} — ${b.material_name}`,
    hint: tx('{loc} · {pos} · tồn {n}', { loc: b.location_code ?? '—', pos: b.position ?? tx('chưa ghi vị trí'), n: b.qty }),
  }));

  const submit = () =>
    run(async () => {
      setOk('');
      setDoneId(null);
      const r = await post<{ id: number }>('/stock/outbound', f);
      setOk(tx('Đã xuất kho'));
      setDoneId(r.id);
      setF({ ...f, qty: null, note: '' });
      void load();
      onDone();
    });

  return (
    <div className={formClass}>
      <h2 className="mb-1">{tx('Xuất kho')}</h2>
      <Field label={tx('Vật tư / vị trí / vị trí cụ thể')}>
        <Combo
          value={sel ? key(sel) : null}
          options={options}
          more={balances.hasMore}
          placeholder={tx('Gõ mã, tên vật tư hoặc vị trí…')}
          onChange={(v) => {
            const [m, l, position] = (v ? JSON.parse(v) : [null, null, null]) as [number | null, number | null, string | null];
            // Đổi sang vật tư khác thì bỏ dòng PO đã chọn
            setF({ ...f, material_id: m, location_id: l, position, po_line_id: m === f.material_id ? f.po_line_id : null });
          }}
        />
      </Field>
      {material && balances.items.length === 0 && <p className="text-xs text-mute">{tx('Vật tư này không còn tồn để xuất.')}</p>}
      <div className={formGridClass}>
        <Field label={tx('Dòng PO (nếu có)')}>
          <Select
            value={f.po_line_id}
            onChange={(v) => setF({ ...f, po_line_id: v })}
            placeholder={tx('— không gắn —')}
            disabled={!f.material_id}
            options={lines.map((l) => ({ value: l.id, label: `${l.po_number} / ${l.line_code}` }))}
          />
        </Field>
        <Field label={tx('Số lượng xuất')}>
          <Num value={f.qty} onChange={(v) => setF({ ...f, qty: v })} />
        </Field>
      </div>
      {sel && (f.qty ?? 0) > sel.qty && <p className="text-xs text-danger">{tx('Vượt tồn ({n})', { n: sel.qty })}</p>}
      <Field label={tx('Ghi chú')}>
        <input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
      </Field>
      <ErrorMsg error={error} />
      <OkMsg>{ok}</OkMsg>
      <div className={formActionsClass}>
        <button disabled={busy || !sel || !((f.qty ?? 0) > 0) || (f.qty ?? 0) > sel.qty} onClick={submit}>
          <Icon name="truck" />
          {tx('Đồng bộ xuất kho')}
        </button>
        {doneId && (
          <button className={secondaryButtonClass} onClick={() => onDocument({ docType: 'outbound', ids: [doneId] })}>
            <Icon name="document" />
            {tx('Tạo phiếu xuất PDF')}
          </button>
        )}
      </div>
    </div>
  );
}

function Stocktake({ locations, material, onDone }: Pick<FormProps, 'material' | 'onDone'> & { locations: Location[] }) {
  const { tx } = useI18n();
  const [materials, setMaterials] = useState<{ items: Material[]; hasMore: boolean }>({ items: [], hasMore: false });
  const countable = material?.received ? material : null; // chỉ kiểm kê vật tư đã nhập kho theo PO
  const [f, setF] = useState<{ material_id: number | null; location_id: number | null; counted_qty: number | null }>({
    material_id: countable?.id ?? null,
    location_id: null,
    counted_qty: null,
  });
  const [detail, setDetail] = useState<MaterialDetail | null>(null); // tồn từng chỗ của vật tư đang kiểm
  /* Chỗ đang kiểm: '' chưa chọn, 'new' gõ chỗ khác, "at:<tên>" một chỗ đang có hàng ("at:" = chưa ghi vị trí). */
  const [pick, setPick] = useState('');
  const [other, setOther] = useState('');
  const [version, setVersion] = useState(0);
  const { error, busy, run } = useAction();
  const [ok, setOk] = useState('');
  useEffect(() => {
    void getPage<Material>('/catalog/materials?received=1', 1000).then(setMaterials);
  }, []);
  useEffect(() => {
    let alive = true;
    setDetail(null);
    if (f.material_id)
      void get<MaterialDetail>(`/stock/material?id=${f.material_id}`)
        .then((m) => {
          if (alive) setDetail(m);
        })
        .catch(() => {});
    return () => {
      alive = false;
    };
  }, [f.material_id, version]);
  const places = detail?.balances.filter((b) => b.location_id === f.location_id && b.qty !== 0) ?? [];
  // undefined = chưa chọn chỗ; null = hàng chưa ghi vị trí
  const position = pick === 'new' ? other.trim() || undefined : pick ? pick.slice(3) || null : undefined;
  const system =
    detail && f.location_id && position !== undefined
      ? (places.find((b) => samePosition(b.position ?? '', position ?? ''))?.qty ?? 0)
      : null;
  const choose = (change: Partial<typeof f>) => {
    setF({ ...f, ...change });
    setPick('');
    setOther('');
  };
  const submit = () =>
    run(async () => {
      setOk('');
      const r = await post<{ diff: number; system_qty: number; counted_qty: number }>('/stock/stocktake', { ...f, position });
      setOk(tx('Chênh lệch {d} (hệ thống {s}, đếm {c})', { d: r.diff, s: r.system_qty, c: r.counted_qty }));
      choose({ counted_qty: null });
      setVersion((v) => v + 1);
      onDone();
    });
  // Vật tư đang mở có thể nằm ngoài danh sách tải về
  const choices = countable && !materials.items.some((m) => m.id === countable.id) ? [countable, ...materials.items] : materials.items;
  return (
    <div className={formClass}>
      <h2 className="mb-1">{tx('Kiểm kê')}</h2>
      {material && !material.received && (
        <p className="mb-1 text-xs text-danger">
          {tx('Vật tư {code} chưa nhập kho theo PO nên chưa kiểm kê được.', { code: material.code })}
        </p>
      )}
      <Field label={tx('Vật tư')}>
        <Combo
          value={f.material_id}
          options={materialOptions(choices)}
          more={materials.hasMore}
          placeholder={tx('Gõ mã hoặc tên vật tư…')}
          onChange={(v) => choose({ material_id: v })}
        />
      </Field>
      <div className={formGridClass}>
        <Field label={tx('Vị trí')}>
          <Select value={f.location_id} onChange={(v) => choose({ location_id: v })} options={locationOptions(locations)} />
        </Field>
        <Field label={tx('Vị trí cụ thể')}>
          <select value={pick} disabled={!detail || !f.location_id} onChange={(e) => setPick(e.target.value)}>
            <option value="">{tx('— chọn —')}</option>
            {places.map((b) => (
              <option key={b.position ?? ''} value={`at:${b.position ?? ''}`}>
                {b.position ?? tx('chưa ghi vị trí')} ({tx('tồn {n}', { n: b.qty })})
              </option>
            ))}
            <option value="new">{tx('+ Vị trí khác…')}</option>
          </select>
        </Field>
      </div>
      {pick === 'new' && (
        <Field label={tx('Tên vị trí cụ thể')}>
          <input autoFocus maxLength={200} value={other} onChange={(e) => setOther(e.target.value)} />
        </Field>
      )}
      {system !== null && (
        <p className="my-2 rounded-xl bg-brand-soft px-3.5 py-2.5 text-[13px] text-body">
          {tx('Tồn trên hệ thống: {n}', { n: system })}
          {f.counted_qty !== null && <>. {tx('Chênh lệch: {n}', { n: add(f.counted_qty, -system) })}</>}
        </p>
      )}
      <Field label={tx('Số đếm thực tế')}>
        <Num value={f.counted_qty} onChange={(v) => setF({ ...f, counted_qty: v })} />
      </Field>
      <ErrorMsg error={error} />
      <OkMsg>{ok}</OkMsg>
      <div className={formActionsClass}>
        <button
          disabled={busy || !f.material_id || !f.location_id || position === undefined || f.counted_qty === null || f.counted_qty < 0}
          onClick={submit}
        >
          <Icon name="check" />
          {tx('Ghi kiểm kê')}
        </button>
      </div>
    </div>
  );
}

const TYPE_LABEL: Record<StockTransaction['type'], UiText> = { inbound: msg('Nhập'), outbound: msg('Xuất'), adjustment: msg('Kiểm kê') };
const TYPE_TONE: Record<StockTransaction['type'], Tone> = { inbound: 'ok', outbound: 'info', adjustment: 'warn' };

const RANGES = [
  ['today', msg('Hôm nay')],
  ['3d', msg('3 ngày')],
  ['week', msg('Tuần')],
  ['month', msg('Tháng')],
  ['', msg('Tất cả')],
] as const;

function History({ material, onDocument }: Pick<FormProps, 'material' | 'onDocument'>) {
  const { tx } = useI18n();
  const [range, setRange] = useState('');
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<Pick<StockTransaction, 'id' | 'type'>[]>([]); // giữ lựa chọn qua các trang
  const url = `/stock/transactions?range=${range}&q=${encodeURIComponent(search)}${material ? `&material_id=${material.id}` : ''}`;
  const list = usePaged<StockTransaction>(url);
  useEffect(() => {
    setPicked([]);
  }, [url]); // đổi bộ lọc thì bỏ chọn để không in nhầm bản ghi đang khuất
  const rows = list.items;
  const isPicked = (id: number) => picked.some((p) => p.id === id);
  const toggle = ({ id, type }: StockTransaction) =>
    setPicked((list) => (list.some((p) => p.id === id) ? list.filter((p) => p.id !== id) : [...list, { id, type }]));
  // Chọn toàn nhập hoặc toàn xuất thì lập phiếu nhập, xuất; toàn kiểm kê thì phiếu kiểm kê; lẫn loại thì phiếu tổng hợp
  const print = () => {
    const types = new Set(picked.map((p) => p.type));
    const [only] = types;
    onDocument({ docType: types.size > 1 ? 'mixed' : only === 'adjustment' ? 'stocktake' : only, ids: picked.map((p) => p.id) });
  };
  return (
    <TableCard
      footer={<Pagination {...list.pager} />}
      toolbar={
        <>
          {/* Điện thoại: ô tìm và nút in ở hàng trên, các mốc thời gian xuống hàng dưới */}
          <div className="flex flex-wrap gap-1.5 phone:order-last phone:w-full">
            {RANGES.map(([k, l]) => (
              <button key={k} className={chipClass(range === k)} aria-pressed={range === k} onClick={() => setRange(k)}>
                {tx(l)}
              </button>
            ))}
          </div>
          <SearchInput
            className="w-80 phone:w-auto phone:flex-1"
            placeholder={tx('Tìm mã, tên, vị trí cụ thể, ghi chú…')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="ml-auto flex items-center gap-3">
            {/* Dòng đã chọn có thể nằm ở trang khác nên cần nút bỏ hết */}
            {picked.length > 0 && (
              <button type="button" className={textButtonClass + ' touch:min-h-11'} onClick={() => setPicked([])}>
                {tx('Bỏ chọn')}
              </button>
            )}
            <button disabled={picked.length === 0} onClick={print}>
              <Icon name="printer" />
              {tx('In phiếu ({n})', { n: picked.length })}
            </button>
          </div>
        </>
      }
    >
      <ErrorMsg error={list.error} />
      <table>
        <thead>
          <tr>
            <th>
              <span className="sr-only">{tx('Chọn')}</span>
            </th>
            <th>{tx('Thời gian')}</th>
            <th>{tx('Loại')}</th>
            <th>{tx('Vật tư')}</th>
            <th>{tx('Vị trí')}</th>
            <th className="text-right!">{tx('Số lượng')}</th>
            <th>{tx('Dòng PO')}</th>
            <th>{tx('Người thao tác')}</th>
            <th>{tx('Ghi chú')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id} {...rowClick(() => toggle(t))}>
              <td>
                <label className="flex items-center gap-2 touch:min-h-11">
                  <input
                    type="checkbox"
                    aria-label={tx('Chọn giao dịch {id}', { id: Math.abs(t.id) })}
                    checked={isPicked(t.id)}
                    onChange={() => toggle(t)}
                  />
                  <span className="hidden text-xs text-mute phone:inline">{tx('Chọn để in phiếu')}</span>
                </label>
              </td>
              <td className="whitespace-nowrap" data-label={tx('Thời gian')}>
                {fmtDate(t.created_at)}
              </td>
              <td data-label={tx('Loại')}>
                <Badge tone={TYPE_TONE[t.type]}>{tx(TYPE_LABEL[t.type])}</Badge>
              </td>
              <td className="min-w-40" data-label={tx('Vật tư')}>
                <div>
                  <div className="font-medium">{t.material_code}</div>
                  <div className="text-xs text-mute">{t.material_name}</div>
                </div>
              </td>
              <td data-label={tx('Vị trí')}>
                <div>
                  <div>{t.location_code}</div>
                  {t.position && <div className="text-xs text-mute">{t.position}</div>}
                </div>
              </td>
              <td
                className={
                  'text-right font-semibold tabular-nums ' + (t.qty_delta < 0 ? 'text-danger' : t.qty_delta > 0 ? 'text-ok' : 'text-mute')
                }
                data-label={tx('Số lượng')}
              >
                <div>
                  <div>
                    {t.qty_delta > 0 ? '+' : ''}
                    {t.qty_delta}
                  </div>
                  {t.counted_qty !== null && (
                    <div className="text-xs font-normal text-mute">
                      {tx('Đếm {c} · hệ thống {s}', { c: t.counted_qty, s: t.system_qty! })}
                    </div>
                  )}
                </div>
              </td>
              <td className="whitespace-nowrap" data-label={tx('Dòng PO')}>
                {t.line_code ?? <span className="text-mute">—</span>}
              </td>
              <td data-label={tx('Người thao tác')}>{t.user_name}</td>
              <td className="min-w-32" data-label={tx('Ghi chú')}>
                {t.note ?? <span className="text-mute">—</span>}
              </td>
            </tr>
          ))}
          {list.loaded && rows.length === 0 && <EmptyRow cols={9}>{tx('Không có biến động')}</EmptyRow>}
        </tbody>
      </table>
    </TableCard>
  );
}

type Tab = 'materials' | 'inbound' | 'outbound' | 'history' | 'stocktake';
const TABS: readonly (readonly [Tab, UiText])[] = [
  ['materials', msg('Vật tư')],
  ['inbound', msg('Nhập kho')],
  ['outbound', msg('Xuất kho')],
  ['stocktake', msg('Kiểm kê')],
  ['history', msg('Lịch sử')],
];

/** Cách chỉ ra một vật tư: id (chọn trên giao diện) hoặc mã (quét QR, gõ tay). */
type MaterialKey = { id: number } | { code: string };
const fetchMaterial = (by: MaterialKey) =>
  get<MaterialDetail>(`/stock/material?${'id' in by ? `id=${by.id}` : `code=${encodeURIComponent(by.code)}`}`);

export default function StockPage() {
  const { tx } = useI18n();
  const user = useAuth();
  const [tab, setTab] = useState<Tab>('materials');
  const [locations, setLocations] = useState<Location[]>([]);
  const [version, setVersion] = useState(0); // đổi để tải lại thống kê/tồn
  /* Mở từ thông báo tồn thấp: ?q=<mã vật tư> chuyển sang tab Vật tư và tìm mã đó. */
  const [params, setParams] = useSearchParams();
  const query = params.get('q');
  const [preset, setPreset] = useState({ search: '', n: 0 });
  useEffect(() => {
    if (query === null) return;
    setTab('materials');
    setPreset((p) => ({ search: query, n: p.n + 1 }));
    setParams({}, { replace: true });
  }, [query]);
  useEffect(() => {
    void get<Location[]>('/catalog/locations').then(setLocations);
  }, []);
  const tabs = TABS.filter(([k]) => k !== 'stocktake' || user.role === 'admin').map(([k, l]) => [k, tx(l)] as const); // kiểm kê chỉ Admin
  const bump = () => setVersion((v) => v + 1);

  const [error, setError] = useState('');
  const fail = (e: unknown) => setError(errorText(e));

  /* Vật tư đang mở (quét QR hoặc bấm dòng ở bảng vật tư, bảng xuất nhiều). */
  const [material, setMaterial] = useState<MaterialDetail | null>(null);
  const openMaterial = (by: MaterialKey) => {
    setError('');
    void fetchMaterial(by)
      .then(setMaterial)
      .catch((e) => {
        // Quét một mã không có: đóng vật tư đang mở, để không nhầm nó là vật tư vừa quét rồi nhập, xuất sai
        if ('code' in by) setMaterial(null);
        fail(e);
      });
  };
  useEffect(() => {
    // sau giao dịch hoặc đổi ngưỡng: tải lại số tồn trên khung vật tư
    if (material)
      void fetchMaterial({ id: material.id })
        .then((m) => setMaterial((cur) => (cur?.id === m.id ? m : cur)))
        .catch(fail);
  }, [version]);

  /* Khi khung vật tư nằm trên nội dung (điện thoại, máy tính bảng dọc), mở từ dòng phía dưới thì cuộn tới nó.
     Khung đang trong tầm nhìn (cột bên phải) thì không cuộn. */
  const panelRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (material) panelRef.current?.scrollIntoView({ block: 'nearest' });
  }, [material?.id]);

  /* In nhãn QR và lập phiếu PDF, mở được từ nhiều nơi trong trang. */
  const [labelFor, setLabelFor] = useState<MaterialDetail | null>(null);
  const openLabel = (id: number) => {
    setError('');
    void fetchMaterial({ id }).then(setLabelFor).catch(fail);
  };
  const [docSource, setDocSource] = useState<DocSource | null>(null);
  const [doc, setDoc] = useState<Doc | null>(null);
  const viewPdf = (id: number) => void openPdf(id).catch(fail);

  /* Số liệu của tab Vật tư (thẻ và bảng xuất nhiều): tải khi mở tab và sau mỗi giao dịch. */
  const [stats, setStats] = useState<StockStats | null>(null);
  useEffect(() => {
    if (tab === 'materials')
      void get<StockStats>('/stock/stats')
        .then(setStats)
        .catch(() => {});
  }, [tab, version]);
  /* Một chỗ chỉ chứa một trong hai: khung vật tư đang mở, nếu không có thì bảng xuất nhiều (ở tab Vật tư).
     Màn hình rộng: cột bên phải. Điện thoại ở tab Vật tư: giữa thẻ số liệu và bảng vật tư, bảng xuất nhiều thu gọn được;
     ở tab khác khung vật tư nằm trên nội dung. */
  const phone = usePhone();
  const [topOpen, setTopOpen] = useState(false);
  const topUsed = !material && tab === 'materials' ? stats?.top5 : undefined;
  const inOverview = phone && tab === 'materials';
  const side = material ? (
    <MaterialPanel
      material={material}
      isAdmin={user.role === 'admin'}
      onSaved={bump}
      onClose={() => setMaterial(null)}
      onAction={setTab}
      onLabel={() => setLabelFor(material)}
    />
  ) : (
    topUsed && (
      <TopUsed
        items={topUsed}
        onOpen={(code) => openMaterial({ code })}
        collapse={phone ? { open: topOpen, onToggle: () => setTopOpen((v) => !v) } : undefined}
      />
    )
  );

  const scope = material?.id ?? 'all'; // đổi vật tư đang mở thì các biểu mẫu bắt đầu lại
  const formProps = { material, onDone: bump, onLabel: openLabel, onDocument: setDocSource };
  return (
    <div>
      {/* Không có tiêu đề trang (giống các trang khác): menu đang chọn cho biết đang ở Kho. Thẻ chức năng và nút quét QR chung một hàng. */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <Tabs
          className=""
          tabs={tabs}
          value={tab}
          onChange={(t) => {
            setPreset((p) => ({ ...p, search: '' }));
            setTab(t);
          }}
        />
        <div className="ml-auto phone:order-first phone:w-full">
          <ScanButton onCode={(code) => openMaterial({ code })} />
        </div>
      </div>
      <ErrorMsg error={error} />
      <OkMsg>
        {doc && (
          <>
            {tx('Đã tạo phiếu {no}.', { no: doc.doc_no })}{' '}
            <button className={textButtonClass + ' font-semibold underline'} onClick={() => viewPdf(doc.id)}>
              {tx('Xem PDF')}
            </button>
          </>
        )}
      </OkMsg>
      {/* Cột bên phải trên màn hình rộng. Máy tính bảng dọc: khung vật tư phía trên nội dung, bảng xuất nhiều phía dưới. */}
      <div className={side && !inOverview ? 'grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_clamp(17rem,24vw,22rem)]' : ''}>
        <div className="min-w-0">
          {material && tab !== 'materials' && (
            <p className="mb-2 text-xs text-mute">
              {tx('Đang lọc theo vật tư {code}. Đóng khung vật tư để xem tất cả.', { code: material.code })}
            </p>
          )}
          {/* Các khối này là anh em nên key phải khác nhau (version và id vật tư đều là số) */}
          {tab === 'materials' && (
            <Overview
              key={`materials-${preset.n}`}
              version={version}
              stats={stats}
              initialSearch={preset.search}
              onOpen={openMaterial}
              side={
                inOverview &&
                side && (
                  <aside ref={material ? panelRef : undefined} className="mb-3 scroll-mt-16">
                    {side}
                  </aside>
                )
              }
            />
          )}
          {tab === 'inbound' && <Inbound key={`inbound-${scope}`} locations={locations} {...formProps} />}
          {tab === 'outbound' && <Outbound key={`outbound-${scope}`} {...formProps} />}
          {tab === 'history' && <History key={`history-${version}-${scope}`} material={material} onDocument={setDocSource} />}
          {tab === 'stocktake' && <Stocktake key={`stocktake-${scope}`} locations={locations} material={material} onDone={bump} />}
        </div>
        {side && !inOverview && (
          <aside
            ref={material ? panelRef : undefined}
            className={'min-w-0 scroll-mt-16 lg:sticky lg:top-18' + (material ? ' order-first lg:order-none' : '')}
          >
            {side}
          </aside>
        )}
      </div>
      <Suspense fallback={null}>
        {labelFor && <LabelDialog material={labelFor} onClose={() => setLabelFor(null)} />}
        {docSource && (
          <CreateDoc
            from={docSource}
            onClose={() => setDocSource(null)}
            onDone={(d) => {
              setDocSource(null);
              setDoc(d);
              viewPdf(d.id);
            }}
          />
        )}
      </Suspense>
    </div>
  );
}
