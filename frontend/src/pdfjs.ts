import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

/** Tải pdf.js khi mở PDF lần đầu (gói riêng, không nằm trong gói chính). Trình duyệt lưu đệm cho những lần sau. */
export async function loadPdfjs() {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  return pdfjs;
}
