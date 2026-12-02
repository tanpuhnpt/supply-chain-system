import type { ReactNode } from 'react';
import { DrawingIcon, ListIcon, SettingsIcon } from './icons';
import SaveState from './SaveState';
import type { SaveStatus } from './lib/remote';
import type { Bom } from './useBomController';

/** Điện thoại mỗi lúc chỉ hiện một trong hai phần: bản vẽ (khu vẽ) hoặc vật tư (cột bên phải). */
export type PhoneView = 'drawing' | 'items';

interface Props {
  bom: Bom;
  view: PhoneView;
  onChange: (v: PhoneView) => void;
  saveState: SaveStatus;
  back?: ReactNode;
}

/** Hai đầu của hàng trên cùng, chỉ hiện trên điện thoại (bom.css). Đầu trái: nút quay về và mã PO. Đầu phải: hai nút
    chọn phần đang xem, kèm trạng thái lưu (đang xem bản vẽ) hoặc nút cài đặt (đang xem vật tư). Đang xem bản vẽ,
    thanh công cụ nằm giữa hai đầu. */
export default function ViewSwitch({ bom, view, onChange, saveState, back }: Props) {
  const s = bom.state;
  const t = bom.t;
  return (
    <>
      <div id="barStart">
        {back}
        <span className="lb">{t('bom.poLabel')}</span>
        <span className="po">{s.po}</span>
      </div>
      <div id="barEnd">
        {view === 'drawing' && <SaveState status={saveState} t={t} />}
        {view === 'items' && !bom.lock && (
          <button
            type="button"
            className="settings"
            title={t('bom.settings')}
            aria-label={t('bom.settings')}
            onClick={() => bom.openSettings()}
          >
            <SettingsIcon />
          </button>
        )}
        <div className="seg" role="group" aria-label={t('bom.viewSwitch')}>
          <button
            type="button"
            title={t('bom.viewDrawing')}
            aria-label={t('bom.viewDrawing')}
            aria-pressed={view === 'drawing'}
            onClick={() => onChange('drawing')}
          >
            <DrawingIcon />
          </button>
          <button
            type="button"
            title={t('bom.viewItems')}
            aria-label={t('bom.viewItems') + ' ' + s.items.length}
            aria-pressed={view === 'items'}
            onClick={() => onChange('items')}
          >
            <ListIcon />
            <span className="count">{s.items.length}</span>
          </button>
        </div>
      </div>
    </>
  );
}
