import fs from 'node:fs';
import path from 'node:path';
import type { Server } from 'node:http';
import express from 'express';
import { backendRoot } from './paths.js';

const frontendRoot = path.resolve(backendRoot, '../frontend');
const frontendDist = path.join(frontendRoot, 'dist'); // outDir mặc định của Vite (vite.config.ts không đổi)

interface FrontendHandle {
  mount: (app: express.Express) => void;
  close: () => Promise<void>;
}

/** Dev: Vite middleware mode (HMR đi qua chính HTTP server của Express). Prod: phục vụ frontend/dist. */
export async function createFrontend(httpServer: Server, isProd: boolean): Promise<FrontendHandle> {
  if (isProd) {
    const indexHtml = path.join(frontendDist, 'index.html');
    if (!fs.existsSync(indexHtml)) {
      throw new Error(`Chưa có bản build frontend (${indexHtml}). Chạy "npm run build" trước.`);
    }
    return {
      mount(app) {
        app.use(express.static(frontendDist, { index: false }));
        // SPA fallback: chỉ cho GET/HEAD; /api/* đã được trả 404 JSON ở phía trước.
        // Tệp tĩnh không tồn tại trong /assets thì trả 404 thật, không trả index.html.
        app.use('/assets', (_req, res) => res.status(404).end());
        app.get('*', (_req, res) => res.sendFile(indexHtml));
      },
      close: async () => {},
    };
  }

  let createServer: typeof import('vite').createServer;
  try {
    ({ createServer } = await import('vite'));
  } catch (e) {
    throw new Error(
      `Không nạp được Vite (cần devDependencies). Trên production hãy đặt NODE_ENV=production. Chi tiết: ${(e as Error).message}`,
      { cause: e },
    );
  }
  const vite = await createServer({
    root: frontendRoot, // tự nạp frontend/vite.config.ts (plugins, cacheDir...)
    configLoader: 'runner', // không ghi file config tạm vào node_modules (tránh tsx watch restart liên tục)
    appType: 'spa',
    server: { middlewareMode: true, hmr: { server: httpServer } }, // HMR WebSocket dùng chung cổng với Express
  });
  return {
    mount: (app) => {
      app.use(vite.middlewares);
    },
    close: () => vite.close(),
  };
}
