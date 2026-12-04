import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { setPdfViewer, type PdfFile } from './api';
import { useI18n } from './i18n';
import { Icon } from './icons';
import { iconButtonClass } from './ui';
import { loadPdfjs } from './pdfjs';

/** Các mức phóng; 1 = trang vừa bề ngang khung. */
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
/** Bề ngang tối đa (px) của trang ở mức "vừa khung" trên màn hình lớn. */
const FIT_MAX = 860;
/** Giới hạn số điểm ảnh của một trang để máy ít RAM (điện thoại, TV) không hết bộ nhớ khi phóng to. */
const MAX_PIXELS = 12_000_000;
const buttonClass = iconButtonClass + ' inline-flex items-center justify-center rounded-full';

/** Một trang PDF vẽ lên canvas, bề ngang `width` px. Vẽ vào canvas mới rồi mới thay canvas cũ: khi phóng to,
    trang cũ còn hiện tới lúc trang mới vẽ xong, và pdf.js không phải dùng một canvas cho hai lần vẽ cùng lúc. */
function PdfPage({ doc, n, width, onError }: { doc: PDFDocumentProxy; n: number; width: number; onError: () => void }) {
  const { tx } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  const failed = useRef(onError);
  failed.current = onError;

  useEffect(() => {
    let alive = true;
    let task: RenderTask | null = null;
    // Bọc trong then: lỗi ném ngay (tài liệu đã đóng) cũng thành lỗi của promise
    Promise.resolve()
      .then(() => doc.getPage(n))
      .then((page) => {
        if (!alive) return;
        const base = page.getViewport({ scale: 1 });
        const scale = width / base.width;
        const cssHeight = base.height * scale;
        setHeight(cssHeight);
        const ratio = Math.min(window.devicePixelRatio || 1, Math.sqrt(MAX_PIXELS / (width * cssHeight)));
        const viewport = page.getViewport({ scale: scale * ratio });
        const canvas = document.createElement('canvas');
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.className = 'block size-full';
        task = page.render({ canvas, viewport });
        return task.promise.then(() => {
          if (alive) box.current?.replaceChildren(canvas);
        });
      })
      .catch((e: unknown) => {
        if (alive && (e as Error | null)?.name !== 'RenderingCancelledException') failed.current();
      });
    return () => {
      alive = false;
      task?.cancel();
    };
  }, [doc, n, width]);

  return (
    <div
      ref={box}
      role="img"
      aria-label={tx('Trang {n}', { n })}
      className="mx-auto bg-white shadow-card"
      style={{ width, height: height ?? width * 1.414 }}
    />
  );
}

/** Hộp xem PDF, đặt một lần trong khung ứng dụng. Tự vẽ PDF bằng pdf.js nên hiện giống nhau trên máy tính, điện thoại
    (trình xem PDF của trình duyệt điện thoại không chạy trong trang) và TV. Dùng <dialog> để nằm trên cả hộp thoại
    đang mở (xem trước phiếu). Điện thoại: chiếm cả màn hình. */
