/* Hàm tiện ích dùng chung, không phụ thuộc trạng thái ứng dụng. */

/* Tên cột kiểu Excel: 0 → A, 25 → Z, 26 → AA … */
export function colName(index: number): string {
  let s = '';
  let n = index + 1;
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export const pad2 = (n: number) => (n < 10 ? '0' + n : String(n));
export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
export const isNum = (v: unknown) => v !== '' && v != null && /^-?\d+(\.\d+)?$/.test(String(v).trim());
export const uid = (prefix: string) => prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export const readFileAsDataUrl = (file: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result as string);
  reader.onerror = reject;
  reader.readAsDataURL(file);
});

/* Tải tệp về máy qua thẻ <a>. Trả về true nếu thành công. */
export function downloadFile(filename: string, data: Blob | BlobPart, mime: string): boolean {
  try {
    const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return true;
  } catch {
    return false;
  }
}
