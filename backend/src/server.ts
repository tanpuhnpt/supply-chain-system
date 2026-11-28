import http from 'node:http';
import { createApp } from './app.js';
import { config, prisma, sessionPool } from './core.js';
import { createFrontend } from './frontend.js';
import { closeEvents } from './events.js';

const isProd = process.env.NODE_ENV === 'production';

if (config.sessionSecret === 'dev-secret-change-me' && isProd) {
  console.error('Phải đặt SESSION_SECRET khi chạy production');
  process.exit(1);
}

async function main() {
  // Một HTTP server duy nhất: Express xử lý request, Vite (dev) gắn HMR WebSocket vào chính server này.
  const httpServer = http.createServer();
  const frontend = await createFrontend(httpServer, isProd);
  httpServer.on('request', createApp((app) => frontend.mount(app)));

  httpServer.once('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Cổng ${config.port} đang được tiến trình khác sử dụng. Hãy tắt tiến trình đó hoặc đổi PORT trong backend/.env.`);
    } else {
      console.error('Không thể khởi động server:', err.message);
    }
    process.exit(1);
  });

  await new Promise<void>((resolve) => httpServer.listen(config.port, '0.0.0.0', resolve));
  console.log(`${isProd ? 'Production' : 'Development (Vite middleware + HMR)'} chạy tại http://localhost:${config.port}`);

  let closing = false;
  const shutdown = (signal: string) => {
    if (closing) return;
    closing = true;
    console.log(`Nhận ${signal}, đang tắt server...`);
    setTimeout(() => process.exit(1), 10_000).unref(); // chốt chặn nếu có kết nối treo
    httpServer.close();
    httpServer.closeAllConnections(); // keep-alive / HMR WebSocket không giữ process
    Promise.allSettled([closeEvents(), frontend.close(), prisma.$disconnect(), sessionPool.end()]).then(() => process.exit(0));
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
