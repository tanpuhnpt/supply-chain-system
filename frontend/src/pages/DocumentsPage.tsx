import { lazy, Suspense, useState } from 'react';
import { openPdf, errorText, fmtDay } from '../api';
import type { Doc } from '../types';
import { msg, useI18n } from '../i18n';
import { Icon } from '../icons';
import { Badge, EmptyRow, ErrorMsg, MoreRows, OkMsg, PageHeader, Person, SearchInput, TableCard, chipClass, linkButtonClass, rowClick, rowIconClass, rowLinkClass, usePaged } from '../ui';

const CreateDoc = lazy(() => import('./documents/CreateDoc'));

const FILTERS = [['', msg('Tất cả')], ['inbound', msg('Phiếu nhập')], ['outbound', msg('Phiếu xuất')]] as const;
type Filter = (typeof FILTERS)[number][0];

export default function DocumentsPage() {
  const { tx } = useI18n();
  const [search, setSearch] = useState('');
  const [type, setType] = useState<Filter>('');
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState('');
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const list = usePaged<Doc>(`/documents?q=${encodeURIComponent(search)}&doc_type=${type}`, 100, version);
  const docs = list.items;

  const pdf = (id: number) => { setError(''); void openPdf(id).catch((e) => setError(errorText(e))); };

  return (
    <div>
      <PageHeader
        title={tx('Chứng từ')} subtitle={tx('Phiếu nhập và phiếu xuất đã lập')}
        actions={<button onClick={() => { setCreated(''); setCreating(true); }}><Icon name="plus" />{tx('Tạo phiếu')}</button>}
      />
      <ErrorMsg error={error || list.error} />
      <OkMsg>{created && tx('Đã tạo phiếu {no}', { no: created })}</OkMsg>
      <TableCard cards footer={<MoreRows count={docs.length} hasMore={list.hasMore} busy={list.busy} onMore={list.loadMore} />} toolbar={<>
        <SearchInput className="w-80 max-sm:w-full" placeholder={tx('Tìm số phiếu, đối tác, vật tư…')} value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map(([k, label]) => <button key={k} className={chipClass(type === k)} aria-pressed={type === k} onClick={() => setType(k)}>{tx(label)}</button>)}
        </div>
      </>}>
        <table>
          <thead><tr><th>{tx('Số phiếu')}</th><th>{tx('Loại')}</th><th>{tx('Ngày')}</th><th>{tx('Đối tác')}</th><th>{tx('Người thao tác')}</th><th className="text-right!">{tx('Dòng')}</th><th><span className="sr-only">{tx('Thao tác')}</span></th></tr></thead>
          <tbody>
            {docs.map((d) => (
              <tr key={d.id} {...rowClick(() => pdf(d.id))}>
                <td className="font-semibold whitespace-nowrap">{d.doc_no}</td>
                <td data-label={tx('Loại')}><Badge tone={d.doc_type === 'inbound' ? 'ok' : 'info'}>{d.doc_type === 'inbound' ? tx('Nhập') : tx('Xuất')}</Badge></td>
                <td className="whitespace-nowrap" data-label={tx('Ngày')}>{fmtDay(d.doc_date)}</td>
                <td data-label={tx('Đối tác')}>{d.partner_name ?? <span className="text-mute">—</span>}</td>
                <td data-label={tx('Người thao tác')}><Person name={d.operator_name} /></td>
                <td className="text-right tabular-nums" data-label={tx('Dòng')}>{d.line_count}</td>
                <td>
                  <div className="flex justify-end gap-1">
                    <button className={rowIconClass} title={tx('Xem PDF')} aria-label={tx('Xem PDF {doc}', { doc: d.doc_no })} onClick={() => pdf(d.id)}><Icon name="eye" /></button>
                    <a className={rowIconClass} title={tx('Tải xuống')} aria-label={tx('Tải xuống {doc}', { doc: d.doc_no })} href={`/api/documents/${d.id}/pdf?download=1`} download={`${d.doc_no}.pdf`}>
                      <Icon name="download" />
                    </a>
                  </div>
                </td>
              </tr>
            ))}
            {list.loaded && docs.length === 0 && <EmptyRow cols={7}>{tx('Không có phiếu nào')}</EmptyRow>}
          </tbody>
        </table>
      </TableCard>
      {creating && (
        <Suspense fallback={null}>
          <CreateDoc
            onClose={() => setCreating(false)}
            onDone={(d) => { setCreating(false); setCreated(d.doc_no); setVersion((v) => v + 1); pdf(d.id); }}
          />
        </Suspense>
      )}
    </div>
  );
}
