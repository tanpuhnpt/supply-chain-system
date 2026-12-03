import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { setPdfViewer, type PdfFile } from './api';
import { useI18n } from './i18n';
import { Icon } from './icons';
import { iconButtonClass } from './ui';

/** Hộp xem PDF, đặt một lần trong khung ứng dụng. Dùng <dialog> để nằm trên cả hộp thoại đang mở (xem trước phiếu). */
export default function PdfDialog() {
  const { tx } = useI18n();
  const [file, setFile] = useState<PdfFile | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  const { pathname } = useLocation();
  const close = () => setFile(null);

  useEffect(() => setPdfViewer(setFile), []);
  // Chuyển trang (kể cả nút Quay lại) thì đóng
  useEffect(close, [pathname]);
  useEffect(() => {
    if (!file) return;
    ref.current?.showModal();
    return () => URL.revokeObjectURL(file.url);
  }, [file]);

  if (!file) return null;
  const title = file.name.replace(/\.pdf$/, '');
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className="m-auto h-[92vh] max-h-none w-[min(64rem,94vw)] max-w-none flex-col overflow-hidden rounded-3xl bg-white p-0 text-ink shadow-pop backdrop:bg-ink/35 open:flex"
      onClose={close}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        // Chặn để hộp thoại phía dưới không đóng theo (Modal bỏ qua phím đã preventDefault)
        e.preventDefault();
        close();
      }}
      onMouseDown={(e) => {
        if (e.button === 0 && e.target === e.currentTarget) close();
      }}
    >
      <div className="flex items-center gap-2 border-b border-line py-2 pr-3 pl-5">
        <h2 className="mr-auto min-w-0 truncate">{title}</h2>
        <a
          className={iconButtonClass + ' inline-flex items-center justify-center rounded-full'}
          href={file.url}
          download={file.name}
          title={tx('Tải xuống')}
          aria-label={tx('Tải xuống')}
        >
          <Icon name="download" size={18} />
        </a>
        <button type="button" className={iconButtonClass} title={tx('Đóng')} aria-label={tx('Đóng')} onClick={close}>
          <Icon name="close" size={18} />
        </button>
      </div>
      <iframe src={file.url} title={title} className="w-full flex-1 border-0" />
    </dialog>
  );
}
