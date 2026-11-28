import { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import 'dotenv/config';
import pg from 'pg';
import type { Server } from 'node:http';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = any;

// Test tích hợp chạy trên PostgreSQL của Docker (docker compose up -d db). Mỗi lần chạy tạo một database
// riêng `<tên_db>_test` rồi xóa đi, không đụng dữ liệu thật. Đổi máy chủ bằng TEST_PG_URL
// (chuỗi kết nối tới database bất kỳ, mặc định lấy từ DATABASE_URL trong .env).
const require = createRequire(import.meta.url);
export const API_PORT = 4999;
let server: Server | undefined;
export let db: typeof import('../src/core.js');
let adminUrl: string;
let testDb: string;
export let uploadDir: string;
export const base = `http://localhost:${API_PORT}/api`;

const withDb = (url: string, name: string) => { const u = new URL(url); u.pathname = `/${name}`; return u.toString(); };

/** `cookie` là chuỗi "triho.sid=..." lấy từ lần đăng nhập (đóng vai cookie jar của trình duyệt). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function api(method: string, url: string, cookie?: string | null, body?: unknown): Promise<{ status: number; data: any; setCookie: string[] }> {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('json') ? await res.json() : await res.arrayBuffer();
  return { status: res.status, data, setCookie: res.headers.getSetCookie?.() ?? [] };
}
export const login = async (u: string, p: string): Promise<string> => {
  const r = await api('POST', '/auth/login', null, { username: u, password: p });
  return r.setCookie.map((c) => c.split(';')[0]).find((c) => c.startsWith('triho.sid=')) as string;
};
/** Đăng nhập bằng tài khoản mẫu với mật khẩu ban đầu. */
export const loginAs = {
  admin: () => login('admin', 'admin123'),
  buyer1: () => login('buyer1', 'buyer123'),
  buyer2: () => login('buyer2', 'buyer123'),
  kho: () => login('kho1', 'kho123'),
};

before(async () => {
  const source = (process.env.TEST_PG_URL || process.env.DATABASE_URL) as string;
  adminUrl = withDb(source, 'postgres');
  testDb = `${decodeURIComponent(new URL(source).pathname.slice(1)) || 'app'}_test`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS "${testDb}" WITH (FORCE)`);
  await admin.query(`CREATE DATABASE "${testDb}" ENCODING 'UTF8' TEMPLATE template0`);
  await admin.end();
  process.env.DATABASE_URL = withDb(source, testDb);
  process.env.SESSION_SECRET = 'test-secret';
  // Tài khoản admin do test tự đặt, không phụ thuộc ADMIN_* trong .env của người chạy
  process.env.ADMIN_USERNAME = 'admin';
  process.env.ADMIN_PASSWORD = 'admin123';
  process.env.ADMIN_FULL_NAME = 'Quản trị viên';
  uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'triho-uploads-'));
  process.env.UPLOAD_DIR = uploadDir;
  const prismaCli = (...args: string[]) => execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), ...args], {
    cwd: path.join(import.meta.dirname, '..'), env: process.env, stdio: 'pipe',
  });
  // Dựng từ migration trước (có trigger, view, cột sinh mà `db push` không tự tạo được) …
  prismaCli('migrate', 'deploy');
  // … rồi đưa vào các thay đổi trong schema.prisma chưa viết thành migration (lúc phát triển dùng `npm run db:push`).
  // Vì vậy test không phát hiện được migration bị thiếu: phải kiểm tra riêng trước khi phát hành.
  // `--accept-data-loss` an toàn ở đây: database test vừa tạo, chưa có dữ liệu (không có cờ này, thêm ràng buộc duy nhất sẽ bị chặn).
  prismaCli('db', 'push', '--accept-data-loss');
  db = await import('../src/core.js');
  const { seed } = await import('../db/seed.js');
  await seed({ demo: true });
  const { createApp } = await import('../src/app.js');
  server = createApp().listen(API_PORT);
});

after(async () => {
  server?.close();
  await (await import('../src/events.js')).closeEvents();
  await db?.prisma.$disconnect();
  await db?.sessionPool.end();
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS "${testDb}" WITH (FORCE)`);
  await admin.end();
  fs.rmSync(uploadDir, { recursive: true, force: true });
});

// --- BOM: ảnh bản vẽ -----------------------------------------------------------------
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function upload(cookie: string | null, poId: number, body: Buffer | string, type = 'image/png'): Promise<{ status: number; data: any }> {
  const res = await fetch(`${base}/pos/${poId}/bom/images`, {
    method: 'POST', headers: { 'Content-Type': type, ...(cookie ? { Cookie: cookie } : {}) }, body,
  });
  return { status: res.status, data: await res.json() };
}

// --- Sự kiện đẩy (SSE) ---------------------------------------------------------------
/** Mở luồng sự kiện như trình duyệt; `next` chờ sự kiện đầu tiên khớp điều kiện, `seen` là mọi sự kiện đã nhận. */
export async function listenEvents(cookie: string) {
  const abort = new AbortController();
  const res = await fetch(base + '/events', { headers: { Cookie: cookie }, signal: abort.signal });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') ?? '', /^text\/event-stream/);
  const seen: Row[] = [];
  void (async () => {
    const decoder = new TextDecoder();
    let buffer = '';
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      buffer += decoder.decode(chunk, { stream: true });
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() as string;
      for (const b of blocks) if (b.startsWith('data: ')) seen.push(JSON.parse(b.slice(6)));
    }
  })().catch(() => {}); // đóng luồng ở cuối test
  const next = async (match: (e: Row) => boolean) => {
    for (let i = 0; i < 200; i++) {
      const found = seen.find(match);
      if (found) return found;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error(`Không nhận được sự kiện; đã nhận: ${JSON.stringify(seen)}`);
  };
  return { seen, next, close: () => abort.abort() };
}
