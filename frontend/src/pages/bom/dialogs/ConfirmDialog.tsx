import { useEffect, useRef } from 'react';
import { Dialog } from '../../../ui';
import { CloseIcon } from '../icons';
import type { Bom, ConfirmOptions } from '../useBomController';

/* Hộp thoại xác nhận riêng của phần mềm (thay cho confirm() của trình duyệt).
   req: { message, title?, okText?, danger?, hideCancel? }; nút ✕, Esc hoặc bấm ra ngoài hộp thoại = huỷ. */
export default function ConfirmDialog({ bom, req, onResult }: { bom: Bom; req: ConfirmOptions; onResult: (ok: boolean) => void }) {
  const okRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    okRef.current && okRef.current.focus();
  }, []);

  return (
    <Dialog id="confirmDlg" onClose={(value) => onResult(value === 'ok')}>
      <form method="dialog">
        <div className="dlg-head">
          <h2 id="confirmTitle">{req.title || bom.t('bom.confirmTitle')}</h2>
          <button type="button" title={bom.t('bom.close')} aria-label={bom.t('bom.close')} onClick={() => onResult(false)}>
            <CloseIcon />
          </button>
        </div>
        <div className="dlg-body">
          <p id="confirmMsg">{req.message || ''}</p>
        </div>
        <div className="dlg-foot">
          {!req.hideCancel && (
            <button type="submit" value="cancel" id="confirmCancel">
              {bom.t('bom.cancel')}
            </button>
          )}
          <button ref={okRef} type="submit" value="ok" id="confirmOk" className={'primary' + (req.danger !== false ? ' danger' : '')}>
            {req.okText || bom.t('bom.confirmOk')}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
