/* Trang Kho: biểu mẫu nhập kho, xuất kho và kiểm kê của vật tư đang mở. */
import { useEffect, useState } from 'react';
import { get, getPage, post, STATUS_LABEL } from '../../api';
import type { Balance, LineStatus, Location, Material, MaterialDetail, MaterialLine, ReceivableLine } from '../../types';
import { useI18n } from '../../i18n';
import { Icon } from '../../icons';
import {
  Combo,
  ErrorMsg,
  Field,
  Num,
  OkMsg,
  Select,
  formGridClass,
  locationOptions,
  materialOptions,
  panelClass,
  secondaryButtonClass,
  useAction,
  type ComboOption,
} from '../../ui';

export type DocSource = import('../documents/CreateDoc').DocSource;
/** Cộng trừ số lượng rồi làm tròn, để số lẻ không ra đuôi kiểu 0.30000000000000004. */
export const add = (a: number, b: number) => Number((a + b).toFixed(6));

/** So tên vị trí cụ thể như máy chủ: không phân biệt hoa thường, khoảng trắng thừa. */
export const samePosition = (a: string, b: string) => {
  const norm = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
  return norm(a) === norm(b);
};

/** Khung biểu mẫu nhập, xuất, kiểm kê: đủ rộng để xếp ô thành hai cột, đỡ phải cuộn. */
export const formClass = panelClass + ' max-w-4xl p-5 phone:p-4';
/** Hàng nút của biểu mẫu: điện thoại thì nút giãn hết bề ngang cho dễ bấm. */
export const formActionsClass = 'mt-3 flex flex-wrap gap-2 phone:*:flex-[1_1_12rem]';
/** `material`: vật tư đang mở; các biểu mẫu chỉ hiện dữ liệu của vật tư đó. */
export interface FormProps {
  material: MaterialDetail | null;
  onDone: () => void;
  onLabel: (materialId: number) => void;
  onDocument: (from: DocSource) => void;
}

/** Số dòng PO gợi ý mỗi lần tìm ở ô "Dòng PO chờ nhận". */
export const LINE_STEP = 50;

export function Inbound({ locations, material, onDone, onLabel, onDocument }: FormProps & { locations: Location[] }) {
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

export function Outbound({ material, onDone, onDocument }: FormProps) {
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

export function Stocktake({ locations, material, onDone }: Pick<FormProps, 'material' | 'onDone'> & { locations: Location[] }) {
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
