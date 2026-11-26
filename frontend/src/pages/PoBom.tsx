import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { get, errorText } from '../api';
import { Icon } from '../icons';
import { useI18n } from '../i18n';
import { Badge, ErrorMsg, PageHeader } from '../ui';
import BomWorkbench from './bom/BomWorkbench';
import type { Po } from '../types';

// BOM Coordinator: bàn làm việc React (./bom) hiển thị ngay trong trang, dùng chung phiên đăng nhập.
// Dữ liệu lưu ở máy chủ theo từng PO (xem backend/src/routes/bom.ts).
// Trang này vừa khít cửa sổ (App.tsx đặt .app-fill): tiêu đề một dòng, khu làm việc lấy hết phần còn lại.
export default function PoBom() {
  const { tx } = useI18n();
  const { id } = useParams();
  const [po, setPo] = useState<Po | null>(null);
  const [error, setError] = useState('');

  // Gọi trước để kiểm tra quyền xem PO và hiện số PO; backend vẫn kiểm tra quyền ở từng request BOM
  useEffect(() => {
    setPo(null);
    get<Po>(`/pos/${id}`).then(setPo).catch((e) => setError(errorText(e)));
  }, [id]);

  if (error) return <div><PageHeader title="BOM" back={{ to: '/pos', label: tx('Danh sách PO') }} /><ErrorMsg error={error} /></div>;
  if (!po) return <p className="text-mute">{tx('Đang tải…')}</p>;

  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1">
        <Link to={`/pos/${po.id}`} className="inline-flex items-center gap-1 text-[13px] max-sm:min-h-11"><Icon name="back" size={14} />PO {po.po_number}</Link>
        <span aria-hidden="true" className="h-4 w-px bg-line-strong" />
        <h1 className="text-lg">BOM Coordinator</h1>
        {po.status === 'closed' && <Badge>{tx('PO đã đóng: chỉ xem')}</Badge>}
        <span className="text-[13px] text-mute">{po.customer && `${po.customer} · `}{tx('Dữ liệu tự lưu theo PO')}</span>
      </div>
      <BomWorkbench key={po.id} poId={po.id} />
    </div>
  );
}
