import type { MessageKey, Translate } from '../../i18n';
import type { SaveStatus } from './lib/remote';

const SAVE_KEY: Record<SaveStatus, MessageKey> = {
  pending: 'bom.saveStatePending',
  saving: 'bom.saveStateSaving',
  saved: 'bom.saveStateSaved',
  error: 'bom.saveStateError',
  readOnly: 'bom.saveStateReadOnly',
};

/** Trạng thái lưu lên máy chủ: trên thanh công cụ; điện thoại thì ở đầu phải hàng trên cùng (bom.css ẩn bản kia). */
export default function SaveState({ status, t }: { status: SaveStatus; t: Translate }) {
  return (
    <span className="saveState" role="status" aria-live="polite" data-kind={status}>
      {t(SAVE_KEY[status])}
    </span>
  );
}
