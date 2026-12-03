/* Nút quét QR để mở vật tư, và khung thông tin của vật tư đang mở. */
import { Fragment, lazy, Suspense, useEffect, useState } from 'react';
import { put } from '../../api';
import type { MaterialDetail } from '../../types';
import { useI18n } from '../../i18n';
import { Icon } from '../../icons';
import { Badge, ErrorMsg, Num, iconButtonClass, linkButtonClass, panelClass, secondaryButtonClass, useAction } from '../../ui';

// Thư viện đọc mã QR chỉ tải khi bấm "Quét QR"
const QrScanner = lazy(() => import('./QrScanner'));

/** `onCode` nhận mã vật tư đọc được từ nhãn. */
export function ScanButton({ onCode }: { onCode: (code: string) => void }) {
  const { tx } = useI18n();
  const [scanning, setScanning] = useState(false);
  return (
    <>
      {/* Điện thoại: nút tròn nổi ngay trên menu đáy, cuộn tới đâu cũng bấm được */}
      <button
        className="phone:fixed phone:right-4 phone:bottom-[calc(5rem+env(safe-area-inset-bottom))] phone:z-30 phone:size-14 phone:p-0 phone:shadow-pop"
        title={tx('Quét QR')}
        onClick={() => setScanning(true)}
      >
        <Icon name="scan" className="phone:size-6" />
        <span className="phone:sr-only">{tx('Quét QR')}</span>
      </button>
      {scanning && (
        <Suspense fallback={null}>
          <QrScanner
            onCode={(code) => {
              setScanning(false);
              onCode(code);
            }}
            onClose={() => setScanning(false)}
          />
        </Suspense>
      )}
    </>
  );
}

/** Ngưỡng cảnh báo tồn thấp: Admin đặt hoặc bỏ (để trống). */
function Threshold({ material, editable, onSaved }: { material: MaterialDetail; editable: boolean; onSaved: () => void }) {
  const { tx } = useI18n();
  const [value, setValue] = useState(material.min_qty);
  const { error, busy, run } = useAction();
  useEffect(() => {
    setValue(material.min_qty);
  }, [material.id, material.min_qty]);
  const save = () =>
    run(async () => {
      await put(`/stock/rules/${material.id}`, { min_qty: value });
      onSaved();
    });
  if (!editable) return <div className="text-[13px]">{tx('Ngưỡng cảnh báo: {n}', { n: material.min_qty ?? tx('chưa đặt') })}</div>;
  return (
    <div>
      <label className="flex flex-col gap-1.5 text-xs font-medium text-body">
        {tx('Ngưỡng cảnh báo tồn thấp')}
        <span className="flex gap-2">
          <Num className="min-w-0 flex-1 text-sm font-normal" min={0} placeholder={tx('chưa đặt')} value={value} onChange={setValue} />
          <button
            className={secondaryButtonClass + ' shrink-0 text-sm'}
            disabled={busy || value === material.min_qty || (value !== null && value < 0)}
            onClick={save}
          >
            {tx('Lưu')}
          </button>
        </span>
      </label>
      <ErrorMsg error={error} />
    </div>
  );
}

export type MaterialAction = 'inbound' | 'outbound' | 'stocktake' | 'history';

