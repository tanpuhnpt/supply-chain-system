/* Soạn phiếu: lấy dòng từ giao dịch kho (không gõ lại số liệu); phiếu nhập, xuất còn thêm được dòng tay.
   Phiếu kiểm kê và phiếu tổng hợp không chia thùng, không có dòng tay. Phiếu kiểm kê chỉ mở từ lịch sử kho với các
   dòng đã chọn; ba loại còn lại soạn được cả từ phân hệ Chứng từ. */
import { useEffect, useState } from 'react';
import { get, getPage, post, errorText, fmtDate, previewPdf, uploadDocImage } from '../../api';
import { useAuth } from '../../auth';
import { msg, useI18n } from '../../i18n';
import type { Doc, DocType, StockTransaction } from '../../types';
import { Icon } from '../../icons';
import {
  ErrorMsg,
  Field,
  Modal,
  ModalFooter,
  Num,
  SearchInput,
  Tabs,
  chipClass,
  iconButtonClass,
  rowClass,
  rowClick,
  secondaryButtonClass,
  useAction,
} from '../../ui';

/** Các loại phiếu soạn được từ đầu trong phân hệ Chứng từ. */
type NewDocType = Exclude<DocType, 'stocktake'>;
const NEW_DOC_TYPES = [
  ['inbound', msg('Phiếu nhập')],
  ['outbound', msg('Phiếu xuất')],
  ['mixed', msg('Phiếu tổng hợp')],
] as const;
const PICKER_HINT = {
  inbound: msg('Chọn giao dịch nhập; số liệu trên phiếu lấy từ giao dịch, không nhập lại.'),
  outbound: msg('Chọn giao dịch xuất; số liệu trên phiếu lấy từ giao dịch, không nhập lại.'),
  mixed: msg('Chọn giao dịch nhập, xuất, kiểm kê; số liệu trên phiếu lấy từ giao dịch, không nhập lại.'),
} as const;
/** Số giao dịch mới nhất hiện trong khung chọn. */
const PICKER_LIMIT = 300;
const RANGES = [
  ['today', msg('Hôm nay')],
  ['week', msg('Tuần')],
  ['month', msg('Tháng')],
  ['', msg('Tất cả')],
] as const;

/** Các giao dịch đã chọn sẵn ở trang Kho. */
export interface DocSource {
  docType: DocType;
  ids: number[];
}

/** Dòng lấy từ giao dịch kho: chỉ sửa được số thùng và ảnh. `image`: ảnh tải lên thay ảnh của vật tư. */
interface StockLine {
  txn: StockTransaction;
  boxes: number | null;
  image: string | null;
}
interface ManualLine {
  key: number;
  name: string;
  code: string;
  qty: number | null;
  boxes: number | null;
  image: string | null;
}

/** Hôm nay theo giờ máy người dùng, "YYYY-MM-DD". */
const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};
/** Số thùng và số lượng mỗi thùng đều phải là số nguyên dương. */
const isCount = (n: number | null): n is number => n !== null && Number.isInteger(n) && n > 0;
/** Số lượng mỗi thùng của dòng giao dịch; null nếu tổng chia số thùng không ra số nguyên. */
const perBox = (line: StockLine) => {
  if (!isCount(line.boxes)) return null;
  const each = Math.abs(line.txn.qty_delta) / line.boxes;
  return isCount(each) ? each : null;
};
const manualOk = (l: ManualLine) => !!l.name.trim() && !!l.code.trim() && isCount(l.qty) && isCount(l.boxes);
/** Viền đỏ khi ô số có giá trị không hợp lệ (số lẻ, nhỏ hơn 1) — theo `min`, `step` của ô. */
// Đang gõ trong ô thì viền focus mặc định của trình duyệt che viền đỏ, nên viền focus cũng phải đỏ
const countClass = 'invalid:border-red-500 invalid:ring-1 invalid:ring-red-500 invalid:focus:outline-2 invalid:focus:outline-red-500';

