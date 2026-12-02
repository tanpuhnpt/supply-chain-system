/* Quét mã QR bằng camera; không mở được camera (ví dụ truy cập qua http) thì đọc từ ảnh chụp. */
import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { useI18n } from '../../i18n';
import { ErrorMsg, Field, Modal } from '../../ui';

/** Một cách đọc: phần giữa ảnh (`part` là tỷ lệ cạnh được giữ; 1 = cả ảnh), thu về cạnh dài nhất `max` px. */
interface Pass {
  part: number;
  max: number;
}
/** Camera: lần lượt đọc cả khung hình và phần giữa ở độ nét gốc (mã nhỏ hoặc ở xa), mỗi khung một cách cho nhanh. */
const LIVE_PASSES: Pass[] = [
  { part: 1, max: 1200 },
  { part: 0.6, max: 1200 },
];
/** Ảnh chụp: thử lần lượt đến khi đọc được, vì cùng một mã có khi chỉ đọc ra ở một cỡ ảnh. */
const FILE_PASSES: Pass[] = [
  { part: 1, max: 1200 },
  { part: 1, max: 800 },
  { part: 1, max: 2000 },
  { part: 0.6, max: 1600 },
];

/** Đọc mã QR trong một ảnh hoặc khung hình; không thấy thì trả chuỗi rỗng. */
function decode(source: CanvasImageSource, width: number, height: number, canvas: HTMLCanvasElement, { part, max }: Pass) {
  const w = Math.round(width * part);
  const h = Math.round(height * part);
  const scale = Math.min(1, max / Math.max(w, h));
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(source, (width - w) / 2, (height - h) / 2, w, h, 0, 0, canvas.width, canvas.height);
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  return jsQR(image.data, image.width, image.height)?.data.trim() ?? '';
}

export default function QrScanner({ onCode, onClose }: { onCode: (text: string) => void; onClose: () => void }) {
  const { tx } = useI18n();
  const video = useRef<HTMLVideoElement>(null);
  const [cameraError, setCameraError] = useState('');
  const [fileError, setFileError] = useState('');

  useEffect(() => {
    let stream: MediaStream | undefined;
    let timer = 0;
    let stopped = false;
    const stop = () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
    const start = async () => {
      // Trình duyệt chỉ cho dùng camera trên https hoặc localhost
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('unavailable');
      // Không xin thì trình duyệt thường chỉ cho 640×480: mã QR trên nhãn quá nhỏ để đọc nếu không dí sát
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      const view = video.current;
      if (stopped || !view) return stop();
      view.srcObject = stream;
      await view.play();
      const canvas = document.createElement('canvas');
      let frame = 0;
      const tick = () => {
        if (stopped) return;
        const pass = LIVE_PASSES[frame++ % LIVE_PASSES.length];
        const text = view.videoWidth ? decode(view, view.videoWidth, view.videoHeight, canvas, pass) : '';
        if (text) {
          stop();
          onCode(text);
        } else timer = window.setTimeout(tick, 200);
      };
      tick();
    };
    start().catch(() => {
      if (!stopped) setCameraError(tx('Không mở được camera. Hãy chụp hoặc chọn ảnh có mã QR bên dưới.'));
    });
    return stop;
  }, []);

  const readFile = async (file: File) => {
    setFileError('');
    try {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      let text = '';
      for (const pass of FILE_PASSES) {
        text = decode(bitmap, bitmap.width, bitmap.height, canvas, pass);
        if (text) break;
      }
      bitmap.close();
      if (text) onCode(text);
      else setFileError(tx('Không tìm thấy mã QR trong ảnh'));
    } catch {
      setFileError(tx('Không đọc được ảnh'));
    }
  };

  return (
    <Modal title={tx('Quét mã QR')} onClose={onClose}>
      {cameraError ? (
        <p className="text-mute">{cameraError}</p>
      ) : (
        <video ref={video} muted playsInline className="w-full rounded-xl bg-black" />
      )}
      <Field label={tx('Chụp hoặc chọn ảnh mã QR')}>
        <input
          type="file"
          accept="image/*"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void readFile(file);
          }}
        />
      </Field>
      <ErrorMsg error={fileError} />
    </Modal>
  );
}
