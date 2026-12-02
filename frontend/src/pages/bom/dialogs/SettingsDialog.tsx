import { Dialog } from '../../../ui';
import { CloseIcon, TrashIcon } from '../icons';
import { addCategory, removeCategory, itemsOf } from '../lib/model';
import { LANGS, type LocalizedName } from '../../../i18n';
import type { Bom } from '../useBomController';

/* Hai ô nhập tên: tiếng Việt và tiếng Trung (dữ liệu sao chép dùng cả hai). */
function NameInputs({ bom, obj }: { bom: Bom; obj: { names: LocalizedName } }) {
  return LANGS.map((l) => (
    <input
      key={l}
      type="text"
      className={'nm-' + l}
      data-lang={l}
      lang={l === 'zh' ? 'zh-CN' : 'vi'}
      placeholder={bom.t('bom.missingTr')}
      value={obj.names[l] || ''}
      onChange={(e) => {
        obj.names[l] = e.target.value;
        bom.commit();
      }}
    />
  ));
}

/* Dòng tiêu đề "Tiếng Việt | 中文" phía trên danh sách */
function LangHeader({ bom }: { bom: Bom }) {
  return (
    <div className="row lang-head">
      <span className="n" />
      <span className="sw-spacer" />
      <span className="lh">{bom.t('bom.langVi')}</span>
      <span className="lh">{bom.t('bom.langZh')}</span>
      <span className="del-spacer" />
    </div>
  );
}

/* Hộp thoại Cài đặt: phân loại (nhóm) vật tư. */
export default function SettingsDialog({ bom, onDone }: { bom: Bom; onDone: () => void }) {
  const s = bom.state;
  const t = bom.t;

  const deleteCategory = async (index: number) => {
    const cat = s.cats[index];
    if (s.cats.length <= 1) {
      bom.toast(t('bom.toastKeepOneCat'));
      return;
    }
    const used = itemsOf(s, cat.id).length;
    if (used && !(await bom.confirm({ message: t('bom.confirmDeleteCat', { n: used }), okText: t('bom.deleteCategory') }))) return;
    removeCategory(s, index);
    bom.commit();
  };

  return (
    <Dialog id="settingsDlg" onClose={onDone}>
      <div className="dlg-head">
        <h2>{t('bom.settings')}</h2>
        <button type="button" id="closeSettings" title={t('bom.close')} aria-label={t('bom.close')} onClick={onDone}>
          <CloseIcon />
        </button>
      </div>
      <div className="dlg-body">
        <p className="note">{t('bom.catNote')}</p>
        <div>
          <LangHeader bom={bom} />
          {s.cats.map((cat, index) => (
            <div className="row" key={cat.id}>
              <span className="n">{index + 1}</span>
              <input
                type="color"
                className="sw"
                value={cat.color}
                onChange={(e) => {
                  cat.color = e.target.value;
                  bom.commit();
                }}
              />
              <NameInputs bom={bom} obj={cat} />
              <button type="button" className="del" title={t('bom.deleteCategory')} onClick={() => deleteCategory(index)}>
                <TrashIcon width="15" height="15" />
              </button>
            </div>
          ))}
        </div>
        <button
          type="button"
          className="addrow"
          onClick={() => {
            addCategory(s);
            bom.commit();
          }}
        >
          {t('bom.addCategory')}
        </button>
      </div>
      <div className="dlg-foot">
        <button type="button" className="primary" id="doneSettings" onClick={onDone}>
          {t('bom.done')}
        </button>
      </div>
    </Dialog>
  );
}