function TransactionPicker({
  docType,
  selected,
  onToggle,
}: {
  docType: NewDocType;
  selected: number[];
  onToggle: (t: StockTransaction) => void;
}) {
  const { tx } = useI18n();
  const [range, setRange] = useState('month');
  const [search, setSearch] = useState('');
  const [{ items: rows, hasMore }, setFound] = useState<{ items: StockTransaction[]; hasMore: boolean }>({ items: [], hasMore: false });
  const mixed = docType === 'mixed'; // mọi loại giao dịch: hiện thêm cột loại và dấu của số lượng
  useEffect(() => {
    let alive = true;
    void getPage<StockTransaction>(
      `/stock/transactions?${mixed ? '' : `type=${docType}&`}range=${range}&q=${encodeURIComponent(search)}`,
      PICKER_LIMIT,
    ).then((r) => {
      if (alive) setFound(r);
    });
    return () => {
      alive = false;
    };
  }, [docType, range, search]);
  return (
    <>
      <div className={rowClass + ' flex-wrap'}>
        {RANGES.map(([k, l]) => (
          <button key={k} className={chipClass(range === k)} aria-pressed={range === k} onClick={() => setRange(k)}>
            {tx(l)}
          </button>
        ))}
        <SearchInput
          className="w-56 phone:order-first phone:w-full"
          placeholder={tx('Tìm mã, tên, ghi chú…')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <div className="max-h-52 overflow-auto rounded-xl border border-line">
        {/* Điện thoại: mỗi giao dịch hai hàng (ngày, vị trí, số lượng; rồi vật tư). Bấm vào dòng là chọn. */}
        <table data-transactions className="phone:block">
          <tbody className="phone:block">
            {rows.map((t) => (
              <tr
                key={t.id}
                {...rowClick(() => onToggle(t))}
                className="phone:flex touch:min-h-11 phone:flex-wrap phone:items-center phone:border-b phone:border-line phone:py-1.5 phone:last:border-b-0 phone:*:border-0 phone:*:py-0.5"
              >
                <td>
                  <input
                    type="checkbox"
                    aria-label={tx('Chọn giao dịch {id}', { id: Math.abs(t.id) })}
                    checked={selected.includes(t.id)}
                    onChange={() => onToggle(t)}
                  />
                </td>
                <td>{fmtDate(t.created_at)}</td>
                {mixed && <td className="whitespace-nowrap">{tx(TYPE_NAME[t.type])}</td>}
                <td className="phone:order-last phone:w-full phone:pl-11!">
                  {t.material_code} — {t.material_name}
                </td>
                <td>{t.location_code}</td>
                <td className="font-semibold tabular-nums phone:ml-auto">{mixed ? delta(t.qty_delta) : Math.abs(t.qty_delta)}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td className="text-mute">{tx('Không có giao dịch')}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {hasMore && (
        <p className="mt-1 text-xs text-mute">
          {tx('Chỉ hiện {n} giao dịch mới nhất. Tìm hoặc chọn mốc thời gian ngắn hơn để thu hẹp.', { n: PICKER_LIMIT })}
        </p>
      )}
    </>
  );
}

const TYPE_NAME = { inbound: msg('Nhập'), outbound: msg('Xuất'), adjustment: msg('Kiểm kê') } as const;
const SOURCE_TITLE = {
  inbound: msg('Tạo phiếu nhập từ giao dịch kho'),
  outbound: msg('Tạo phiếu xuất từ giao dịch kho'),
  stocktake: msg('Tạo phiếu kiểm kê'),
  mixed: msg('Tạo phiếu tổng hợp'),
} as const;
/** Số tăng, giảm: +12, -3, 0. */
const delta = (n: number) => (n > 0 ? `+${n}` : String(n));

/** Ô ảnh của một dòng. `fallback`: ảnh của vật tư, dùng khi chưa chọn ảnh riêng. Đã tải ảnh riêng thì chỉ còn ảnh,
    góc trên bên phải có nút × để bỏ. */
function ImageCell({
  image,
  fallback,
  onPick,
  onClear,
}: {
  image: string | null;
  fallback?: string | null;
  onPick: (f: File) => void;
  onClear: () => void;
}) {
  const { tx } = useI18n();
  const shown = image ?? fallback;
  const pickLabel = shown ? tx('Đổi ảnh') : tx('Chọn ảnh');
  return (
    <div className="flex w-16 flex-col items-center gap-1">
      {shown && (
        <div className="relative">
          <img src={shown} alt="" className="max-h-14 max-w-16 rounded border border-line" />
          {image && (
            <button
              type="button"
              aria-label={tx('Bỏ ảnh')}
              title={tx('Bỏ ảnh')}
              onClick={onClear}
              className="absolute -top-2 -right-2 size-5 min-h-0 rounded-full border border-line-strong bg-white p-0 text-mute shadow-card hover:bg-danger-soft hover:text-danger touch:size-7 touch:min-h-0"
            >
              <Icon name="close" size={12} />
            </button>
          )}
        </div>
      )}
      {!image && (
        <label
          title={pickLabel}
          className="relative inline-flex size-9 cursor-pointer items-center justify-center rounded-full border border-line-strong bg-white text-brand transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand hover:border-brand hover:bg-soft touch:size-11"
        >
          <Icon name="imageUpload" size={18} />
          <input
            type="file"
            accept="image/*"
            aria-label={pickLabel}
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) onPick(f);
            }}
          />
        </label>
      )}
    </div>
  );
}

export default function CreateDoc({ from, onClose, onDone }: { from?: DocSource; onClose: () => void; onDone: (doc: Doc) => void }) {
  const user = useAuth();
  const { tx } = useI18n();
  const [docType, setDocType] = useState<DocType>(from?.docType ?? 'inbound');
  const [date, setDate] = useState(today);
  const [partner, setPartner] = useState('');
  const [notes, setNotes] = useState('');
  const [standardImages, setStandardImages] = useState(false); // ảnh dòng trên phiếu PDF to gấp đôi
  const [stock, setStock] = useState<StockLine[]>([]);
  const [manual, setManual] = useState<ManualLine[]>([]);
  const [uploading, setUploading] = useState(0);
  const { error, busy, run, setError } = useAction();

  useEffect(() => {
    if (!from) return;
    void get<StockTransaction[]>(`/stock/transactions?ids=${from.ids.join(',')}&limit=${from.ids.length}`)
      .then((rows) => setStock(rows.reverse().map((txn) => ({ txn, boxes: 1, image: null })))) // cũ trước, như thứ tự phát sinh
      .catch((e) => setError(errorText(e)));
  }, []);

  const changeType = (t: NewDocType) => {
    setDocType(t);
    setStock([]);
    setPartner('');
  }; // giao dịch đã chọn thuộc loại cũ
  const toggle = (txn: StockTransaction) =>
    setStock((list) =>
      list.some((l) => l.txn.id === txn.id) ? list.filter((l) => l.txn.id !== txn.id) : [...list, { txn, boxes: 1, image: null }],
    );
  const setStockLine = (id: number, patch: Partial<StockLine>) =>
    setStock((list) => list.map((l) => (l.txn.id === id ? { ...l, ...patch } : l)));
  const setManualLine = (key: number, patch: Partial<ManualLine>) =>
    setManual((list) => list.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const addManual = () =>
    setManual((list) => [
      ...list,
      { key: Math.max(0, ...list.map((l) => l.key)) + 1, name: '', code: '', qty: null, boxes: 1, image: null },
    ]);
  const upload = (file: File, apply: (url: string) => void) => {
    setError('');
    setUploading((n) => n + 1);
    void uploadDocImage(file)
      .then(apply)
      .catch((e) => setError(errorText(e)))
      .finally(() => setUploading((n) => n - 1));
  };

  const summary = docType === 'stocktake' || docType === 'mixed';
  const typed = summary ? [] : manual; // dòng tay đã gõ vẫn giữ khi đổi qua lại loại phiếu, nhưng phiếu tổng hợp không gửi
  const count = stock.length + typed.length;
  // Bắt buộc: ngày, đối tác và đủ thông tin từng dòng (ghi chú, ảnh không bắt buộc).
  // Phiếu kiểm kê, phiếu tổng hợp không cần đối tác và không chia thùng.
  const ready =
    !!date &&
    (summary || (!!partner.trim() && stock.every((l) => perBox(l) !== null))) &&
    count > 0 &&
    typed.every(manualOk) &&
    !busy &&
    !uploading;
  const draft = () => ({
    doc_type: docType,
    doc_date: date,
    partner_name: summary ? null : partner.trim() || null,
    notes: notes.trim() || null,
    standard_images: standardImages,
    from_transactions: stock.map((l) => ({ id: l.txn.id, boxes: summary ? undefined : l.boxes, image_url: l.image })),
    lines: typed.map((l) => ({ product_name: l.name, material_code: l.code, qty_per_box: l.qty, boxes: l.boxes, image_url: l.image })),
  });
  const preview = () => run(() => previewPdf(draft()));
  const save = () => run(async () => onDone(await post<Doc>('/documents', draft())));

  const inbound = docType === 'inbound';
  return (
    <Modal title={!from ? tx('Tạo phiếu') : tx(SOURCE_TITLE[docType])} onClose={onClose} wide>
      {!from && <Tabs tabs={NEW_DOC_TYPES.map(([k, l]) => [k, tx(l)] as const)} value={docType as NewDocType} onChange={changeType} />}
      {/* Đủ chỗ thì một hàng (ô ngày hẹp); khung hẹp thì ô xuống hàng và giãn kín */}
      <div className="flex flex-wrap gap-x-4 [&>*]:flex-[999_1_12rem] [&>*:last-child]:flex-[1_0_10rem]">
        <Field label={tx('Người thao tác')}>
          <input value={user.full_name} disabled />
        </Field>
        {!summary && (
          <Field label={inbound ? tx('Nhà cung cấp *') : tx('Khách hàng *')}>
            <input value={partner} onChange={(e) => setPartner(e.target.value)} />
          </Field>
        )}
        <Field label={tx('Ngày *')}>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      {/* maxLength khớp giới hạn của máy chủ */}
      <Field label={tx('Ghi chú')}>
        <textarea className="resize-none" rows={4} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>

      {!from && (
        <>
          <h3>{tx('Giao dịch kho')}</h3>
          <p className="text-mute text-xs">{tx(PICKER_HINT[docType as NewDocType])}</p>
          <TransactionPicker docType={docType as NewDocType} selected={stock.map((l) => l.txn.id)} onToggle={toggle} />
        </>
      )}

      <div className="mt-5 mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h3 className="m-0">{tx('Dòng phiếu')}</h3>
        <button
          type="button"
          className={chipClass(standardImages)}
          aria-pressed={standardImages}
          title={tx('Bật thì ảnh trên phiếu PDF to gấp đôi.')}
          onClick={() => setStandardImages((v) => !v)}
        >
          {standardImages && <Icon name="check" size={14} />}
          {tx('Chế độ hình ảnh tiêu chuẩn')}
        </button>
      </div>
      {/* Nút + thêm dòng tay nằm đè lên giữa viền dưới khung bảng (ngoài khung cuộn để không bị cắt) */}
      <div className={'relative' + (summary ? '' : ' mb-6')}>
        <div className="ui-cards max-h-72 overflow-auto rounded-xl border border-line phone:max-h-none phone:overflow-visible">
          {summary ? (
            <table data-doc-lines>
              <thead>
                <tr>
                  <th>{tx('Ảnh')}</th>
                  <th>{tx('Vật tư')}</th>
                  <th>{tx('Loại')}</th>
                  <th>{tx('Vị trí')}</th>
                  <th>{tx('Tồn hệ thống')}</th>
                  <th>{tx('Số đếm')}</th>
                  <th>{tx('Số lượng')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {stock.map((l) => (
                  <tr key={`t${l.txn.id}`}>
                    <td data-label={tx('Ảnh')}>
                      <ImageCell
                        image={l.image}
                        fallback={l.txn.image_url}
                        onPick={(f) => upload(f, (image) => setStockLine(l.txn.id, { image }))}
                        onClear={() => setStockLine(l.txn.id, { image: null })}
                      />
                    </td>
                    <td data-label={tx('Vật tư')}>
                      <div>
                        <div className="font-medium break-all">{l.txn.material_code}</div>
                        <div className="text-xs text-mute">{l.txn.material_name}</div>
                      </div>
                    </td>
                    <td data-label={tx('Loại')}>
                      <div>
                        <div>{tx(TYPE_NAME[l.txn.type])}</div>
                        <div className="text-xs whitespace-nowrap text-mute">{fmtDate(l.txn.created_at)}</div>
                      </div>
                    </td>
                    <td data-label={tx('Vị trí')}>
                      <div>
                        <div className="whitespace-nowrap">{l.txn.location_code}</div>
                        {l.txn.position && <div className="text-xs text-mute">{l.txn.position}</div>}
                      </div>
                    </td>
                    <td data-label={tx('Tồn hệ thống')}>{l.txn.system_qty ?? <span className="text-mute">—</span>}</td>
                    <td data-label={tx('Số đếm')}>{l.txn.counted_qty ?? <span className="text-mute">—</span>}</td>
                    <td className="font-semibold tabular-nums" data-label={tx('Số lượng')}>
                      {delta(l.txn.qty_delta)}
                    </td>
                    <td className="phone:text-right">
                      <button className={iconButtonClass} aria-label={tx('Bỏ dòng')} onClick={() => toggle(l.txn)}>
                        <Icon name="close" />
                      </button>
                    </td>
                  </tr>
                ))}
                {count === 0 && (
                  <tr>
                    <td colSpan={8} className="py-4! text-center text-mute">
                      {tx('Chưa có dòng nào')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <table data-doc-lines>
              <thead>
                <tr>
                  <th>{tx('Ảnh')}</th>
                  <th>{tx('Tên')}</th>
                  <th>{tx('Mã')}</th>
                  <th>{tx('SL/thùng')}</th>
                  <th>{tx('Số thùng')}</th>
                  <th>{tx('Tổng')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {stock.map((l) => {
                  const each = perBox(l);
                  return (
                    <tr key={`t${l.txn.id}`}>
                      <td data-label={tx('Ảnh')}>
                        <ImageCell
                          image={l.image}
                          fallback={l.txn.image_url}
                          onPick={(f) => upload(f, (image) => setStockLine(l.txn.id, { image }))}
                          onClear={() => setStockLine(l.txn.id, { image: null })}
                        />
                      </td>
                      <td data-label={tx('Tên')}>{l.txn.material_name}</td>
                      <td className="break-all" data-label={tx('Mã')}>
                        {l.txn.material_code}
                      </td>
                      <td data-label={tx('SL/thùng')}>{each ?? <span className="text-danger text-xs">{tx('Không ra số nguyên')}</span>}</td>
                      <td data-label={tx('Số thùng')}>
                        <Num
                          className={`w-16 phone:w-28 ${countClass}`}
                          min={1}
                          step={1}
                          aria-label={tx('Số thùng')}
                          value={l.boxes}
                          onChange={(boxes) => setStockLine(l.txn.id, { boxes })}
                        />
                      </td>
                      <td data-label={tx('Tổng')}>{Math.abs(l.txn.qty_delta)}</td>
                      <td className="phone:text-right">
                        <button className={iconButtonClass} aria-label={tx('Bỏ dòng')} onClick={() => toggle(l.txn)}>
                          <Icon name="close" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {manual.map((l) => (
                  <tr key={`m${l.key}`}>
                    <td data-label={tx('Ảnh')}>
                      <ImageCell
                        image={l.image}
                        onPick={(f) => upload(f, (image) => setManualLine(l.key, { image }))}
                        onClear={() => setManualLine(l.key, { image: null })}
                      />
                    </td>
                    <td data-label={tx('Tên')}>
                      <input
                        className="w-40 phone:w-full"
                        aria-label={tx('Tên hàng')}
                        placeholder={tx('Tên *')}
                        value={l.name}
                        onChange={(e) => setManualLine(l.key, { name: e.target.value })}
                      />
                    </td>
                    <td data-label={tx('Mã')}>
                      <input
                        className="w-28 phone:w-full"
                        aria-label={tx('Mã hàng')}
                        placeholder={tx('Mã *')}
                        value={l.code}
                        onChange={(e) => setManualLine(l.key, { code: e.target.value })}
                      />
                    </td>
                    <td data-label={tx('SL/thùng')}>
                      <Num
                        className={`w-20 phone:w-28 ${countClass}`}
                        min={1}
                        step={1}
                        inputMode="numeric"
                        aria-label={tx('Số lượng mỗi thùng')}
                        placeholder={tx('SL *')}
                        value={l.qty}
                        onChange={(qty) => setManualLine(l.key, { qty })}
                      />
                    </td>
                    <td data-label={tx('Số thùng')}>
                      <Num
                        className={`w-16 phone:w-28 ${countClass}`}
                        min={1}
                        step={1}
                        aria-label={tx('Số thùng')}
                        value={l.boxes}
                        onChange={(boxes) => setManualLine(l.key, { boxes })}
                      />
                    </td>
                    <td data-label={tx('Tổng')}>{isCount(l.qty) && isCount(l.boxes) ? l.qty * l.boxes : ''}</td>
                    <td className="phone:text-right">
                      <button
                        className={iconButtonClass}
                        aria-label={tx('Bỏ dòng')}
                        onClick={() => setManual((list) => list.filter((x) => x.key !== l.key))}
                      >
                        <Icon name="close" />
                      </button>
                    </td>
                  </tr>
                ))}
                {count === 0 && (
                  <tr>
                    <td colSpan={7} className="py-4! text-center text-mute">
                      {tx('Chưa có dòng nào')}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
        {!summary && (
          <button
            type="button"
            aria-label={tx('Thêm dòng')}
            title={tx('Thêm dòng')}
            onClick={addManual}
            className="absolute bottom-0 left-1/2 size-8 min-h-0 -translate-x-1/2 translate-y-1/2 rounded-full border border-line-strong bg-white p-0 text-brand shadow-card hover:border-brand hover:bg-soft active:translate-y-1/2 touch:size-10 touch:min-h-0"
          >
            <Icon name="plus" size={16} />
          </button>
        )}
      </div>

      <ErrorMsg error={error} />
      <ModalFooter>
        <button className={secondaryButtonClass} disabled={!ready} onClick={preview}>
          <Icon name="eye" />
          {tx('Xem trước PDF')}
        </button>
        <button disabled={!ready} onClick={save}>
          {tx('Tạo phiếu ({n} dòng)', { n: count })}
        </button>
      </ModalFooter>
    </Modal>
  );
}
