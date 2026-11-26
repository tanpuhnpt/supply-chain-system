import { useState } from 'react';
import { post, patch, api } from './api';
import { useI18n, type UiText } from './i18n';
import { Icon } from './icons';
import { EmptyRow, ErrorMsg, MoreRows, SearchInput, TableCard, useAction, useConfirm, usePaged, linkButtonClass, rowClick, textButtonClass } from './ui';

type CatalogRow = { id: number } & Record<string, string | number | null>;

interface Props {
  name: 'materials' | 'locations';
  /** [khóa, tên cột] — tên cột viết bằng tiếng Việt, hiển thị qua tx(). */
  cols: readonly (readonly [string, UiText])[];
  /** Được thêm (và sửa, nếu có `required`). */
  canWrite: boolean;
  /** Có nút "Sửa" trên từng dòng; đây là cột không được để trống. */
  required?: string;
  /** Có nút "Vô hiệu hóa" trên từng dòng. */
  canDeactivate?: boolean;
  /** Cột chỉ để xem (không thêm, không sửa ở bảng này). */
  info?: readonly (readonly [string, UiText])[];
  /** Đổi giá trị thì tải lại danh sách. */
  refresh?: number;
  /** Bấm vào dòng (ngoài các nút) để mở mục đó. */
  onOpen?: (id: number) => void;
}

/** Bảng danh mục: tìm, thêm trên dòng đầu, sửa và vô hiệu hóa tùy loại; danh sách dài tải theo trang. */
export default function CatalogTable({ name, cols, canWrite, required, canDeactivate, info = [], refresh, onOpen }: Props) {
  const { tx } = useI18n();
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<{ id: number; values: Record<string, string> } | null>(null);
  const { error, busy, run, setError } = useAction();
  const [confirmDialog, confirm] = useConfirm();
  const list = usePaged<CatalogRow>(`/catalog/${name}?q=${encodeURIComponent(search)}`, 200, refresh);
  const rows = list.items;

  const add = () => run(async () => {
    const body = Object.fromEntries(Object.entries(draft).filter(([, v]) => v !== ''));
    await post(`/catalog/${name}`, body); setDraft({}); list.reload();
  });
  const deactivate = async (r: CatalogRow) => {
    const label = String(r[cols[0][0]] ?? '');
    if (!(await confirm({
      title: tx('Vô hiệu hóa {name}?', { name: label }), danger: true, okText: tx('Vô hiệu hóa'),
      message: tx('Mục này sẽ không còn hiện trong danh sách chọn. Dữ liệu cũ vẫn giữ nguyên.'),
    }))) return;
    void run(async () => { await api('DELETE', `/catalog/${name}/${r.id}`); list.reload(); });
  };
  const startEdit = (r: CatalogRow) => {
    setError('');
    setEditing({ id: r.id, values: Object.fromEntries(cols.map(([k]) => [k, String(r[k] ?? '')])) });
  };
  const cancelEdit = () => { setError(''); setEditing(null); };
  const save = () => run(async () => {
    if (!editing) return;
    // Ô để trống gửi null để xóa giá trị cũ
    const body = Object.fromEntries(Object.entries(editing.values).map(([k, v]) => [k, v.trim() || null]));
    await patch(`/catalog/${name}/${editing.id}`, body); setEditing(null); list.reload();
  });

  const input = 'w-full min-w-28';

  return (
    <div>
      <ErrorMsg error={error || list.error} />
      <TableCard pin={false} footer={<MoreRows count={rows.length} hasMore={list.hasMore} busy={list.busy} onMore={list.loadMore} />}
        toolbar={<SearchInput className="w-72 max-sm:w-full" placeholder={tx('Tìm…')} value={search} onChange={(e) => setSearch(e.target.value)} />}>
        <table>
          <thead><tr>{[...cols, ...info].map(([k, l]) => <th key={k}>{tx(l)}</th>)}<th><span className="sr-only">{tx('Thao tác')}</span></th></tr></thead>
          <tbody>
            {canWrite && (
              <tr className="bg-page">
                {cols.map(([k, l]) => <td key={k}><input className={input} aria-label={tx(l)} placeholder={tx(l)} value={draft[k] ?? ''} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} /></td>)}
                {info.map(([k]) => <td key={k} />)}
                <td className="text-right"><button onClick={add}><Icon name="plus" />{tx('Thêm')}</button></td>
              </tr>
            )}
            {rows.map((r) => (required && editing?.id === r.id ? (
              <tr key={r.id}>
                {cols.map(([k, l]) => (
                  <td key={k}>
                    <input className={input} aria-label={tx(l)} value={editing.values[k]} onChange={(e) => setEditing({ ...editing, values: { ...editing.values, [k]: e.target.value } })} />
                  </td>
                ))}
                {info.map(([k]) => <td key={k}>{r[k]}</td>)}
                <td>
                  <div className="flex justify-end gap-1">
                    <button disabled={busy || !editing.values[required].trim()} onClick={save}>{tx('Lưu')}</button>
                    <button className={linkButtonClass} disabled={busy} onClick={cancelEdit}>{tx('Hủy')}</button>
                  </div>
                </td>
              </tr>
            ) : (
              <tr key={r.id} {...(onOpen ? rowClick(() => onOpen(r.id)) : {})}>
                {[...cols, ...info].map(([k], i) => (
                  <td key={k} className={i === 0 ? 'font-semibold' : ''}>
                    {/* Cột đầu là nút để mở được bằng bàn phím */}
                    {i === 0 && onOpen
                      ? <button className={textButtonClass + ' font-semibold max-sm:min-h-11'} onClick={() => onOpen(r.id)}>{r[k]}</button>
                      : r[k] ?? <span className="text-mute">—</span>}
                  </td>
                ))}
                <td>
                  <div className="flex justify-end gap-1">
                    {required && canWrite && <button className={linkButtonClass} onClick={() => startEdit(r)}><Icon name="edit" />{tx('Sửa')}</button>}
                    {canDeactivate && <button className={linkButtonClass + ' text-danger hover:bg-danger-soft'} onClick={() => void deactivate(r)}>{tx('Vô hiệu hóa')}</button>}
                  </div>
                </td>
              </tr>
            )))}
            {list.loaded && rows.length === 0 && !canWrite && <EmptyRow cols={cols.length + info.length + 1}>{tx('Không có mục nào')}</EmptyRow>}
          </tbody>
        </table>
      </TableCard>
      {confirmDialog}
    </div>
  );
}
