import { useEffect, useRef, useState, type ReactNode } from 'react';
import './bom.css';
import { useI18n } from '../../i18n';
import { useServerEvents } from '../../serverEvents';
import { createState, imageOf, itemById } from './lib/model';
import { createRemote, type SaveStatus } from './lib/remote';
import { revealPoint } from './lib/view';
import { RotateIcon } from './icons';
import { useBomController } from './useBomController';
import ViewSwitch, { type PhoneView } from './ViewSwitch';
import Stage from './Stage';
import Rail from './Rail';
import RailResizer, { useRailWidth } from './RailResizer';
import SettingsDialog from './dialogs/SettingsDialog';
import ConfirmDialog from './dialogs/ConfirmDialog';

type Phase = { kind: 'loading' } | { kind: 'error'; msg: string } | { kind: 'ready' };

/** Bàn làm việc BOM: đặt toạ độ vật tư lên bản vẽ của một PO.
    Dữ liệu lưu ở máy chủ theo từng PO (xem backend/src/routes/bom.ts), tự lưu sau mỗi thay đổi.
    `back`: nút quay về, đặt ở đầu thanh trên cùng của khu vẽ. Cột bên phải kéo được để đổi độ rộng.
    Điện thoại chỉ dùng được khi xoay ngang (cầm dọc thì nhắc xoay máy) và chỉ hiện khu vẽ hoặc cột bên phải,
    chọn bằng ViewSwitch; `back` khi đó nằm ở đầu trái hàng trên cùng. */
export default function BomWorkbench({ poId, back }: { poId: number; back?: ReactNode }) {
  const { lang, t } = useI18n();
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [saveState, setSaveState] = useState<SaveStatus>('saved');
  const { bom, revs, toast, dialog, closeDialog, confirmReq, resolveConfirm } = useBomController();
  const [railWidth, setRailWidth] = useRailWidth();
  bom.lang = lang; // đồng bộ ngôn ngữ giao diện toàn hệ thống cho bộ điều khiển (bom.t dùng giá trị này)
  const [stale, setStale] = useState(false); // BOM đã đổi ở nơi khác, đang tạm dừng lưu
  const [reloads, setReloads] = useState(0); // tăng để tải lại bàn làm việc
  const [view, setView] = useState<PhoneView>('drawing'); // chỉ có tác dụng trên điện thoại
  const rootRef = useRef<HTMLDivElement>(null);

  /* Safari trên iPhone, iPad vẫn phóng to trang (thu hết cỡ thì mở màn hình các thẻ) khi chụm hai ngón, kể cả khi
     CSS đã chặn: chặn sự kiện gesture* trong khu BOM. Máy dùng chuột (touchpad trên macOS) giữ nguyên. */
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !window.matchMedia('(pointer: coarse)').matches) return;
    const block = (e: Event) => e.preventDefault();
    const types = ['gesturestart', 'gesturechange'];
    types.forEach((type) => root.addEventListener(type, block, { passive: false }));
    return () => types.forEach((type) => root.removeEventListener(type, block));
  }, []);

  /* Đổi phần đang xem trên điện thoại: marker đang chọn phải nằm trong tầm nhìn ở phần mới. */
  const changeView = (next: PhoneView) => {
    setView(next);
    requestAnimationFrame(() => {
      const id = bom.ui.selected;
      if (!id) return;
      if (next === 'items') {
        rootRef.current?.querySelector('#rail .item.sel')?.scrollIntoView({ block: 'nearest' });
        return;
      }
      const it = itemById(bom.state, id);
      const im = it && imageOf(bom.state, it);
      if (it && im && revealPoint(bom.state, bom.vpSize(), im.ox + it.x * im.w, im.oy + it.y * im.h)) bom.commit({ view: true });
    });
  };

  /* Tải bàn làm việc của PO; rời trang thì lưu nốt phần chưa lưu. */
  useEffect(() => {
    let alive = true;
    setPhase({ kind: 'loading' });
    setStale(false);
    const remote = createRemote(poId, {
      getState: () => bom.state,
      onStatus: setSaveState,
      onError: bom.toast,
      onStale: setStale,
      tr: (key, params) => bom.t(key, params),
    });
    bom.remote = remote;

    remote.init().then((error) => {
      if (!alive) return;
      if (error) {
        setPhase({ kind: 'error', msg: error });
        return;
      }
      bom.state = createState(remote.initialState, remote.poNumber);
      bom.ui.imageSelected = null;
      bom.ui.selected = null;
      bom.lock = null;
      setSaveState(remote.closed ? 'readOnly' : 'saved');
      setPhase({ kind: 'ready' });
    });

    const onHide = () => remote.flushOnLeave();
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (remote.hasUnsaved()) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') void remote.flush();
    };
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
  }, [poId, bom, reloads]);

  /* Người khác (hoặc thẻ khác) lưu BOM này, hay tên vật tư được sửa ở dòng PO: báo cho người dùng chọn. */
  useServerEvents((e) => {
    const remote = bom.remote;
    if (!remote || phase.kind !== 'ready') return;
    if (e.type === 'bom' && e.po === poId && e.origin !== remote.clientId) remote.markStale();
    else if (e.type === 'sync') void remote.checkStale();
  });
  // Thay đổi xảy ra trong lúc đang tải thì không có sự kiện nào bắt được: hỏi lại một lần khi tải xong
  useEffect(() => {
    if (phase.kind === 'ready') void bom.remote?.checkStale();
  }, [phase, bom]);

  return (
    <div className="bomapp" ref={rootRef} data-view={view}>
      {phase.kind === 'loading' && (
        <div className="bom-fatal bom-loading">
          {back}
          <p>{t('common.loading')}</p>
        </div>
      )}
      {phase.kind === 'error' && (
        <div className="bom-fatal">
          {back}
          <p>{phase.msg}</p>
        </div>
      )}
      {phase.kind === 'ready' && (
        <>
          <div id="rotateHint">
            <div className="back">{back}</div>
            <RotateIcon />
            <strong>{t('bom.rotateTitle')}</strong>
            <p>{t('bom.rotateSub')}</p>
          </div>
          <ViewSwitch bom={bom} view={view} onChange={changeView} saveState={saveState} back={back} />
          <Stage bom={bom} lang={lang} saveState={saveState} dataRev={revs.data} viewRev={revs.view} back={back} />
          <RailResizer width={railWidth} onChange={setRailWidth} />
          <Rail bom={bom} lang={lang} dataRev={revs.data} width={railWidth} />
          {dialog?.type === 'settings' && <SettingsDialog bom={bom} onDone={closeDialog} />}
          {confirmReq && <ConfirmDialog bom={bom} req={confirmReq} onResult={resolveConfirm} />}
          {stale && (
            <div id="staleBar" role="alert">
              <p>{t('bom.staleMessage')}</p>
              <div>
                <button type="button" className="primary" onClick={() => setReloads((n) => n + 1)}>
                  {t('bom.staleReload')}
                </button>
                <button type="button" onClick={() => bom.remote?.keepMine()}>
                  {t('bom.staleKeep')}
                </button>
              </div>
            </div>
          )}
          <div id="toast" className={toast.on ? 'on' : ''}>
            {toast.msg}
          </div>
        </>
      )}
    </div>
  );
}
