// Đẩy sự kiện tới trình duyệt bằng Server-Sent Events: GET /api/events, mỗi thẻ trình duyệt một kết nối.
// Nơi ghi dữ liệu gọi publish() (core.ts) → PostgreSQL NOTIFY → kết nối LISTEN ở đây → các trình duyệt được phép biết.
// Sự kiện không kèm nội dung. Mất sự kiện (đứt kết nối) thì trình duyệt tải lại dữ liệu khi nối lại.
import { Router, type Response } from 'express';
import pg from 'pg';
import { prisma, config, wrap, authenticate, EVENT_CHANNEL, type AppEvent } from './core.js';

/** Dòng giữ nhịp, để proxy không cắt kết nối im lặng. */
const HEARTBEAT_MS = 25_000;
/** Kết nối được đóng định kỳ; trình duyệt tự nối lại và qua `authenticate` lần nữa, nên phiên đã hủy không giữ mãi được. */
const MAX_AGE_MS = 5 * 60_000;

/** Kết nối đang mở → id người dùng. */
const clients = new Map<Response, number>();
let listener: Promise<pg.Client> | null = null;

function dropAll() {
  const open = [...clients.keys()];
  clients.clear();
  for (const res of open) res.end();
}

/** Gửi một sự kiện tới những người được phép: thông báo thì đúng người nhận; BOM và bình luận thì Admin và người mua hàng
    được giao PO, tính theo quyền hiện tại (không phải lúc mở kết nối). */
async function deliver(payload: string) {
  const event = JSON.parse(payload) as AppEvent;
  const connected = [...new Set(clients.values())];
  if (!connected.length) return;
  let allowed: Set<number>;
  let data: object;
  if (event.type === 'notifications') {
    allowed = new Set(event.users);
    data = { type: event.type };
  } else {
    const users = await prisma.user.findMany({
      where: {
        id: { in: connected },
        is_active: true,
        OR: [{ role: 'admin' }, { role: 'purchaser', assignmentsAsUser: { some: { po_id: event.po } } }],
      },
      select: { id: true },
    });
    allowed = new Set(users.map((u) => Number(u.id)));
    data = event;
  }
  const message = `data: ${JSON.stringify(data)}\n\n`;
  for (const [res, userId] of clients) if (allowed.has(userId)) res.write(message);
}

/** Kết nối LISTEN riêng, mở khi có trình duyệt đầu tiên. Mất kết nối thì đóng mọi luồng để trình duyệt nối lại. */
function listen() {
  if (listener) return listener;
  const client = new pg.Client({ connectionString: config.databaseUrl });
  const started = (async () => {
    await client.connect();
    await client.query(`LISTEN ${EVENT_CHANNEL}`);
    return client;
  })();
  const lost = () => {
    if (listener !== started) return;
    listener = null;
    dropAll();
    void client.end().catch(() => {});
  };
  client.on('notification', (m) => {
    deliver(m.payload ?? '').catch((e) => console.error('Không gửi được sự kiện:', e));
  });
  client.on('error', (e) => {
    console.error('Mất kết nối nhận sự kiện:', e.message);
    lost();
  });
  client.on('end', lost);
  started.catch(lost);
  listener = started;
  return started;
}

/** Tắt server: đóng mọi luồng và kết nối LISTEN. */
export async function closeEvents() {
  const current = listener;
  listener = null;
  dropAll();
  await current?.then((client) => client.end()).catch(() => {});
}

export const eventsRouter = Router();

eventsRouter.get(
  '/',
  authenticate,
  wrap(async (req, res) => {
    await listen(); // nghe trước rồi mới trả lời, để không lọt sự kiện sau khi trình duyệt thấy đã nối
    if (res.destroyed) return; // trình duyệt đã đóng trong lúc chờ
    res.set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no', // Nginx không gom dữ liệu
    });
    res.flushHeaders();
    res.write('retry: 3000\n\n');
    clients.set(res, req.user.id);
    const heartbeat = setInterval(() => {
      if (clients.has(res)) res.write(': ping\n\n');
    }, HEARTBEAT_MS);
    const expire = setTimeout(() => {
      if (clients.delete(res)) res.end();
    }, MAX_AGE_MS);
    res.on('close', () => {
      clearInterval(heartbeat);
      clearTimeout(expire);
      clients.delete(res);
    });
  }),
);
