import { memo, useState, type CSSProperties, type DragEvent, type MouseEvent } from 'react';
import { CaretIcon, CopyIcon, GripIcon, SettingsIcon, TrashIcon } from './icons';
import type { Lang } from '../../i18n';
import { catLabel, coordLabel, itemById, itemCode, itemsOf, moveItemToCategory, removeItem } from './lib/model';
import { copyToClipboard } from './lib/exporter';
import { generateLines } from './lib/generate';
import type { BomItem, Category } from './lib/types';
import type { Bom } from './useBomController';

function ItemRow({ bom, it, cat }: { bom: Bom; it: BomItem; cat: Category }) {
  const s = bom.state;
  const code = itemCode(s, it);
  return (
    <div
      className={'item' + (bom.ui.selected === it.id ? ' sel' : '')}
      draggable={!bom.lock}
      data-id={it.id}
      onClick={() => bom.selectMarker(it.id)}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', it.id);
        e.dataTransfer.effectAllowed = 'move';
      }}
    >
      {!bom.lock && (
        <span className="grip" aria-hidden="true">
          <GripIcon />
        </span>
      )}
      <span className="idx" style={{ background: cat.color }}>
        {it.no}
      </span>
      <span className="code" title={code}>
        {code}
      </span>
      <span className="coord">{coordLabel(s, it)}</span>
      {!bom.lock && (
        <button
          className="x"
          title={bom.t('bom.remove')}
          onClick={(e) => {
            e.stopPropagation();
            removeItem(s, it.id);
            if (bom.ui.selected === it.id) bom.ui.selected = null;
            bom.commit();
          }}
        >
          <TrashIcon />
        </button>
      )}
    </div>
  );
}

/** Cột bên phải: mã PO và nút cài đặt, danh sách nhóm và vật tư (marker), nút sao chép và sinh dòng vật tư.
    Ngôn ngữ do hệ thống chọn (nút chuyển ở thanh đầu trang). `width`: độ rộng do người dùng kéo (RailResizer). */
function Rail({ bom, width }: { bom: Bom; lang: Lang; dataRev: number; width: number }) {
  const s = bom.state;
  const t = bom.t;
  const [dropId, setDropId] = useState<string | null>(null);
  const locked = bom.lock !== null;

  const onHeadClick = (e: MouseEvent, cat: Category, index: number) => {
    if ((e.target as Element).closest('.caret')) cat.open = cat.open === false;
    else s.current = index;
    bom.commit();
  };

  const onDrop = (e: DragEvent, cat: Category) => {
    e.preventDefault();
    setDropId(null);
    if (bom.lock) return;
    const it = itemById(s, e.dataTransfer.getData('text/plain'));
    if (it && it.catId !== cat.id) {
      moveItemToCategory(s, it, cat.id);
      bom.commit();
    }
  };

  return (
    <aside id="rail" style={{ '--rail-w': width + 'px' } as CSSProperties}>
      <div id="poRow">
        <label htmlFor="poInput">{t('bom.poLabel')}</label>
        <input type="text" id="poInput" value={s.po || ''} readOnly />
        {!locked && (
          <button
            id="openSettings"
            type="button"
            title={t('bom.settings')}
            aria-label={t('bom.settings')}
            onClick={() => bom.openSettings()}
          >
            <SettingsIcon />
          </button>
        )}
      </div>

      <div id="groups">
        {s.cats.map((cat, index) => {
          const items = itemsOf(s, cat.id);
          const isCurrent = index === s.current;
          return (
            <div
              key={cat.id}
              className={
                'group' + (isCurrent ? ' current' : '') + (cat.open === false ? ' collapsed' : '') + (dropId === cat.id ? ' dropping' : '')
              }
              onDragOver={(e) => {
                if (locked) return;
                e.preventDefault();
                setDropId(cat.id);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropId(null);
              }}
              onDrop={(e) => onDrop(e, cat)}
            >
              <div className="ghead" onClick={(e) => onHeadClick(e, cat, index)}>
                <CaretIcon />
                <span className="dot" style={{ background: cat.color }} />
                <span className="gname">
                  {index + 1} {catLabel(bom.lang, cat) || t('bom.unnamedCategory')}
                </span>
                <span className="count">{items.length}</span>
                {isCurrent && <span className="tag">{t('bom.currentTag')}</span>}
              </div>
              <div className="gbody">
                {items.length ? (
                  items.map((it) => <ItemRow key={it.id} bom={bom} it={it} cat={cat} />)
                ) : (
                  <div className="slot">{t('bom.dropHere')}</div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div id="railFoot">
        <button id="copyBtn" type="button" onClick={() => void copyToClipboard(bom)}>
          <CopyIcon />
          <span>{t('bom.copy')}</span>
        </button>
        {/* Bấm được nhiều lần: lần đầu sinh dòng, các lần sau cập nhật dòng theo BOM */}
        <button id="generateBtn" type="button" disabled={locked || !!bom.remote?.closed} onClick={() => void generateLines(bom)}>
          {bom.remote?.generatedAt ? t('bom.sync') : t('bom.generate')}
        </button>
      </div>
    </aside>
  );
}

export default memo(Rail);
