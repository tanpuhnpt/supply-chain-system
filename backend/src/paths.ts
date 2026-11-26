import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Thư mục gốc của backend (nơi có package.json) — đúng cả khi chạy từ src/ (tsx) lẫn dist/ (đã build). */
function findRoot(dir: string): string {
  while (!fs.existsSync(path.join(dir, 'package.json'))) {
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error('Không tìm thấy thư mục gốc của backend');
    dir = parent;
  }
  return dir;
}

export const backendRoot = findRoot(path.dirname(fileURLToPath(import.meta.url)));
