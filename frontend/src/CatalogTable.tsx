import { useRef, useState, type FormEvent } from 'react';
import { post, patch, api } from './api';
import { useI18n, type UiText } from './i18n';
import { Icon } from './icons';
import {
  EmptyRow,
  ErrorMsg,
  Field,
  Modal,
  ModalFooter,
  Pagination,
  SearchInput,
  TableCard,
  useAction,
  useConfirm,
  usePaged,
  linkButtonClass,
  secondaryButtonClass,
} from './ui';

type CatalogRow = { id: number } & Record<string, string | number | null>;

interface Props {
  name: 'locations';
  /** [khóa, tên cột] — tên cột viết bằng tiếng Việt, hiển thị qua tx(). */
  cols: readonly (readonly [string, UiText])[];
  /** Được thêm (và sửa, nếu có `required`). */
  canWrite: boolean;
  /** Chữ gợi ý của ô tìm: nêu rõ tìm được theo trường nào. */
  searchPlaceholder: UiText;
  /** Hộp thoại mở bằng nút "Thêm" cạnh ô tìm; `required`: các cột không được để trống. */
  addDialog: { title: UiText; required: readonly string[] };
  /** Có nút "Sửa" trên từng dòng; đây là cột không được để trống. */
  required?: string;
  /** Có nút "Vô hiệu hóa" trên từng dòng. */
  canDeactivate?: boolean;
  /** Đổi giá trị thì tải lại danh sách. */
  refresh?: number;
}

/** Hộp thoại thêm một mục. Bỏ trống ô bắt buộc thì không gửi: ô đó viền đỏ, con trỏ nhảy tới ô trống đầu tiên. */
function AddModal({
  name,
  title,
  cols,
  required,
  onClose,
  onAdded,
}: Pick<Props, 'name' | 'cols'> & {
  title: string;
  required: readonly string[];
  onClose: () => void;
  onAdded: () => void;
}) {
  const { tx } = useI18n();
  const [values, setValues] = useState<Record<string, string>>({});
  const [missing, setMissing] = useState<string[]>([]);
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});
  const { error, busy, run } = useAction();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const empty = cols.map(([k]) => k).filter((k) => required.includes(k) && !values[k]?.trim());
    setMissing(empty);
    if (empty.length) {
      inputs.current[empty[0]]?.focus();
      return;
    }
    void run(async () => {
      const body = Object.fromEntries(cols.map(([k]) => [k, values[k]?.trim()]).filter(([, v]) => v));
      await post(`/catalog/${name}`, body);
      onAdded();
    });
  };
  const change = (key: string, value: string) => {
    setValues({ ...values, [key]: value });
    if (value.trim()) setMissing((list) => list.filter((k) => k !== key));
  };

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        {cols.map(([k, l], i) => {
          const must = required.includes(k);
          const invalid = missing.includes(k);
          return (
            <Field key={k} label={tx(l) + (must ? ' *' : '')}>
              <input
                ref={(el) => {
                  inputs.current[k] = el;
                }}
                autoFocus={i === 0}
                aria-required={must || undefined}
                aria-invalid={invalid || undefined}
                className={
                  invalid ? 'border-danger ring-1 ring-danger hover:border-danger focus:border-danger focus-visible:outline-danger' : ''
                }
                value={values[k] ?? ''}
                onChange={(e) => change(k, e.target.value)}
              />
            </Field>
          );
        })}
        <ErrorMsg error={error} />
        <ModalFooter>
          <button type="button" className={secondaryButtonClass} onClick={onClose}>
            {tx('Hủy')}
          </button>
          <button type="submit" disabled={busy}>
            <Icon name="plus" />
            {tx('Thêm')}
          </button>
        </ModalFooter>
      </form>
    </Modal>
  );
}

