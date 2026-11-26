import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Cache của Vite đặt chung ở node_modules gốc (npm workspaces), không tạo node_modules riêng trong frontend/
  cacheDir: '../node_modules/.vite',
  // Dev: Vite chạy ở middleware mode bên trong Express (backend/src/frontend.ts), không có server/port riêng.
});
