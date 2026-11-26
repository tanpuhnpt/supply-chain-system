/* Quét mã QR bằng camera; không mở được camera (ví dụ truy cập qua http) thì đọc từ ảnh chụp. */
import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { useI18n } from '../../i18n';
import { ErrorMsg, Field, Modal } from '../../ui';

/** Cạnh dài nhất của ảnh đem đọc (px): đủ rõ mà vẫn nhanh trên điện thoại. */
const MAX_SIDE = 1200;

/** Đọc mã QR trong một ảnh hoặc khung hình; không thấy thì trả chuỗi rỗng. */
function decode(source: CanvasImageSource, width: number, height: number, canvas: HTMLCanvasElement) {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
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
    const stop = () => { stopped = true; clearTimeout(timer); stream?.getTracks().forEach((track) => track.stop()); };
    const start = async () => {
      // Trình duyệt chỉ cho dùng camera trên https hoặc localhost
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('unavailable');
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      const view = video.current;
      if (stopped || !view) return stop();
      view.srcObject = stream;
      await view.play();
      const canvas = document.createElement('canvas');
      const tick = () => {
        if (stopped) return;
        const text = view.videoWidth ? decode(view, view.videoWidth, view.videoHeight, canvas) : '';
        if (text) { stop(); onCode(text); } else timer = window.setTimeout(tick, 200);
      };
      tick();
    };
    start().catch(() => { if (!stopped) setCameraError(tx('Không mở được camera. Hãy chụp hoặc chọn ảnh có mã QR bên dưới.')); });
    return stop;
  }, []);

  const readFile = async (file: File) => {
    setFileError('');
    try {
      const bitmap = await createImageBitmap(file);
      const text = decode(bitmap, bitmap.width, bitmap.height, document.createElement('canvas'));
      bitmap.close();
      if (text) onCode(text); else setFileError(tx('Không tìm thấy mã QR trong ảnh'));
    } catch { setFileError(tx('Không đọc được ảnh')); }
  };

  return (
    <Modal title={tx('Quét mã QR')} onClose={onClose}>
      {cameraError ? <p className="text-mute">{cameraError}</p> : <video ref={video} muted playsInline className="w-full rounded-xl bg-black" />}
      <Field label={tx('Chụp hoặc chọn ảnh mã QR')}>
        <input type="file" accept="image/*" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void readFile(file); }} />
      </Field>
      <ErrorMsg error={fileError} />
    </Modal>
  );
}