/** Bảng danh mục: tìm, thêm bằng hộp thoại, sửa và vô hiệu hóa tùy loại; danh sách dài thì phân trang. */
export default function CatalogTable({ name, cols, canWrite, searchPlaceholder, addDialog, required, canDeactivate, refresh }: Props) {
  const { tx } = useI18n();
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<{ id: number; values: Record<string, string> } | null>(null);
  const { error, busy, run, setError } = useAction();
  const [confirmDialog, confirm] = useConfirm();
  const list = usePaged<CatalogRow>(`/catalog/${name}?q=${encodeURIComponent(search)}`, refresh);
  const rows = list.items;

  const deactivate = async (r: CatalogRow) => {
    const label = String(r[cols[0][0]] ?? '');
    if (
      !(await confirm({
        title: tx('Vô hiệu hóa {name}?', { name: label }),
        danger: true,
        okText: tx('Vô hiệu hóa'),
        message: tx('Mục này sẽ không còn hiện trong danh sách chọn. Dữ liệu cũ vẫn giữ nguyên.'),
      }))
    )
      return;
    void run(async () => {
      await api('DELETE', `/catalog/${name}/${r.id}`);
      list.reload();
    });
  };
  const startEdit = (r: CatalogRow) => {
    setError('');
    setEditing({ id: r.id, values: Object.fromEntries(cols.map(([k]) => [k, String(r[k] ?? '')])) });
  };
  const cancelEdit = () => {
    setError('');
    setEditing(null);
  };
  const save = () =>
    run(async () => {
      if (!editing) return;
      // Ô để trống gửi null để xóa giá trị cũ
      const body = Object.fromEntries(Object.entries(editing.values).map(([k, v]) => [k, v.trim() || null]));
      await patch(`/catalog/${name}/${editing.id}`, body);
      setEditing(null);
      list.reload();
    });

  /** Tên cột hiện bên trái giá trị khi dòng thành thẻ (cột đầu là tiêu đề thẻ). */
  const cardLabel = (label: UiText, i: number) => (i > 0 ? tx(label) : undefined);

  return (
    <div>
      <ErrorMsg error={error || list.error} />
      <TableCard
        footer={<Pagination {...list.pager} />}
        toolbar={
          <>
            <SearchInput
              className="w-80 phone:w-auto phone:flex-1"
              placeholder={tx(searchPlaceholder)}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {canWrite && (
              <button type="button" className="ml-auto" onClick={() => setAdding(true)}>
                <Icon name="plus" />
                {tx('Thêm')}
              </button>
            )}
          </>
        }
      >
        <table>
          <thead>
            <tr>
              {cols.map(([k, l]) => (
                <th key={k}>{tx(l)}</th>
              ))}
              <th>
                <span className="sr-only">{tx('Thao tác')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) =>
              required && editing?.id === r.id ? (
                <tr key={r.id}>
                  {cols.map(([k, l], i) => (
                    <td key={k} data-label={cardLabel(l, i)}>
                      <input
                        className="w-full min-w-28"
                        aria-label={tx(l)}
                        value={editing.values[k]}
                        onChange={(e) => setEditing({ ...editing, values: { ...editing.values, [k]: e.target.value } })}
                      />
                    </td>
                  ))}
                  <td>
                    <div className="flex justify-end gap-1">
                      <button disabled={busy || !editing.values[required].trim()} onClick={save}>
                        {tx('Lưu')}
                      </button>
                      <button className={linkButtonClass} disabled={busy} onClick={cancelEdit}>
                        {tx('Hủy')}
                      </button>
                    </div>
                  </td>
                </tr>
              ) : (
                <tr key={r.id}>
                  {cols.map(([k, l], i) => (
                    <td key={k} className={i === 0 ? 'font-semibold' : ''} data-label={cardLabel(l, i)}>
                      {r[k] ?? <span className="text-mute">—</span>}
                    </td>
                  ))}
                  <td>
                    <div className="flex justify-end gap-1">
                      {required && canWrite && (
                        <button className={linkButtonClass} onClick={() => startEdit(r)}>
                          <Icon name="edit" />
                          {tx('Sửa')}
                        </button>
                      )}
                      {canDeactivate && (
                        <button className={linkButtonClass + ' text-danger hover:bg-danger-soft'} onClick={() => void deactivate(r)}>
                          {tx('Vô hiệu hóa')}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ),
            )}
            {list.loaded && rows.length === 0 && <EmptyRow cols={cols.length + 1}>{tx('Không có mục nào')}</EmptyRow>}
          </tbody>
        </table>
      </TableCard>
      {confirmDialog}
      {adding && (
        <AddModal
          name={name}
          cols={cols}
          title={tx(addDialog.title)}
          required={addDialog.required}
          onClose={() => setAdding(false)}
          onAdded={() => {
            setAdding(false);
            list.reload();
          }}
        />
      )}
    </div>
  );
}
