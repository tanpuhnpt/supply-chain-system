import { useEffect, useState, type ReactNode } from 'react';
import './bom.css';
import { useI18n } from '../../i18n';
import { createState } from './lib/model';
import { createRemote, type SaveStatus } from './lib/remote';
import { useBomController } from './useBomController';
import Stage from './Stage';
import Rail from './Rail';
import RailResizer, { useRailWidth } from './RailResizer';
import SettingsDialog from './dialogs/SettingsDialog';
import ConfirmDialog from './dialogs/ConfirmDialog';

type Phase = { kind: 'loading' } | { kind: 'error'; msg: string } | { kind: 'ready' };

/** Bàn làm việc BOM: đặt toạ độ vật tư lên bản vẽ của một PO.
    Dữ liệu lưu ở máy chủ theo từng PO (xem backend/src/routes/bom.ts), tự lưu sau mỗi thay đổi.
    `back`: nút quay về, đặt ở đầu thanh trên cùng của khu vẽ. Cột bên phải kéo được để đổi độ rộng. */
export default function BomWorkbench({ poId, back }: { poId: number; back?: ReactNode }) {
  const { lang, t } = useI18n();
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [saveState, setSaveState] = useState<SaveStatus>('saved');
  const { bom, revs, toast, dialog, closeDialog, confirmReq, resolveConfirm } = useBomController();
  const [railWidth, setRailWidth] = useRailWidth();
  bom.lang = lang; // đồng bộ ngôn ngữ giao diện toàn hệ thống cho bộ điều khiển (bom.t dùng giá trị này)

  /* Tải bàn làm việc của PO; rời trang thì lưu nốt phần chưa lưu. */
  useEffect(() => {
    let alive = true;
    const remote = createRemote(poId, {
      getState: () => bom.state,
      onStatus: setSaveState,
      onError: bom.toast,
      tr: (key, params) => bom.t(key, params),
      onLockedElsewhere: async () => {
        bom.toast(bom.t('bom.remoteLockedElsewhere'));
        const reload = await bom.confirm({
          message: bom.t('bom.remoteLockedElsewhere'), okText: bom.t('bom.remoteReload'), danger: false,
        });
        if (reload) window.location.reload();
      },
    });
    bom.remote = remote;

    remote.init().then((error) => {
      if (!alive) return;
      if (error) { setPhase({ kind: 'error', msg: error }); return; }
      bom.state = createState(remote.initialState, remote.poNumber);
      bom.ui.imageSelected = null;
      bom.ui.selected = null;
      bom.lock = remote.linesGenerated ? 'generated' : null;
      setSaveState(remote.linesGenerated ? 'locked' : remote.closed ? 'readOnly' : 'saved');
      setPhase({ kind: 'ready' });
    });

    const onHide = () => remote.flushOnLeave();
    const onBeforeUnload = (e: BeforeUnloadEvent) => { if (remote.hasUnsaved()) { e.preventDefault(); e.returnValue = ''; } };
    const onVisibility = () => { if (document.visibilityState === 'hidden') void remote.flush(); };
    window.addEventListener('pagehide', onHide);
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      alive = false;
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('visibilitychange', onVisibility);
      remote.destroy();
      bom.remote = null;
    };
  }, [poId, bom]);

  return (
    <div className="bomapp">
      {phase.kind === 'loading' && <div className="bom-fatal bom-loading">{back}<p>{t('common.loading')}</p></div>}
      {phase.kind === 'error' && <div className="bom-fatal">{back}<p>{phase.msg}</p></div>}
      {phase.kind === 'ready' && (
        <>
          <Stage bom={bom} lang={lang} saveState={saveState} dataRev={revs.data} viewRev={revs.view} back={back} />
          <RailResizer width={railWidth} onChange={setRailWidth} />
          <Rail bom={bom} lang={lang} dataRev={revs.data} width={railWidth} />
          {dialog?.type === 'settings' && <SettingsDialog bom={bom} onDone={closeDialog} />}
          {confirmReq && <ConfirmDialog bom={bom} req={confirmReq} onResult={resolveConfirm} />}
          <div id="toast" className={toast.on ? 'on' : ''}>{toast.msg}</div>
        </>
      )}
    </div>
  );
}
