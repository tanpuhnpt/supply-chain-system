import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { get, openPdf, errorText } from '../api';
import type { Doc, Location, MaterialDetail, StockStats } from '../types';
import { useAuth } from '../auth';
import type { IconName } from '../icons';
import { msg, useI18n, type UiText } from '../i18n';
import { ErrorMsg, OkMsg, Tabs, textButtonClass, usePhone } from '../ui';
import { MaterialPanel, ScanButton } from './stock/MaterialPanel';
import { History } from './stock/History';
import { type MaterialKey, Overview, TopUsed } from './stock/Materials';
import { type DocSource, Inbound, Outbound, Stocktake } from './stock/forms';

// Chỉ tải khi mở: in nhãn (thư viện QR) và lập phiếu
const CreateDoc = lazy(() => import('./documents/CreateDoc'));
const LabelDialog = lazy(() => import('./stock/LabelDialog'));

type Tab = 'materials' | 'inbound' | 'outbound' | 'history' | 'stocktake';
const TABS: readonly (readonly [Tab, UiText])[] = [
  ['materials', msg('Vật tư')],
  ['inbound', msg('Nhập kho')],
  ['outbound', msg('Xuất kho')],
  ['stocktake', msg('Kiểm kê')],
  ['history', msg('Lịch sử')],
];

const TAB_ICONS: Record<Tab, IconName> = {
  materials: 'stock',
  inbound: 'download',
  outbound: 'upload',
  stocktake: 'check',
  history: 'clock',
};

const fetchMaterial = (by: MaterialKey) =>
  get<MaterialDetail>(`/stock/material?${'id' in by ? `id=${by.id}` : `code=${encodeURIComponent(by.code)}`}`);