export default function PdfDialog() {
  const { tx } = useI18n();
  const [file, setFile] = useState<PdfFile | null>(null);
  // Gắn với tệp đã mở ra nó: mở tệp khác thì tài liệu và lỗi của tệp trước không còn dùng (tài liệu cũ đã bị đóng)
  const [loaded, setLoaded] = useState<{ file: PdfFile; doc: PDFDocumentProxy } | null>(null);
  const [failedFile, setFailedFile] = useState<PdfFile | null>(null);
  const [zoom, setZoom] = useState(1);
  const [fit, setFit] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();
  const close = () => setFile(null);

  useEffect(() => setPdfViewer(setFile), []);
  // Chuyển trang (kể cả nút Quay lại) thì đóng
  useEffect(close, [pathname]);

  useEffect(() => {
    if (!file) return;
    dialog.current?.showModal();
    setZoom(1);
    let alive = true;
    let destroy: (() => Promise<void>) | null = null;
    (async () => {
      const pdfjs = await loadPdfjs();
      // useWasm: false: không phải tải thêm tệp wasm; phiếu chỉ có ảnh JPEG, trình duyệt tự giải mã
      const task = pdfjs.getDocument({ data: new Uint8Array(await file.blob.arrayBuffer()), useWasm: false });
      destroy = () => task.destroy();
      const opened = await task.promise;
      if (alive) setLoaded({ file, doc: opened });
    })().catch(() => alive && setFailedFile(file));
    return () => {
      alive = false;
      void destroy?.();
      URL.revokeObjectURL(file.url);
    };
  }, [file]);

  // Bề ngang "vừa khung" theo khung hiện tại (xoay máy, đổi cỡ cửa sổ)
  useEffect(() => {
    const el = body.current;
    if (!file || !el) return;
    const measure = () => setFit(Math.min(FIT_MAX, el.clientWidth - 24));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [file]);

  if (!file) return null;
  const doc = loaded?.file === file ? loaded.doc : null;
  const failed = failedFile === file;
  const fail = () => setFailedFile(file);
  const title = file.name.replace(/\.pdf$/, '');
  const step = (d: number) => setZoom(ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, ZOOMS.indexOf(zoom) + d))]);
  const width = Math.round(fit * zoom);
  return (
    <dialog
      ref={dialog}
      aria-label={title}
      className="m-auto h-[92vh] max-h-none w-[min(64rem,94vw)] max-w-none flex-col overflow-hidden rounded-3xl bg-white p-0 text-ink shadow-pop backdrop:bg-ink/35 open:flex phone:h-dvh phone:w-full phone:rounded-none"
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
      <div className="flex shrink-0 items-center gap-1 border-b border-line py-2 pr-3 pl-5 phone:pt-[calc(0.5rem+env(safe-area-inset-top))] phone:pr-1 phone:pl-3">
        <h2 className="mr-auto min-w-0 truncate">{title}</h2>
        <button
          type="button"
          className={buttonClass}
          title={tx('Thu nhỏ')}
          aria-label={tx('Thu nhỏ')}
          disabled={zoom === ZOOMS[0]}
          onClick={() => step(-1)}
        >
          <Icon name="minus" size={18} />
        </button>
        <button
          type="button"
          className="min-w-14 bg-transparent px-1 text-sm text-body tabular-nums hover:bg-soft phone:hidden"
          title={tx('Vừa khung')}
          onClick={() => setZoom(1)}
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          type="button"
          className={buttonClass}
          title={tx('Phóng to')}
          aria-label={tx('Phóng to')}
          disabled={zoom === ZOOMS[ZOOMS.length - 1]}
          onClick={() => step(1)}
        >
          <Icon name="plus" size={18} />
        </button>
        {/* In bằng trình duyệt: mở tệp PDF ở thẻ mới (chỉ khi người dùng bấm In) */}
        <a className={buttonClass} href={file.url} target="_blank" rel="noopener" title={tx('In')} aria-label={tx('In')}>
          <Icon name="printer" size={18} />
        </a>
        <a className={buttonClass} href={file.url} download={file.name} title={tx('Tải xuống')} aria-label={tx('Tải xuống')}>
          <Icon name="download" size={18} />
        </a>
        <button type="button" className={buttonClass} title={tx('Đóng')} aria-label={tx('Đóng')} onClick={close}>
          <Icon name="close" size={18} />
        </button>
      </div>
      <div ref={body} className="flex-1 overflow-auto bg-soft py-3 phone:pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        {failed ? (
          <p className="p-6 text-center text-mute">{tx('Không hiển thị được PDF. Hãy tải xuống để xem.')}</p>
        ) : !doc || fit <= 0 ? (
          <p className="p-6 text-center text-mute">{tx('Đang tải…')}</p>
        ) : (
          // w-max min-w-full: phóng to rộng hơn khung thì cuộn ngang được tới mép trái
          <div className="flex w-max min-w-full flex-col gap-3 px-3">
            {Array.from({ length: doc.numPages }, (_, i) => (
              <PdfPage key={i} doc={doc} n={i + 1} width={width} onError={fail} />
            ))}
          </div>
        )}
      </div>
    </dialog>
  );
}
