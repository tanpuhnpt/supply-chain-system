import http from 'node:http';
import os from 'node:os';
import { createApp } from './app.js';
import { config, prisma, sessionPool } from './core.js';
import { createFrontend } from './frontend.js';
import { closeEvents } from './events.js';
import { startStageAlerts } from './stageAlerts.js';

const isProd = process.env.NODE_ENV === 'production';
const host = process.env.HOST || '0.0.0.0';

// Chuỗi mẫu trong .env.example là công khai nên không được dùng khi chạy thật.
if (config.sessionSecret === 'doi-chuoi-nay-thanh-gia-tri-ngau-nhien-dai' && isProd) {
  console.error('Phải đổi SESSION_SECRET khác giá trị mẫu khi chạy production');
  process.exit(1);
}

// IPv4 đầu tiên không phải loopback. Trong WSL đây là IP nội bộ, nên đặt LAN_HOST để in IP của máy Windows.
function getNetworkIp(): string | undefined {
  try {
    return Object.values(os.networkInterfaces())
      .flat()
      .find((net) => net?.family === 'IPv4' && !net.internal)?.address;
  } catch {
    return undefined; // không đọc được card mạng thì bỏ qua dòng Network
  }
}

function logAddresses() {
  console.log(`🚀 TRIHO Supply Chain (${isProd ? 'Production' : 'Development: Vite middleware + HMR'}) đang chạy tại:`);
  console.log(`  ➜ Local:   http://localhost:${config.port}`);
  if (host !== '0.0.0.0') return; // chỉ nghe trên một địa chỉ riêng thì không chắc máy khác vào được
  const networkIp = process.env.LAN_HOST || getNetworkIp();
  if (networkIp) console.log(`  ➜ Network: http://${networkIp}:${config.port} (Truy cập bằng điện thoại cùng mạng Wi-Fi)`);
}

async function main() {
  // Một HTTP server duy nhất: Express xử lý request, Vite (dev) gắn HMR WebSocket vào chính server này.
  const httpServer = http.createServer();
  const frontend = await createFrontend(httpServer, isProd);
  httpServer.on(
    'request',
    createApp((app) => frontend.mount(app)),
  );

  httpServer.once('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Cổng ${config.port} đang được tiến trình khác sử dụng. Hãy tắt tiến trình đó hoặc đổi PORT trong backend/.env.`);
    } else {
      console.error('Không thể khởi động server:', err.message);
    }
    process.exit(1);
  });

  await new Promise<void>((resolve) => httpServer.listen(config.port, host, resolve));
  logAddresses();
  startStageAlerts();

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