export default function StockPage() {
  const { tx } = useI18n();
  const user = useAuth();
  const [tab, setTab] = useState<Tab>('materials');
  const [locations, setLocations] = useState<Location[]>([]);
  const [version, setVersion] = useState(0); // đổi để tải lại thống kê/tồn
  /* Mở từ thông báo tồn thấp: ?q=<mã vật tư> chuyển sang tab Vật tư và tìm mã đó. */
  const [params, setParams] = useSearchParams();
  const query = params.get('q');
  const [preset, setPreset] = useState({ search: '', n: 0 });
  useEffect(() => {
    if (query === null) return;
    setTab('materials');
    setPreset((p) => ({ search: query, n: p.n + 1 }));
    setParams({}, { replace: true });
  }, [query]);
  useEffect(() => {
    void get<Location[]>('/catalog/locations').then(setLocations);
  }, []);
  const tabs = TABS.filter(([k]) => k !== 'stocktake' || user.role === 'admin').map(([k, l]) => [k, tx(l)] as const); // kiểm kê chỉ Admin
  const bump = () => setVersion((v) => v + 1);

  const [error, setError] = useState('');
  const fail = (e: unknown) => setError(errorText(e));

  /* Vật tư đang mở (quét QR hoặc bấm dòng ở bảng vật tư, bảng xuất nhiều). */
  const [material, setMaterial] = useState<MaterialDetail | null>(null);
  const openMaterial = (by: MaterialKey) => {
    setError('');
    void fetchMaterial(by)
      .then(setMaterial)
      .catch((e) => {
        // Quét một mã không có: đóng vật tư đang mở, để không nhầm nó là vật tư vừa quét rồi nhập, xuất sai
        if ('code' in by) setMaterial(null);
        fail(e);
      });
  };
  useEffect(() => {
    // sau giao dịch hoặc đổi ngưỡng: tải lại số tồn trên khung vật tư
    if (material)
      void fetchMaterial({ id: material.id })
        .then((m) => setMaterial((cur) => (cur?.id === m.id ? m : cur)))
        .catch(fail);
  }, [version]);

  /* Khi khung vật tư nằm trên nội dung (điện thoại, máy tính bảng dọc), mở từ dòng phía dưới thì cuộn tới nó.
     Khung đang trong tầm nhìn (cột bên phải) thì không cuộn. */
  const panelRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (material) panelRef.current?.scrollIntoView({ block: 'nearest' });
  }, [material?.id]);

  /* In nhãn QR và lập phiếu PDF, mở được từ nhiều nơi trong trang. */
  const [labelFor, setLabelFor] = useState<MaterialDetail | null>(null);
  const openLabel = (id: number) => {
    setError('');
    void fetchMaterial({ id }).then(setLabelFor).catch(fail);
  };
  const [docSource, setDocSource] = useState<DocSource | null>(null);
  const [doc, setDoc] = useState<Doc | null>(null);
  const viewPdf = (id: number) => void openPdf(id).catch(fail);

  /* Số liệu của tab Vật tư (thẻ và bảng xuất nhiều): tải khi mở tab và sau mỗi giao dịch. */
  const [stats, setStats] = useState<StockStats | null>(null);
  useEffect(() => {
    if (tab === 'materials')
      void get<StockStats>('/stock/stats')
        .then(setStats)
        .catch(() => {});
  }, [tab, version]);
  /* Một chỗ chỉ chứa một trong hai: khung vật tư đang mở, nếu không có thì bảng xuất nhiều (ở tab Vật tư).
     Màn hình rộng: cột bên phải. Điện thoại ở tab Vật tư: giữa thẻ số liệu và bảng vật tư, bảng xuất nhiều thu gọn được;
     ở tab khác khung vật tư nằm trên nội dung. */
  const phone = usePhone();
  const [topOpen, setTopOpen] = useState(false);
  const topUsed = !material && tab === 'materials' ? stats?.top5 : undefined;
  const inOverview = phone && tab === 'materials';
  const side = material ? (
    <MaterialPanel
      material={material}
      isAdmin={user.role === 'admin'}
      onSaved={bump}
      onClose={() => setMaterial(null)}
      onAction={setTab}
      onLabel={() => setLabelFor(material)}
    />
  ) : (
    topUsed && (
      <TopUsed
        items={topUsed}
        onOpen={(code) => openMaterial({ code })}
        collapse={phone ? { open: topOpen, onToggle: () => setTopOpen((v) => !v) } : undefined}
      />
    )
  );

  const scope = material?.id ?? 'all'; // đổi vật tư đang mở thì các biểu mẫu bắt đầu lại
  const formProps = { material, onDone: bump, onLabel: openLabel, onDocument: setDocSource };
  return (
    // Điện thoại: chừa chỗ cuối trang để nút Quét QR nổi không che nội dung
    <div className="phone:pb-16">
      {/* Không có tiêu đề trang (giống các trang khác): menu đang chọn cho biết đang ở Kho. Thẻ chức năng và nút quét QR chung một hàng. */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <Tabs
          className=""
          icons={TAB_ICONS}
          tabs={tabs}
          value={tab}
          onChange={(t) => {
            setPreset((p) => ({ ...p, search: '' }));
            setTab(t);
          }}
        />
        <div className="ml-auto">
          <ScanButton onCode={(code) => openMaterial({ code })} />
        </div>
      </div>
      <ErrorMsg error={error} />
      <OkMsg>
        {doc && (
          <>
            {tx('Đã tạo phiếu {no}.', { no: doc.doc_no })}{' '}
            <button className={textButtonClass + ' font-semibold underline'} onClick={() => viewPdf(doc.id)}>
              {tx('Xem PDF')}
            </button>
          </>
        )}
      </OkMsg>
      {/* Cột bên phải trên màn hình rộng. Máy tính bảng dọc: khung vật tư phía trên nội dung, bảng xuất nhiều phía dưới. */}
      <div className={side && !inOverview ? 'grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_clamp(17rem,24vw,22rem)]' : ''}>
        <div className="min-w-0">
          {material && tab !== 'materials' && (
            <p className="mb-2 text-xs text-mute">
              {tx('Đang lọc theo vật tư {code}. Đóng khung vật tư để xem tất cả.', { code: material.code })}
            </p>
          )}
          {/* Các khối này là anh em nên key phải khác nhau (version và id vật tư đều là số) */}
          {tab === 'materials' && (
            <Overview
              key={`materials-${preset.n}`}
              version={version}
              stats={stats}
              initialSearch={preset.search}
              onOpen={openMaterial}
              side={
                inOverview &&
                side && (
                  <aside ref={material ? panelRef : undefined} className="mb-3 scroll-mt-16">
                    {side}
                  </aside>
                )
              }
            />
          )}
          {tab === 'inbound' && <Inbound key={`inbound-${scope}`} locations={locations} {...formProps} />}
          {tab === 'outbound' && <Outbound key={`outbound-${scope}`} {...formProps} />}
          {tab === 'history' && <History key={`history-${version}-${scope}`} material={material} onDocument={setDocSource} />}
          {tab === 'stocktake' && <Stocktake key={`stocktake-${scope}`} locations={locations} material={material} onDone={bump} />}
        </div>
        {side && !inOverview && (
          <aside
            ref={material ? panelRef : undefined}
            className={'min-w-0 scroll-mt-16 lg:sticky lg:top-18' + (material ? ' order-first lg:order-none' : '')}
          >
            {side}
          </aside>
        )}
      </div>
      <Suspense fallback={null}>
        {labelFor && <LabelDialog material={labelFor} onClose={() => setLabelFor(null)} />}
        {docSource && (
          <CreateDoc
            from={docSource}
            onClose={() => setDocSource(null)}
            onDone={(d) => {
              setDocSource(null);
              setDoc(d);
              viewPdf(d.id);
            }}
          />
        )}
      </Suspense>
    </div>
  );
}
