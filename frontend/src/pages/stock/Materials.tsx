/* Trang Kho, tab Vật tư: số liệu chung, bảng xuất nhiều và bảng vật tư kèm tồn từng chỗ. */
import { useState, type ReactNode } from 'react';
import type { Balance, StockStats } from '../../types';
import { msg, useI18n, type UiText } from '../../i18n';
import { Icon } from '../../icons';
import {
  Badge,
  EmptyRow,
  ErrorMsg,
  Pagination,
  SearchInput,
  StatCard,
  StatGrid,
  TableCard,
  chipClass,
  chipRowClass,
  panelClass,
  rowClick,
  textButtonClass,
  usePaged,
} from '../../ui';

/** Màu hạng 1, 2, 3 trong bảng xuất nhiều. */
export const RANK_COLORS = ['bg-amber-200 text-amber-950', 'bg-teal-100 text-teal-800', 'bg-sky-100 text-sky-800'];

/** Bảng xếp hạng vật tư xuất nhiều. Luôn đủ 5 hàng để khung không đổi chiều cao khi dữ liệu ít hay nhiều. */
/** `collapse`: thu gọn được (điện thoại), chỉ còn tiêu đề; bấm tiêu đề để mở hoặc gọn lại. */
export function TopUsed({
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
export type Level = '' | 'stocked' | 'unstocked' | 'low' | 'empty';
export const SCOPES: readonly (readonly [Level, UiText])[] = [
  ['', msg('Tất cả')],
  ['stocked', msg('Trong kho')],
  ['unstocked', msg('Chưa trong kho')],
];
export const STOCK_LEVELS: readonly (readonly [Level, UiText])[] = [
  ['low', msg('Tồn thấp')],
  ['empty', msg('Hết hàng')],
];
export const inStock = (level: Level) => level === 'stocked' || level === 'low' || level === 'empty';
/** Tham số lọc gửi máy chủ (xem GET /stock/balances). */
export const LEVEL_QUERY: Record<Level, string> = {
  '': '&all=1',
  stocked: '',
  unstocked: '&level=unstocked',
  low: '&level=low',
  empty: '&level=empty',
};

/** Tab Vật tư: số liệu chung và bảng vật tư kèm tồn từng chỗ; bấm dòng để mở khung vật tư. */
/** `side`: khung vật tư hoặc bảng xuất nhiều, đặt giữa thẻ số liệu và bảng vật tư (điện thoại); màn hình khác để
    chúng ở cột bên phải (xem StockPage). */
export function Overview({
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
        <StatGrid trio>
          <StatCard label={tx('Số loại vật tư có tồn')} value={stats.material_count} icon="stock" tone="teal" />
          <StatCard
            label={tx('Cảnh báo tồn thấp')}
            value={stats.low_count}
            alert={stats.low_count > 0}
            icon="alert"
            tone="coral"
            pressed={level === 'low'}
            onClick={() => setLevel(level === 'low' ? '' : 'low')}
          />
          <StatCard label={tx('Biến động 24 giờ')} value={stats.moves_24h} icon="swap" tone="sky" />
        </StatGrid>
      )}
      {side}
      {/* Sau mỗi giao dịch (`version` đổi) dựng lại bảng; khung vật tư ở trên giữ nguyên trạng thái */}
      <Balances key={version} initialSearch={initialSearch} level={level} onLevel={setLevel} onOpen={(id) => onOpen({ id })} />
    </>
  );
}

export function Balances({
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
          {/* Màn rộng: hai nhóm nút là con của thanh công cụ (`contents`); điện thoại: chung một hàng vuốt ngang */}
          <div className={'contents phone:flex phone:gap-2 ' + chipRowClass}>
            <div className="flex flex-wrap gap-1.5 phone:flex-nowrap">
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
              <div
                role="group"
                aria-label={tx('Mức tồn')}
                className="flex flex-wrap gap-1.5 border-l border-line-strong pl-2 phone:flex-nowrap"
              >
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
          </div>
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
/** Cách chỉ ra một vật tư: id (chọn trên giao diện) hoặc mã (quét QR, gõ tay). */
export type MaterialKey = { id: number } | { code: string };