export function MaterialPanel({
  material,
  isAdmin,
  onAction,
  onLabel,
  onSaved,
  onClose,
}: {
  material: MaterialDetail;
  isAdmin: boolean;
  onAction: (a: MaterialAction) => void;
  onLabel: () => void;
  onSaved: () => void;
  onClose: () => void;
}) {
  const { tx } = useI18n();
  const info = [
    [tx('Quy cách'), material.spec],
    [tx('Chất liệu'), material.material],
    [tx('Đơn vị'), material.unit],
  ] as const;
  /* Điện thoại: mặc định chỉ hiện tổng tồn và thao tác để khung không đẩy nội dung xuống quá xa. */
  const [details, setDetails] = useState(false);
  useEffect(() => {
    setDetails(false);
  }, [material.id]);
  const more = details ? '' : ' phone:hidden';
  return (
    <div className={panelClass + ' ' + (material.is_low ? 'border-danger/40!' : '')} data-material={material.code}>
      <div className="flex items-start justify-between gap-2 border-b border-line py-3 pr-2 pl-4">
        <div className="min-w-0">
          <h2 className="break-all">{material.code}</h2>
          <div>{material.name}</div>
        </div>
        <button className={iconButtonClass} aria-label={tx('Đóng vật tư')} onClick={onClose}>
          <Icon name="close" size={18} />
        </button>
      </div>
      <div className="flex flex-col gap-3 p-4">
        {material.image_url && (
          <img
            src={material.image_url}
            alt={material.name}
            className={'max-h-44 w-full rounded-xl border border-line object-contain' + more}
          />
        )}
        <div className={'rounded-xl px-3.5 py-3 ' + (material.is_low ? 'bg-danger-soft' : 'bg-brand-soft')}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span>
              {tx('Tổng tồn:')} <strong className="text-2xl tabular-nums">{material.total_qty}</strong> {material.unit}
            </span>
            <span className="flex gap-1">
              {/* Như bảng vật tư: chưa từng vào kho và không đặt ngưỡng thì không gọi là hết hàng */}
              {material.total_qty === 0 && (
                <Badge>{material.balances.length === 0 && material.min_qty === null ? tx('Chưa trong kho') : tx('Hết hàng')}</Badge>
              )}
              {material.is_low && (
                <Badge tone="danger">
                  <Icon name="alert" size={12} />
                  {tx('Tồn thấp')}
                </Badge>
              )}
            </span>
          </div>
        </div>
        {material.balances.length > 0 && (
          <ul className={'divide-y divide-line rounded-xl border border-line text-[13px]' + more}>
            {material.balances.map((b) => (
              <li key={`${b.location_id}-${b.position}`} className="flex justify-between gap-3 px-3 py-2">
                <span className="min-w-0 wrap-break-word">
                  {b.location_code}
                  {b.position && ` · ${b.position}`}
                </span>
                <strong className="tabular-nums">{b.qty}</strong>
              </li>
            ))}
          </ul>
        )}
        <dl className={'grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[13px]' + more}>
          {info.map(([label, value]) => (
            <Fragment key={label}>
              <dt className="text-mute">{label}</dt>
              <dd className="wrap-break-word">{value || <span className="text-mute">—</span>}</dd>
            </Fragment>
          ))}
        </dl>
        <div className={more.trim()}>
          <Threshold material={material} editable={isAdmin} onSaved={onSaved} />
        </div>
        <div className="grid grid-cols-2 gap-2 border-t border-line pt-3 phone:grid-cols-[repeat(auto-fit,minmax(8rem,1fr))]">
          <button onClick={() => onAction('inbound')}>
            <Icon name="download" />
            {tx('Nhập kho')}
          </button>
          <button onClick={() => onAction('outbound')}>
            <Icon name="truck" />
            {tx('Xuất kho')}
          </button>
          {isAdmin && (
            <button className={secondaryButtonClass} disabled={!material.received} onClick={() => onAction('stocktake')}>
              <Icon name="check" />
              {tx('Kiểm kê')}
            </button>
          )}
          <button className={secondaryButtonClass} onClick={() => onAction('history')}>
            <Icon name="clock" />
            {tx('Lịch sử')}
          </button>
          <button className={secondaryButtonClass + ' col-span-2 phone:col-span-1'} onClick={onLabel}>
            <Icon name="printer" />
            {tx('In nhãn QR')}
          </button>
        </div>
        {isAdmin && !material.received && <p className="text-xs text-mute">{tx('Chỉ kiểm kê được vật tư đã nhập kho theo PO.')}</p>}
        <button
          type="button"
          className={linkButtonClass + ' hidden phone:inline-flex'}
          aria-expanded={details}
          onClick={() => setDetails(!details)}
        >
          <Icon name="down" className={details ? 'rotate-180' : ''} />
          {details ? tx('Ẩn chi tiết') : tx('Xem tồn từng vị trí và chi tiết')}
        </button>
      </div>
    </div>
  );
}
