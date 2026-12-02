import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { get, errorText } from '../api';
import { useI18n } from '../i18n';
import { BackLink, ErrorMsg } from '../ui';
import BomWorkbench from './bom/BomWorkbench';
import type { Po } from '../types';

// Bàn làm việc BOM (./bom) hiển thị ngay trong trang, dùng chung phiên đăng nhập.
// Dữ liệu lưu ở máy chủ theo từng PO (xem backend/src/routes/bom.ts).
// Trang này vừa khít cửa sổ (App.tsx đặt .app-fill): khu làm việc lấy hết chiều cao; nút quay về nằm trên thanh đầu của khu vẽ.
export default function PoBom() {
  const { tx } = useI18n();
  const { id } = useParams();
  const [po, setPo] = useState<Po | null>(null);
  const [error, setError] = useState('');

  // Gọi trước để kiểm tra quyền xem PO; backend vẫn kiểm tra quyền ở từng request BOM
  useEffect(() => {
    setPo(null);
    get<Po>(`/pos/${id}`)
      .then(setPo)
      .catch((e) => setError(errorText(e)));
  }, [id]);

  if (error)
    return (
      <div>
        <BackLink to="/pos" label={tx('Danh sách PO')} className="mb-2" />
        <ErrorMsg error={error} />
      </div>
    );
  if (!po) return <p className="text-mute">{tx('Đang tải…')}</p>;

  return (
    <div className="flex h-full flex-col">
      <BomWorkbench
        key={po.id}
        poId={po.id}
        back={<BackLink to={`/pos/${po.id}`} label={tx('Quay về PO')} className="size-8! border-transparent shadow-none touch:size-11!" />}
      />
    </div>
  );
}
