/* Trang Kho: lịch sử giao dịch kho của vật tư đang mở. */
import { useEffect, useState } from 'react';
import { fmtDate } from '../../api';
import type { StockTransaction } from '../../types';
import { msg, useI18n, type UiText } from '../../i18n';
import { Icon } from '../../icons';
import {
  Badge,
  EmptyRow,
  ErrorMsg,
  Pagination,
  SearchInput,
  TableCard,
  chipClass,
  rowClick,
  textButtonClass,
  usePaged,
  type Tone,
} from '../../ui';
import { type FormProps } from './forms';

export const TYPE_LABEL: Record<StockTransaction['type'], UiText> = {
  inbound: msg('Nhập'),
  outbound: msg('Xuất'),
  adjustment: msg('Kiểm kê'),
};
export const TYPE_TONE: Record<StockTransaction['type'], Tone> = { inbound: 'ok', outbound: 'info', adjustment: 'warn' };

export const RANGES = [
  ['today', msg('Hôm nay')],
  ['3d', msg('3 ngày')],
  ['week', msg('Tuần')],
  ['month', msg('Tháng')],
  ['', msg('Tất cả')],
] as const;

export function History({ material, onDocument }: Pick<FormProps, 'material' | 'onDocument'>) {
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
