import { lazy, Suspense, useEffect, useState } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { get, patch, errorText, STATUS_LABEL, fmtDay, fmtMoney, fmtPrice } from '../api';
import type { Po, PoLine, PoSummary } from '../types';
import { pickName, useI18n } from '../i18n';
import { Icon } from '../icons';
import { useServerEvents } from '../serverEvents';
import type { SheetChanges, SheetField, SheetValue } from './LineSheet';
import {
  EmptyRow,
  ErrorMsg,
  PageHeader,
  Progress,
  SearchInput,
  TableCard,
  useConfirm,
  chipClass,
  linkButtonClass,
  rowClick,
  rowIconClass,
  segmentClass,
  segmentGroupClass,
  statusClass,
} from '../ui';
import { Comments, LineForm } from './po/LineDialogs';
import { Meta, Overview, type PaymentFlag, PaymentSteps } from './po/LineParts';
import { Cards, DueWarningModal, type LineFilter, NO_FILTER, StatusMenu, passes } from './po/Summary';

// Gantt chỉ tải khi người dùng chuyển sang cách xem này
const Gantt = lazy(() => import('./gantt/Gantt'));
// Bảng tính: sửa trực tiếp từng ô của mọi dòng
const LineSheet = lazy(() => import('./LineSheet'));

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
    // Tiến độ làm mẫu đổi: chỉ cần tải lại thẻ chỉ số (Gantt tự tải lại phần của nó)
    if (e.type === 'sync' || (e.type === 'stages' && e.po === Number(id)))
      get<PoSummary>(`/pos/${id}/summary`)
        .then(setSummary)
        .catch(() => {});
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
      <Cards
        s={summary}
        filter={filter}
        onFilter={setFilter}
        onEditWarning={() => setEditingWarning(true)}
        onOpenGantt={() => setMode('gantt')}
      />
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
            onEditLine={setEditing}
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
