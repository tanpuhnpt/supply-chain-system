/* Mở một vật tư (quét QR hoặc tìm theo mã, tên) và khung thông tin của vật tư đang mở. */
import { lazy, Suspense, useEffect, useState } from 'react';
import { get, put } from '../../api';
import type { Material, MaterialDetail } from '../../types';
import { useI18n } from '../../i18n';
import { Icon } from '../../icons';
import { Badge, ErrorMsg, Num, SearchInput, iconButtonClass, linkButtonClass, panelClass, secondaryButtonClass, useAction, useDismiss } from '../../ui';

// Thư viện đọc mã QR chỉ tải khi bấm "Quét QR"
const QrScanner = lazy(() => import('./QrScanner'));

const MAX_RESULTS = 8;

/** `open` nhận id (chọn trong kết quả) hoặc mã (quét QR, gõ rồi Enter). */
export function MaterialFinder({ open }: { open: (by: { id: number } | { code: string }) => void }) {
  const { tx } = useI18n();
  const [text, setText] = useState('');
  const [results, setResults] = useState<Material[]>([]);
  const [scanning, setScanning] = useState(false);
  useEffect(() => {
    let alive = true;
    if (!text.trim()) { setResults([]); return; }
    void get<Material[]>(`/catalog/materials?limit=${MAX_RESULTS}&q=${encodeURIComponent(text.trim())}`).then((r) => { if (alive) setResults(r); });
    return () => { alive = false; };
  }, [text]);
  const choose = (by: { id: number } | { code: string }) => { setText(''); setScanning(false); open(by); };
  const ref = useDismiss(results.length > 0, () => setResults([]));

  return (
    <div ref={ref} className="relative w-110 max-w-full phone:w-full">
      <div className="flex gap-2">
        <SearchInput
          className="flex-1" placeholder={tx('Mở vật tư theo mã hoặc tên…')} value={text} onChange={(e) => setText(e.target.value)}
          // Máy quét cầm tay gõ mã rồi gửi Enter
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && text.trim()) choose({ code: text.trim() }); }}
        />
        <button className="shrink-0" onClick={() => setScanning(true)}><Icon name="scan" />{tx('Quét QR')}</button>
      </div>
      {results.length > 0 && (
        <ul className="absolute inset-x-0 top-full z-20 mt-1 max-h-80 overflow-auto rounded-2xl border border-line bg-white p-1.5 shadow-pop">
          {results.map((m) => (
            <li key={m.id}>
              <button className="w-full justify-start gap-2 rounded-xl bg-transparent px-2.5 py-1.5 text-left font-normal text-ink hover:bg-soft" onClick={() => choose({ id: m.id })}>
                <strong>{m.code}</strong> <span className="min-w-0 truncate text-mute">{m.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {scanning && <Suspense fallback={null}><QrScanner onCode={(code) => choose({ code })} onClose={() => setScanning(false)} /></Suspense>}
    </div>
  );
}

/** Ngưỡng cảnh báo tồn thấp: Admin đặt hoặc bỏ (để trống). */
function Threshold({ material, editable, onSaved }: { material: MaterialDetail; editable: boolean; onSaved: () => void }) {
  const { tx } = useI18n();
  const [value, setValue] = useState(material.min_qty);
  const { error, busy, run } = useAction();
  useEffect(() => { setValue(material.min_qty); }, [material.id, material.min_qty]);
  const save = () => run(async () => { await put(`/stock/rules/${material.id}`, { min_qty: value }); onSaved(); });
  if (!editable) return <div className="text-[13px]">{tx('Ngưỡng cảnh báo: {n}', { n: material.min_qty ?? tx('chưa đặt') })}</div>;
  return (
    <div>
      <label className="flex flex-col gap-1.5 text-xs font-medium text-body">
        {tx('Ngưỡng cảnh báo tồn thấp')}
        <span className="flex gap-2">
          <Num className="min-w-0 flex-1 text-sm font-normal" min={0} placeholder={tx('chưa đặt')} value={value} onChange={setValue} />
          <button className={secondaryButtonClass + ' shrink-0 text-sm'} disabled={busy || value === material.min_qty || (value !== null && value < 0)} onClick={save}>{tx('Lưu ngưỡng')}</button>
        </span>
      </label>
      <ErrorMsg error={error} />
    </div>
  );
}

export type MaterialAction = 'inbound' | 'outbound' | 'stocktake' | 'history';

export function MaterialPanel({ material, isAdmin, onAction, onLabel, onSaved, onClose }: {
  material: MaterialDetail; isAdmin: boolean; onAction: (a: MaterialAction) => void; onLabel: () => void; onSaved: () => void; onClose: () => void;
}) {
  const { tx } = useI18n();
  const specs = [material.spec, material.material].filter(Boolean).join(' · ');
  /* Điện thoại: mặc định chỉ hiện tổng tồn và thao tác để khung không đẩy nội dung xuống quá xa. */
  const [details, setDetails] = useState(false);
  useEffect(() => { setDetails(false); }, [material.id]);
  const more = details ? '' : ' phone:hidden';
  return (
    <div className={panelClass + ' ' + (material.is_low ? 'border-danger/40!' : '')} data-material={material.code}>
      <div className="flex items-start justify-between gap-2 border-b border-line py-3 pr-2 pl-4">
        <div className="min-w-0">
          <h2 className="break-all">{material.code}</h2>
          <div>{material.name}</div>
          {specs && <div className="text-xs text-mute">{specs}</div>}
        </div>
        <button className={iconButtonClass} aria-label={tx('Đóng vật tư')} onClick={onClose}><Icon name="close" size={18} /></button>
      </div>
      <div className="flex flex-col gap-3 p-4">
        {material.image_url && <img src={material.image_url} alt={material.name} className={'max-h-44 w-full rounded-xl border border-line object-contain' + more} />}
        <div className={'rounded-xl px-3.5 py-3 ' + (material.is_low ? 'bg-danger-soft' : 'bg-brand-soft')}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span>{tx('Tổng tồn:')} <strong className="text-2xl tabular-nums">{material.total_qty}</strong> {material.unit}</span>
            <span className="flex gap-1">
              {material.total_qty === 0 && <Badge>{tx('Hết hàng')}</Badge>}
              {material.is_low && <Badge tone="danger"><Icon name="alert" size={12} />{tx('Tồn thấp')}</Badge>}
            </span>
          </div>
        </div>
        {material.balances.length > 0 && (
          <ul className={'divide-y divide-line rounded-xl border border-line text-[13px]' + more}>
            {material.balances.map((b) => (
              <li key={`${b.location_id}-${b.position}`} className="flex justify-between gap-3 px-3 py-2">
                <span className="min-w-0 wrap-break-word">{b.location_code}{b.position && ` · ${b.position}`}</span>
                <strong className="tabular-nums">{b.qty}</strong>
              </li>
            ))}
          </ul>
        )}
        <div className={more.trim()}><Threshold material={material} editable={isAdmin} onSaved={onSaved} /></div>
        <div className="grid grid-cols-2 gap-2 border-t border-line pt-3 phone:grid-cols-[repeat(auto-fit,minmax(8rem,1fr))]">
          <button onClick={() => onAction('inbound')}><Icon name="download" />{tx('Nhập kho')}</button>
          <button onClick={() => onAction('outbound')}><Icon name="truck" />{tx('Xuất kho')}</button>
          {isAdmin && <button className={secondaryButtonClass} onClick={() => onAction('stocktake')}><Icon name="check" />{tx('Kiểm kê')}</button>}
          <button className={secondaryButtonClass} onClick={() => onAction('history')}><Icon name="clock" />{tx('Lịch sử')}</button>
          <button className={secondaryButtonClass + ' col-span-2 phone:col-span-1'} onClick={onLabel}><Icon name="printer" />{tx('In nhãn QR')}</button>
        </div>
        <button type="button" className={linkButtonClass + ' hidden phone:inline-flex'} aria-expanded={details} onClick={() => setDetails(!details)}>
          <Icon name="down" className={details ? 'rotate-180' : ''} />{details ? tx('Ẩn chi tiết') : tx('Xem tồn từng vị trí và chi tiết')}
        </button>
      </div>
    </div>
  );
}
