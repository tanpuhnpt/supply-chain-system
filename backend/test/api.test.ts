import { test, before, after } from 'node:test';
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
type Row = any;

// Test tích hợp chạy trên PostgreSQL của Docker (docker compose up -d db). Mỗi lần chạy tạo một database
// riêng `<tên_db>_test` rồi xóa đi, không đụng dữ liệu thật. Đổi máy chủ bằng TEST_PG_URL
// (chuỗi kết nối tới database bất kỳ, mặc định lấy từ DATABASE_URL trong .env).
const require = createRequire(import.meta.url);
const API_PORT = 4999;
let server: Server | undefined;
let db: typeof import('../src/core.js');
let adminUrl: string;
let testDb: string;
let uploadDir: string;
const base = `http://localhost:${API_PORT}/api`;

const withDb = (url: string, name: string) => { const u = new URL(url); u.pathname = `/${name}`; return u.toString(); };

/** `cookie` là chuỗi "triho.sid=..." lấy từ lần đăng nhập (đóng vai cookie jar của trình duyệt). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function api(method: string, url: string, cookie?: string | null, body?: unknown): Promise<{ status: number; data: any; setCookie: string[] }> {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('json') ? await res.json() : await res.arrayBuffer();
  return { status: res.status, data, setCookie: res.headers.getSetCookie?.() ?? [] };
}
const login = async (u: string, p: string): Promise<string> => {
  const r = await api('POST', '/auth/login', null, { username: u, password: p });
  return r.setCookie.map((c) => c.split(';')[0]).find((c) => c.startsWith('triho.sid=')) as string;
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

test('đăng nhập sai bị từ chối, đúng thì có phiên', async () => {
  assert.equal((await api('POST', '/auth/login', null, { username: 'admin', password: 'sai' })).status, 401);
  assert.ok(await login('admin', 'admin123'));
  assert.equal((await api('GET', '/pos')).status, 401);
  assert.equal((await api('GET', '/pos', 'triho.sid=gia-mao')).status, 401); // cookie không có thật
});

test('cookie phiên là httpOnly, /auth/me trả đúng user, đăng xuất hủy phiên', async () => {
  const r = await api('POST', '/auth/login', null, { username: 'admin', password: 'admin123' });
  assert.equal(r.data.token, undefined); // không còn JWT trong body
  const set = r.setCookie.find((c) => c.startsWith('triho.sid=')) as string;
  assert.match(set, /HttpOnly/i);
  assert.match(set, /SameSite=Lax/i);
  const cookie = set.split(';')[0];
  assert.equal((await api('GET', '/auth/me', cookie)).data.username, 'admin');
  assert.equal((await api('POST', '/auth/logout', cookie)).status, 200);
  assert.equal((await api('GET', '/auth/me', cookie)).status, 401); // phiên đã bị xóa ở server
});

test('khóa tài khoản hoặc đặt lại mật khẩu thu hồi phiên đang mở', async () => {
  const admin = await login('admin', 'admin123');
  const users = (await api('GET', '/users', admin)).data;
  const kho = users.find((u: Row) => u.username === 'kho1');

  const khoSession = await login('kho1', 'kho123');
  assert.equal((await api('GET', '/auth/me', khoSession)).status, 200);
  await api('PATCH', `/users/${kho.id}`, admin, { password: 'kho12345' });
  assert.equal((await api('GET', '/auth/me', khoSession)).status, 401); // phiên cũ bị thu hồi
  assert.ok(await login('kho1', 'kho12345'));

  const khoSession2 = await login('kho1', 'kho12345');
  await api('PATCH', `/users/${kho.id}`, admin, { is_active: false });
  assert.equal((await api('GET', '/auth/me', khoSession2)).status, 401);
  assert.equal((await api('POST', '/auth/login', null, { username: 'kho1', password: 'kho12345' })).status, 403);
  await api('PATCH', `/users/${kho.id}`, admin, { is_active: true, password: 'kho123' }); // trả lại cho các test sau
});

test('người mua hàng chỉ thấy PO được giao', async () => {
  const admin = await login('admin', 'admin123');
  const b1 = await login('buyer1', 'buyer123');
  const b2 = await login('buyer2', 'buyer123');

  const all = (await api('GET', '/pos', admin)).data;
  assert.equal(all.length, 2);
  const mine = (await api('GET', '/pos', b1)).data;
  assert.deepEqual(mine.map((p: Row) => p.po_number), ['PO-0806']);
  assert.equal((await api('GET', '/pos', b2)).data.length, 0);

  const unassigned = all.find((p: Row) => p.po_number === 'PO-0901');
  // buyer1 không đọc được PO chưa giao (404, không lộ sự tồn tại), kể cả dòng, summary
  assert.equal((await api('GET', `/pos/${unassigned.id}`, b1)).status, 404);
  assert.equal((await api('GET', `/pos/${unassigned.id}/lines`, b1)).status, 404);
  assert.equal((await api('GET', `/pos/${unassigned.id}/summary`, b1)).status, 404);

  // Chỉ Admin được giao việc
  assert.equal((await api('PUT', `/pos/${unassigned.id}/assignments`, b1, { user_ids: [] })).status, 403);
  const b2id = (await api('GET', '/users', admin)).data.find((u: Row) => u.username === 'buyer2').id;
  assert.equal((await api('PUT', `/pos/${unassigned.id}/assignments`, admin, { user_ids: [b2id] })).status, 200);
  assert.equal((await api('GET', '/pos', b2)).data.length, 1);
  assert.equal((await api('GET', `/pos/${unassigned.id}`, b1)).status, 404);

  // Chỉ giao được cho người mua hàng
  const khoId = (await api('GET', '/users', admin)).data.find((u: Row) => u.username === 'kho1').id;
  assert.equal((await api('PUT', `/pos/${unassigned.id}/assignments`, admin, { user_ids: [khoId] })).status, 400);

  // Thu hồi: buyer2 mất quyền ngay
  await api('PUT', `/pos/${unassigned.id}/assignments`, admin, { user_ids: [] });
  assert.equal((await api('GET', `/pos/${unassigned.id}`, b2)).status, 404);

  // Người mua hàng tự tạo PO thì tự được giao
  const created = (await api('POST', '/pos', b2, { po_number: 'PO-B2-1' })).data;
  assert.equal((await api('GET', `/pos/${created.id}`, b2)).status, 200);
  assert.equal((await api('GET', `/pos/${created.id}`, b1)).status, 404);
});

test('nhân viên kho không truy cập PO nhưng thấy dòng chờ nhận không có giá', async () => {
  const kho = await login('kho1', 'kho123');
  assert.equal((await api('GET', '/pos', kho)).status, 403);
  const rec = (await api('GET', '/stock/receivable-lines', kho)).data;
  assert.ok(rec.length >= 3);
  assert.equal('unit_price' in rec[0], false);
  assert.equal('supplier_name' in rec[0], false);
  assert.equal((await api('GET', '/users', kho)).status, 403);
});

test('nhập kho cập nhật tồn, số đã nhận và trạng thái; xuất kho không vượt tồn', async () => {
  const kho = await login('kho1', 'kho123');
  const admin = await login('admin', 'admin123');
  const loc = (await api('GET', '/catalog/locations', kho)).data[0].id;
  const rec = (await api('GET', '/stock/receivable-lines?q=X04', kho)).data[0];
  assert.equal(rec.contract_qty, 100);

  let r = await api('POST', '/stock/inbound', kho, { position: 'A', po_line_id: rec.id, location_id: loc, qty: 40 });
  assert.equal(r.status, 201);
  assert.equal(r.data.line_status, 'half_delivery');
  r = await api('POST', '/stock/inbound', kho, { position: 'A', po_line_id: rec.id, location_id: loc, qty: 60 });
  assert.equal(r.data.line_status, 'delivered');
  assert.equal(r.data.received_qty, 100);
  // dòng đã đủ thì không nhận thêm
  assert.equal((await api('POST', '/stock/inbound', kho, { position: 'A', po_line_id: rec.id, location_id: loc, qty: 1 })).status, 400);

  const bal = (await api('GET', '/stock/balances?q=TH395-1', kho)).data;
  assert.equal(bal[0].qty, 100);

  assert.equal((await api('POST', '/stock/outbound', kho,
    { material_id: rec.material_id, location_id: loc, position: 'A', qty: 101 })).status, 400);
  assert.equal((await api('POST', '/stock/outbound', kho,
    { material_id: rec.material_id, location_id: loc, position: 'A', qty: 30 })).status, 201);
  assert.equal((await api('GET', '/stock/balances?q=TH395-1', kho)).data[0].qty, 70);

  // Kiểm kê chỉ Admin; ghi giao dịch adjustment bằng chênh lệch
  assert.equal((await api('POST', '/stock/stocktake', kho,
    { material_id: rec.material_id, location_id: loc, position: 'A', counted_qty: 65 })).status, 403);
  const st = await api('POST', '/stock/stocktake', admin, { material_id: rec.material_id, location_id: loc, position: 'A', counted_qty: 65 });
  assert.equal(st.data.diff, -5);
  assert.equal((await api('GET', '/stock/balances?q=TH395-1', admin)).data[0].qty, 65);
});

test('mở vật tư theo mã; ngưỡng tồn thấp chỉ Admin đặt; dòng PO khi xuất phải đúng vật tư', async () => {
  const kho = await login('kho1', 'kho123');
  const admin = await login('admin', 'admin123');
  const b2 = await login('buyer2', 'buyer123');

  // Mã không phân biệt hoa thường; ký tự đại diện của LIKE không có tác dụng
  const m = (await api('GET', '/stock/material?code=th395-1-red-b5', kho)).data;
  assert.equal(m.code, 'TH395-1-RED-B5');
  assert.equal(m.total_qty, 65);
  assert.equal(m.balances[0].qty, 65);
  assert.equal(m.min_qty, null);
  assert.equal('unit_price' in m, false);
  assert.equal((await api('GET', `/stock/material?id=${m.id}`, kho)).data.code, m.code);
  assert.equal((await api('GET', '/stock/material?code=TH395%25', kho)).status, 404);
  assert.equal((await api('GET', '/stock/material', kho)).status, 400);

  // Ngưỡng: chỉ Admin; để trống (null) thì bỏ cảnh báo
  assert.equal((await api('PUT', `/stock/rules/${m.id}`, kho, { min_qty: 100 })).status, 403);
  assert.equal((await api('PUT', `/stock/rules/${m.id}`, admin, { min_qty: 100 })).status, 200);
  assert.equal((await api('GET', `/stock/material?id=${m.id}`, kho)).data.is_low, true);
  assert.equal((await api('PUT', `/stock/rules/${m.id}`, admin, { min_qty: null })).status, 200);
  const cleared = (await api('GET', `/stock/material?id=${m.id}`, kho)).data;
  assert.equal(cleared.min_qty, null);
  assert.equal(cleared.is_low, false);

  // Dòng PO để gắn khi xuất: có cả dòng đã nhận đủ, người mua hàng chỉ thấy PO được giao
  const lines = (await api('GET', `/stock/material-lines?material_id=${m.id}`, kho)).data;
  assert.deepEqual(lines.map((l: Row) => l.line_code), ['PO-0806-5-16-X04']);
  assert.equal('unit_price' in lines[0], false);
  assert.equal((await api('GET', `/stock/material-lines?material_id=${m.id}`, b2)).data.length, 0);

  const out = { material_id: m.id, location_id: m.balances[0].location_id, position: m.balances[0].position, qty: 1 };
  const other = (await api('GET', '/stock/receivable-lines?q=X05', kho)).data[0];
  assert.equal((await api('POST', '/stock/outbound', kho, { ...out, po_line_id: other.id })).status, 400);
  assert.equal((await api('POST', '/stock/outbound', kho, { ...out, po_line_id: lines[0].id })).status, 201);
  assert.equal((await api('GET', `/stock/material?id=${m.id}`, kho)).data.total_qty, 64);
});

test('người mua hàng không nhập kho cho dòng PO ngoài phạm vi', async () => {
  const b2 = await login('buyer2', 'buyer123');
  const kho = await login('kho1', 'kho123');
  const loc = (await api('GET', '/catalog/locations', kho)).data[0].id;
  const rec = (await api('GET', '/stock/receivable-lines?q=X05', kho)).data[0];
  assert.equal((await api('POST', '/stock/inbound', b2, { position: 'A', po_line_id: rec.id, location_id: loc, qty: 1 })).status, 404);
  assert.equal((await api('GET', '/stock/receivable-lines', b2)).data.length, 0);
});

test('sổ giao dịch kho không sửa, không xóa được', async () => {
  await assert.rejects(db.prisma.$executeRawUnsafe('UPDATE stock_transactions SET qty_delta = 1'), /chỉ được thêm/);
  await assert.rejects(db.prisma.$executeRawUnsafe('DELETE FROM stock_transactions'), /chỉ được thêm/);
});

test('trả lời bình luận: hai cấp, cùng dòng, có thông báo', async () => {
  const admin = await login('admin', 'admin123');
  const b1 = await login('buyer1', 'buyer123');
  const b2 = await login('buyer2', 'buyer123');
  const po = (await api('GET', '/pos', b1)).data[0];
  const lines = (await api('GET', `/pos/${po.id}/lines`, b1)).data;
  const [l1, l2] = lines;

  const root = (await api('POST', `/lines/${l1.id}/comments`, b1, { body: 'Hỏi giá lại' })).data;
  assert.equal(root.parent_id, null);
  const reply = (await api('POST', `/lines/${l1.id}/comments`, admin, { body: 'Đã hỏi', parent_id: root.id })).data;
  assert.equal(reply.parent_id, root.id);
  // trả lời một câu trả lời -> gắn về bình luận gốc
  const reply2 = (await api('POST', `/lines/${l1.id}/comments`, b1, { body: 'Cảm ơn', parent_id: reply.id })).data;
  assert.equal(reply2.parent_id, root.id);
  // cha thuộc dòng khác bị từ chối
  assert.equal((await api('POST', `/lines/${l2.id}/comments`, b1, { body: 'x', parent_id: root.id })).status, 400);
  // người ngoài phạm vi không đọc/ghi được
  assert.equal((await api('GET', `/lines/${l1.id}/comments`, b2)).status, 404);
  assert.equal((await api('POST', `/lines/${l1.id}/comments`, b2, { body: 'x' })).status, 404);

  const tree = (await api('GET', `/lines/${l1.id}/comments`, b1)).data;
  assert.equal(tree.length, 1);
  assert.equal(tree[0].replies.length, 2);

  // buyer1 nhận thông báo trả lời từ admin
  const notes = (await api('GET', '/notifications', b1)).data.items;
  assert.ok(notes.some((n: Row) => n.type === 'comment_reply'));

  // CSDL chặn trả lời của trả lời nếu bỏ qua tầng ứng dụng
  await assert.rejects(
    db.prisma.$executeRawUnsafe('INSERT INTO comments (po_line_id, user_id, parent_id, body) VALUES ($1, 1, $2, $3)', l1.id, reply.id, 'x'),
    /hai cấp/);
});

test('phiếu nhập sinh từ giao dịch kho, số phiếu tăng dần, PDF hợp lệ', async () => {
  const kho = await login('kho1', 'kho123');
  const txns = (await api('GET', '/stock/transactions?type=inbound', kho)).data;
  const d1 = (await api('POST', '/documents', kho, {
    doc_type: 'inbound', partner_name: 'NCC A', from_transactions: [{ id: txns[0].id }],
  })).data;
  const d2 = (await api('POST', '/documents', kho, {
    doc_type: 'inbound', partner_name: 'NCC A', from_transactions: [{ id: txns[1].id }],
  })).data;
  assert.match(d1.doc_no, /^TRIHO-\d{8}-0001$/);
  assert.match(d2.doc_no, /^TRIHO-\d{8}-0002$/);
  const full = (await api('GET', `/documents/${d1.id}`, kho)).data;
  assert.equal(full.lines[0].qty_per_box * full.lines[0].boxes, Math.abs(txns[0].qty_delta));

  // giao dịch xuất không dùng cho phiếu nhập
  const out = (await api('GET', '/stock/transactions?type=outbound', kho)).data[0];
  assert.equal((await api('POST', '/documents', kho, { doc_type: 'inbound', from_transactions: [{ id: out.id }] })).status, 400);

  const pdf = await api('GET', `/documents/${d1.id}/pdf`, kho);
  assert.equal(pdf.status, 200);
  assert.equal(Buffer.from(pdf.data).subarray(0, 4).toString(), '%PDF');
});

test('phiếu tay: xem trước không lưu, ảnh dòng, số thùng, lưu tệp PDF, tìm lại', async () => {
  const kho = await login('kho1', 'kho123');
  const raw = async (url: string, init: RequestInit = {}) => fetch(base + url, { ...init, headers: { Cookie: kho, ...init.headers } });
  const upload = (body: Buffer) => raw('/documents/images', { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: new Uint8Array(body) });

  // Ảnh: chỉ nhận JPEG theo nội dung; JPEG 1×1 điểm ảnh
  const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==', 'base64');
  assert.equal((await upload(Buffer.from('\x89PNG\r\n\x1a\n0000000000', 'latin1'))).status, 400);
  const up = await upload(jpeg);
  assert.equal(up.status, 201);
  const { url } = (await up.json()) as { url: string };
  const served = await fetch(base.replace(/\/api$/, '') + url, { headers: { Cookie: kho } });
  assert.equal(served.headers.get('content-type'), 'image/jpeg');
  assert.equal((await fetch(base.replace(/\/api$/, '') + url)).status, 401);
  assert.equal((await raw('/documents/images/..%2F..%2Fpackage.json')).status, 404);

  const body = {
    doc_type: 'outbound', doc_date: '2026-03-05', partner_name: '客户甲',
    lines: [{ product_name: 'Vật tư 2 / 物料 2', material_code: '物料-02', qty_per_box: 10, boxes: 3, image_url: url }],
  };
  const count = async () => (await api('GET', '/documents', kho)).data.length;
  const before = await count();
  const preview = await api('POST', '/documents/preview', kho, body);
  assert.equal(preview.status, 200);
  assert.equal(Buffer.from(preview.data).subarray(0, 4).toString(), '%PDF');
  assert.equal(await count(), before); // xem trước không lưu gì

  // Dữ liệu sai bị từ chối
  assert.equal((await api('POST', '/documents', kho, { ...body, doc_date: '2026-02-30' })).status, 400);
  // Thiếu đối tác hoặc mã hàng thì không tạo được
  assert.equal((await api('POST', '/documents', kho, { ...body, partner_name: '  ' })).status, 400);
  assert.equal((await api('POST', '/documents', kho, { ...body, lines: [{ ...body.lines[0], material_code: '' }] })).status, 400);
  assert.equal((await api('POST', '/documents', kho, { ...body, lines: [{ ...body.lines[0], qty_per_box: 2.5 }] })).status, 400);
  assert.equal((await api('POST', '/documents', kho, { ...body, lines: [{ ...body.lines[0], image_url: 'http://example.com/a.jpg' }] })).status, 400);

  const created = (await api('POST', '/documents', kho, body)).data;
  assert.equal(created.doc_no, 'TRIHO-20260305-0001');
  assert.match(created.pdf_url, /^documents\/TRIHO-20260305-0001-[0-9a-f]{8}\.pdf$/); // CSDL chỉ giữ đường dẫn
  const stored = fs.readFileSync(path.join(uploadDir, created.pdf_url));
  assert.match(stored.toString('latin1'), /NotoSansSC/); // phông có chữ Hán
  const download = await raw(`/documents/${created.id}/pdf?download=1`);
  assert.match(download.headers.get('content-disposition') as string, /^attachment; filename="TRIHO-20260305-0001\.pdf"$/);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), stored); // tải lại đúng tệp đã lưu
  fs.rmSync(path.join(uploadDir, created.pdf_url));
  assert.equal((await api('GET', `/documents/${created.id}/pdf`, kho)).status, 200); // mất tệp thì tạo lại

  // Tìm theo mã vật tư trên dòng, lọc theo loại
  const found = (await api('GET', `/documents?q=${encodeURIComponent('物料-02')}&doc_type=outbound`, kho)).data;
  assert.deepEqual(found.map((d: Row) => d.doc_no), ['TRIHO-20260305-0001']);
  assert.equal((await api('GET', `/documents?q=${encodeURIComponent('物料-02')}&doc_type=inbound`, kho)).data.length, 0);
  assert.equal((await api('GET', '/documents/abc', kho)).status, 400);

});

test('phiếu từ giao dịch: số lượng mỗi thùng nguyên, không đưa một giao dịch hai lần', async () => {
  const admin = await login('admin', 'admin123');
  const material = (await api('GET', '/stock/material?code=TH395-2-BOX', admin)).data;
  const location = (await api('GET', '/catalog/locations', admin)).data[0];
  await api('POST', '/stock/stocktake', admin, { material_id: material.id, location_id: location.id, position: 'A', counted_qty: 10 });
  const out = async (qty: number) => (await api('POST', '/stock/outbound', admin, { material_id: material.id, location_id: location.id, position: 'A', qty })).data;
  const txn = await out(6);
  const odd = await out(2.5);
  const make = (from_transactions: Row[]) => api('POST', '/documents', admin, { doc_type: 'outbound', partner_name: 'Khách A', from_transactions });

  assert.equal((await make([{ id: txn.id }, { id: txn.id }])).status, 400);
  assert.equal((await make([{ id: txn.id, boxes: 4 }])).status, 400); // 6 / 4 = 1,5 mỗi thùng
  assert.equal((await make([{ id: odd.id }])).status, 400); // tổng lẻ thì không chia ra số nguyên được
  assert.equal((await make([{ id: odd.id, boxes: 5 }])).status, 400);
  const split = await make([{ id: txn.id, boxes: 3 }]);
  assert.equal(split.status, 201);
  const line = (await api('GET', `/documents/${split.data.id}`, admin)).data.lines[0];
  assert.equal(line.qty_per_box, 2);
  assert.equal(line.boxes, 3);
  assert.deepEqual((await api('GET', `/stock/transactions?ids=${txn.id}`, admin)).data.map((t: Row) => t.id), [txn.id]);
});

test('quản lý người dùng: chỉ Admin, không tự khóa mình', async () => {
  const admin = await login('admin', 'admin123');
  const b1 = await login('buyer1', 'buyer123');
  assert.equal((await api('POST', '/users', b1, { full_name: 'x', username: 'xxx', password: '123456', role: 'warehouse' })).status, 403);
  const me = (await api('GET', '/auth/me', admin)).data;
  assert.equal((await api('PATCH', `/users/${me.id}`, admin, { is_active: false })).status, 400);
  // Không tạo được quản trị viên, không nâng tài khoản khác lên quản trị viên
  assert.equal((await api('POST', '/users', admin, { full_name: 'x', username: 'admin2', password: '123456', role: 'admin' })).status, 400);
  const users = (await api('GET', '/users', admin)).data as Row[];
  const buyer = users.find((u) => u.username === 'buyer1')!;
  assert.equal((await api('PATCH', `/users/${buyer.id}`, admin, { role: 'admin' })).status, 400);
  assert.ok(!('last_login_at' in buyer));
  assert.equal((await api('GET', '/users', admin)).data.find((u: Row) => u.id === buyer.id).role, 'purchaser');
  // Gửi lại vai trò sẵn có của một quản trị viên thì vẫn sửa được
  const self = users.find((u) => u.username === 'admin')!;
  assert.equal((await api('PATCH', `/users/${self.id}`, admin, { role: 'admin', full_name: self.full_name })).status, 200);
  const nu = await api('POST', '/users', admin, { full_name: 'Kho Hai', username: 'kho2', password: '123456', role: 'warehouse' });
  assert.equal(nu.status, 201);
  await api('PATCH', `/users/${nu.data.id}`, admin, { is_active: false });
  assert.equal((await api('POST', '/auth/login', null, { username: 'kho2', password: '123456' })).status, 403);
});

test('thẻ chỉ số PO: quá hạn, sắp đến hạn theo ngưỡng ngày riêng của từng PO', async () => {
  const b1 = await login('buyer1', 'buyer123');
  const po = (await api('GET', '/pos', b1)).data[0];
  let s = (await api('GET', `/pos/${po.id}/summary`, b1)).data;
  assert.equal(s.line_count, 3);
  assert.ok(s.total_amount > 0);
  assert.equal(s.due_warning_days, 7); // mặc định
  assert.ok(s.overdue_count >= 1); // X05 quá hạn (2025-12-29), X04 đã giao
  const lineOf = async (code: string) =>
    (await api('GET', `/pos/${po.id}/lines`, b1)).data.find((l: Row) => l.line_code.endsWith(code));
  const x06 = await lineOf('X06');
  // X06 còn 5 ngày tới ngày hoàn thành dự kiến (ngày phát hợp đồng hôm nay + chu kỳ 5 ngày)
  const today = new Date().toISOString().slice(0, 10);
  assert.equal((await api('PATCH', `/lines/${x06.id}`, b1, { contract_date: today, lead_time_days: 5 })).status, 200);
  let line = await lineOf('X06');
  assert.equal(line.is_due_soon, true); // 5 <= 7
  assert.equal(line.is_overdue, false);
  s = (await api('GET', `/pos/${po.id}/summary`, b1)).data;
  assert.ok(s.due_soon_count >= 1);
  const row = (await api('GET', '/pos', b1)).data.find((p: Row) => p.id === po.id);
  assert.equal(row.due_soon_count, s.due_soon_count);
  // Ngưỡng 3 ngày: còn 5 ngày thì chưa cảnh báo; ngưỡng chỉ của PO này
  const set = (body: Row) => api('PATCH', `/pos/${po.id}`, b1, body);
  assert.equal((await set({ due_warning_days: 3 })).status, 200);
  line = await lineOf('X06');
  assert.equal(line.is_due_soon, false);
  assert.equal((await api('GET', `/pos/${po.id}/summary`, b1)).data.due_warning_days, 3);
  assert.equal((await set({ due_warning_days: -1 })).status, 400);
  assert.equal((await set({ due_warning_days: 1.5 })).status, 400);
  // Trả lại như cũ cho các test sau
  assert.equal((await set({ due_warning_days: 7 })).status, 200);
  await api('PATCH', `/lines/${x06.id}`, b1, { contract_date: x06.contract_date, lead_time_days: x06.lead_time_days });
});

test('sửa dòng: trạng thái half/delivered không sửa tay; expected_date tự tính', async () => {
  const b1 = await login('buyer1', 'buyer123');
  const po = (await api('GET', '/pos', b1)).data[0];
  const lines = (await api('GET', `/pos/${po.id}/lines`, b1)).data;
  const x04 = lines.find((l: Row) => l.line_code.endsWith('X04'));
  assert.equal(x04.expected_date, '2025-12-29');
  assert.equal((await api('PATCH', `/lines/${x04.id}`, b1, { status: 'inquiry' })).status, 400);
  assert.equal((await api('PATCH', `/lines/${x04.id}`, b1, { status: 'delivered' })).status, 400);
  const x06 = lines.find((l: Row) => l.line_code.endsWith('X06'));
  const r = await api('PATCH', `/lines/${x06.id}`, b1, { status: 'inquiry', contract_done: true });
  assert.equal(r.status, 200);
  assert.equal(r.data.status, 'inquiry');
  const hist = (await api('GET', `/lines/${x06.id}/history`, b1)).data;
  assert.equal(hist.at(-1).to_status, 'inquiry');
});

test('ngày hợp đồng: nhận YYYY-MM-DD, từ chối định dạng khác', async () => {
  const b1 = await login('buyer1', 'buyer123');
  const po = (await api('GET', '/pos', b1)).data[0];
  const line = (await api('GET', `/pos/${po.id}/lines`, b1)).data[0];
  const ok = await api('PATCH', `/lines/${line.id}`, b1, { contract_date: '2026-01-15' });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.contract_date, '2026-01-15');
  assert.equal((await api('PATCH', `/lines/${line.id}`, b1, { contract_date: '15/01/2026' })).status, 400);
});

test('thanh toán: tick hoặc bỏ tick từng bước tùy ý, không theo thứ tự', async () => {
  const b1 = await login('buyer1', 'buyer123');
  const po = (await api('GET', '/pos', b1)).data[0];
  const line = (await api('GET', `/pos/${po.id}/lines`, b1)).data
    .find((l: Row) => !l.contract_done && !l.prepayment_done && !l.final_payment_done);
  assert.ok(line, 'cần một dòng chưa có bước thanh toán nào');
  const set = (body: Row) => api('PATCH', `/lines/${line.id}`, b1, body);
  const flags = async () => {
    const l = (await api('GET', `/pos/${po.id}/lines`, b1)).data.find((x: Row) => x.id === line.id);
    return [l.contract_done, l.prepayment_done, l.final_payment_done];
  };
  assert.equal((await set({ final_payment_done: true })).status, 200); // bước cuối trước
  assert.equal((await set({ prepayment_done: true })).status, 200);
  assert.deepEqual(await flags(), [false, true, true]);
  assert.equal((await set({ final_payment_done: false })).status, 200); // bỏ tick
  assert.deepEqual(await flags(), [false, true, false]);
  assert.equal((await set({ contract_done: true, final_payment_done: true })).status, 200);
  assert.deepEqual(await flags(), [true, true, true]);
});

test('bảng tính: cột nhập tay của dòng PO lưu được, link chỉ nhận http(s)', async () => {
  const b1 = await login('buyer1', 'buyer123');
  const po = (await api('GET', '/pos', b1)).data[0];
  const first = async () => (await api('GET', `/pos/${po.id}/lines`, b1)).data[0];
  const line = await first();
  assert.equal(line.is_confirmed, false);
  assert.equal(line.actual_done_at !== null, line.status === 'delivered'); // có ngày hoàn thành thực tế khi và chỉ khi đã giao đủ
  assert.ok(Array.isArray(line.stock_places));
  const set = (body: Row) => api('PATCH', `/lines/${line.id}`, b1, body);
  assert.equal((await set({
    drawing_no: ' BV-01 ', qty_per_set: 2.5, price_compare_url: 'https://vd.example/gia', is_confirmed: true,
    note: 'Gấp', code_change_log: 'A-01 → A-02',
  })).status, 200);
  const after = await first();
  assert.deepEqual(
    [after.drawing_no, after.qty_per_set, after.price_compare_url, after.is_confirmed, after.note, after.code_change_log],
    ['BV-01', 2.5, 'https://vd.example/gia', true, 'Gấp', 'A-01 → A-02'],
  );
  assert.equal((await set({ price_compare_url: 'javascript:alert(1)' })).status, 400);
  assert.equal((await set({ qty_per_set: -1 })).status, 400);
  assert.equal((await set({ is_confirmed: false, note: '  ' })).status, 200); // xác nhận bỏ tick được; chữ trống = bỏ
  const cleared = await first();
  assert.deepEqual([cleared.is_confirmed, cleared.note], [false, null]);
});

test('bảng tính: lưu một lượt nhiều dòng; một dòng lỗi thì không dòng nào được ghi', async () => {
  const b1 = await login('buyer1', 'buyer123');
  const pos = (await api('GET', '/pos', b1)).data;
  const po = pos[0];
  const lines = async () => (await api('GET', `/pos/${po.id}/lines`, b1)).data as Row[];
  const [a, b] = await lines();
  assert.ok(a && b, 'cần hai dòng trong PO');
  const save = (changes: Row[]) => api('PATCH', `/pos/${po.id}/lines`, b1, { changes });

  const ok = await save([{ id: a.id, note: 'Lô 1', is_confirmed: true }, { id: b.id, drawing_no: 'BV-02', unit_price: 12.5 }]);
  assert.equal(ok.status, 200);
  assert.equal(ok.data.updated, 2);
  let [a1, b1l] = await lines();
  assert.deepEqual([a1.note, a1.is_confirmed, b1l.drawing_no, b1l.unit_price], ['Lô 1', true, 'BV-02', 12.5]);

  // Dòng thứ hai sai: cả lượt bị từ chối, lỗi có mã dòng, dòng thứ nhất giữ giá trị cũ
  const rejected = await save([{ id: a.id, note: 'Lô 2' }, { id: b.id, price_compare_url: 'ftp://x' }]);
  assert.equal(rejected.status, 400);
  assert.match(rejected.data.error, new RegExp(b.line_code));
  [a1] = await lines();
  assert.equal(a1.note, 'Lô 1');
  const half = await save([{ id: a.id, note: 'Lô 2' }, { id: b.id, status: 'delivered' }]);
  assert.equal(half.status, 400);

  assert.equal((await save([{ id: a.id, note: 'x' }, { id: a.id, note: 'y' }])).status, 400); // trùng dòng
  assert.equal((await save([])).status, 400);
  // Dòng của PO khác không sửa qua PO này được
  const other = pos.find((p: Row) => p.id !== po.id);
  if (other) {
    const otherLine = (await api('GET', `/pos/${other.id}/lines`, b1)).data[0];
    if (otherLine) assert.equal((await save([{ id: otherLine.id, note: 'x' }])).status, 400);
  }
  // Người mua hàng không được giao PO thì không thấy PO (404)
  const b2 = await login('buyer2', 'buyer123');
  assert.equal((await api('PATCH', `/pos/${po.id}/lines`, b2, { changes: [{ id: a.id, note: 'x' }] })).status, 404);
  // Trả lại giá trị cũ cho các test sau
  assert.equal((await save([{ id: a.id, note: a.note, is_confirmed: a.is_confirmed }, { id: b.id, drawing_no: b.drawing_no, unit_price: b.unit_price }])).status, 200);
});

test('nhà cung cấp trên dòng PO là chữ tự do: cắt khoảng trắng, bỏ trống thì gỡ', async () => {
  const b1 = await login('buyer1', 'buyer123');
  const po = (await api('GET', '/pos', b1)).data[0];
  const first = async () => (await api('GET', `/pos/${po.id}/lines`, b1)).data[0];
  const line = await first();
  assert.equal(line.supplier_name, 'Công ty Nhựa An Phát');

  assert.equal((await api('PATCH', `/lines/${line.id}`, b1, { supplier_name: '  Xưởng Mới 100%  ' })).status, 200);
  assert.equal((await first()).supplier_name, 'Xưởng Mới 100%');
  await api('PATCH', `/lines/${line.id}`, b1, { supplier_name: '  ' });
  assert.equal((await first()).supplier_name, null);
  assert.equal((await api('PATCH', `/lines/${line.id}`, b1, { supplier_id: 1 })).status, 400);
});

test('đã bỏ: API nhà cung cấp, báo cáo, nhật ký và vô hiệu hóa vật tư; vị trí kho chỉ Admin sửa', async () => {
  const admin = await login('admin', 'admin123');
  const b1 = await login('buyer1', 'buyer123');
  const kho = await login('kho1', 'kho123');

  for (const url of ['/catalog/suppliers', '/reports/overview', '/reports/overdue', '/reports/stock-by-location', '/audit']) {
    assert.equal((await api('GET', url, admin)).status, 404, url);
  }

  const material = (await api('POST', '/catalog/materials', b1, { code: 'VT-DM-1', name: 'Vật tư thử' })).data;
  assert.equal('is_active' in material, false);
  assert.equal((await api('DELETE', `/catalog/materials/${material.id}`, admin)).status, 404);
  assert.equal((await api('PATCH', `/catalog/materials/${material.id}`, admin, { is_active: false })).status, 400);
  assert.equal((await api('GET', '/catalog/materials?q=VT-DM-1', kho)).data.length, 1);

  assert.equal((await api('POST', '/catalog/locations', b1, { code: 'Z-01' })).status, 403);
  assert.equal((await api('POST', '/catalog/locations', kho, { code: 'Z-01' })).status, 403);
  const location = await api('POST', '/catalog/locations', admin, { code: 'Z-01' });
  assert.equal(location.status, 201);
  assert.equal((await api('DELETE', `/catalog/locations/${location.data.id}`, admin)).status, 200);
});

test('vị trí cụ thể: đếm tồn riêng từng chỗ; nhập, xuất, kiểm kê đều ghi đúng chỗ', async () => {
  const admin = await login('admin', 'admin123');
  const po = (await api('POST', '/pos', admin, { po_number: 'PO-VT-1' })).data;
  const material = (await api('POST', '/catalog/materials', admin, { code: 'VT-POS-1', name: 'Vật tư vị trí' })).data;
  // API không có đường tạo dòng PO lẻ (dòng sinh từ BOM) nên tạo thẳng trong CSDL
  const line = await db.prisma.poLine.create({
    data: { po_id: po.id, line_no: 1, line_code: 'PO-VT-1-X01', material_id: material.id, contract_qty: 100 },
  });
  const location = (await api('GET', '/catalog/locations', admin)).data[0];
  const at = { material_id: material.id, location_id: location.id };
  const receive = (position: string | undefined, qty: number) =>
    api('POST', '/stock/inbound', admin, { po_line_id: Number(line.id), location_id: location.id, qty, position });
  const out = (position: string | null | undefined, qty: number) => api('POST', '/stock/outbound', admin, { ...at, position, qty });
  const count = (position: string | null | undefined, counted_qty: number) =>
    api('POST', '/stock/stocktake', admin, { ...at, position, counted_qty });
  const rows = async () => (await api('GET', `/stock/balances?material_id=${material.id}`, admin)).data;
  const places = async () => (await rows()).map((r: Row) => [r.position, r.qty]);

  assert.equal((await receive(undefined, 1)).status, 400);
  assert.equal((await receive('   ', 1)).status, 400);
  assert.equal((await receive('  Kệ   1 ', 10)).status, 201);
  assert.equal((await receive('kệ 1'.normalize('NFD'), 2)).status, 201); // cùng một chỗ
  assert.equal((await receive('Kệ 2', 5)).status, 201);
  assert.deepEqual(await places(), [['Kệ 1', 12], ['Kệ 2', 5]]);
  assert.equal((await rows())[0].total_qty, 17);
  assert.equal((await api('GET', `/stock/material?id=${material.id}`, admin)).data.balances.length, 2);
  assert.equal((await api('GET', `/stock/balances?q=${encodeURIComponent('kệ 2')}`, admin)).data.length, 1);

  // Xuất: phải chỉ ra chỗ lấy, không vượt tồn của chỗ đó; chỗ lấy hết thì biến mất
  assert.equal((await out(undefined, 1)).status, 400);
  assert.equal((await out(null, 1)).status, 400); // không có hàng chưa ghi vị trí
  assert.equal((await out('Kệ 2', 6)).status, 400);
  assert.equal((await out('Kệ 1', 12)).status, 201);
  assert.deepEqual(await places(), [['Kệ 2', 5]]);

  // Kiểm kê từng chỗ, kể cả chỗ mới
  assert.equal((await count(undefined, 1)).status, 400);
  assert.equal((await count('KỆ 2', 3)).data.diff, -2);
  const found = await count('Kệ 9', 4);
  assert.equal(found.data.diff, 4);
  assert.equal(found.data.position, 'Kệ 9');
  assert.deepEqual(await places(), [['Kệ 2', 3], ['Kệ 9', 4]]);
  const history = (await api('GET', `/stock/transactions?material_id=${material.id}&type=outbound`, admin)).data;
  assert.deepEqual(history.map((t: Row) => t.position), ['Kệ 1']);

  // Hết sạch ở vị trí kho thì còn một dòng 0
  await out('Kệ 2', 3);
  await out('Kệ 9', 4);
  assert.deepEqual(await places(), [[null, 0]]);
});

test('vật tư đặt ngưỡng mà chưa từng nhập vẫn hiện trong bảng tồn và danh mục', async () => {
  const admin = await login('admin', 'admin123');
  const material = (await api('POST', '/catalog/materials', admin, { code: 'VT-MIN-1', name: 'Vật tư ngưỡng' })).data;
  const rows = async () => (await api('GET', '/stock/balances?q=VT-MIN-1', admin)).data;
  assert.equal((await rows()).length, 0);
  await api('PUT', `/stock/rules/${material.id}`, admin, { min_qty: 4 });
  const [row] = await rows();
  assert.deepEqual([row.location_id, row.qty, row.min_qty, row.is_low], [null, 0, 4, true]);
  assert.equal((await api('GET', '/catalog/materials?q=VT-MIN-1', admin)).data[0].min_qty, 4);
  await api('PUT', `/stock/rules/${material.id}`, admin, { min_qty: null });
  assert.equal((await rows()).length, 0);
});

test('nhắc tên bằng @: chỉ người đang được phân công PO, mỗi người một thông báo', async () => {
  const admin = await login('admin', 'admin123');
  const b1 = await login('buyer1', 'buyer123');
  const b2 = await login('buyer2', 'buyer123');
  const kho = await login('kho1', 'kho123');
  const po = (await api('GET', '/pos', b1)).data[0];
  const line = (await api('GET', `/pos/${po.id}/lines`, b1)).data[2];

  const people = (await api('GET', `/lines/${line.id}/mentionable`, b1)).data;
  assert.deepEqual(people.map((u: Row) => u.username), ['buyer1']); // không có admin, kho, người chưa được giao
  assert.deepEqual(Object.keys(people[0]).sort(), ['full_name', 'id', 'username']);
  assert.equal((await api('GET', `/lines/${line.id}/mentionable`, b2)).status, 404);
  assert.equal((await api('GET', `/lines/${line.id}/mentionable`, kho)).status, 403);

  const notesOf = async (cookie: string) => (await api('GET', '/notifications', cookie)).data.items
    .filter((n: Row) => n.body.includes(line.line_code)).map((n: Row) => n.type).sort();
  const say = (cookie: string, body: string) => api('POST', `/lines/${line.id}/comments`, cookie, { body });

  await say(b1, '@admin @buyer1 @buyer2 @kho1');
  assert.deepEqual(await notesOf(admin), ['comment']); // admin không được phân công nên chỉ nhận thông báo bình luận
  assert.deepEqual(await notesOf(b2), []);
  assert.deepEqual(await notesOf(b1), []); // tự nhắc mình

  const mention = (await say(admin, '请@BUYER1看')).data;
  assert.deepEqual(await notesOf(b1), ['comment_mention']);
  // Thông báo trỏ đúng bình luận đã nhắc, kèm dòng và PO để mở
  const note = (await api('GET', '/notifications', b1)).data.items.find((n: Row) => n.type === 'comment_mention' && n.comment_id === mention.id);
  assert.deepEqual([note.ref_entity, note.line_id, note.po_id, note.can_open], ['comments', line.id, po.id, true]);
  // Email và tên dài hơn không tính là nhắc
  await say(admin, 'gửi x@buyer1.com và @buyer12');
  assert.deepEqual(await notesOf(b1), ['comment', 'comment_mention']);

  // Từng được phân công rồi bị gỡ (kể cả do đổi vai trò) thì không nhận thông báo nhắc tên
  const users = (await api('GET', '/users', admin)).data;
  const id = (name: string) => users.find((u: Row) => u.username === name).id;
  await api('PUT', `/pos/${po.id}/assignments`, admin, { user_ids: [id('buyer1'), id('buyer2')] });
  await api('PATCH', `/users/${id('buyer2')}`, admin, { role: 'warehouse' });
  await api('PATCH', `/users/${id('buyer2')}`, admin, { role: 'purchaser' });
  await say(admin, '@buyer2');
  assert.deepEqual(await notesOf(b2), []);
});

test('thông báo: có đích để mở theo quyền hiện tại; đánh dấu đã đọc từng cái', async () => {
  const admin = await login('admin', 'admin123');
  const b1 = await login('buyer1', 'buyer123');
  const po = (await api('GET', '/pos', b1)).data[0];
  const b1id = (await api('GET', '/auth/me', b1)).data.id;
  const list = async () => (await api('GET', '/notifications', b1)).data;

  let data = await list();
  const onLine = data.items.find((n: Row) => n.ref_entity === 'po_lines');
  assert.deepEqual([onLine.po_id, onLine.can_open, onLine.material_code], [po.id, true, null]);

  const unread = data.items.filter((n: Row) => !n.is_read);
  assert.ok(unread.length >= 2);
  await api('POST', '/notifications/read', b1, { ids: [unread[0].id] });
  data = await list();
  assert.equal(data.unread, unread.length - 1);
  assert.equal(data.items.find((n: Row) => n.id === unread[0].id).is_read, true);

  // Bị gỡ phân công thì thông báo cũ vẫn còn nhưng không mở được; giao lại thì mở được
  await api('PUT', `/pos/${po.id}/assignments`, admin, { user_ids: [] });
  assert.equal((await list()).items.find((n: Row) => n.id === onLine.id).can_open, false);
  await api('PUT', `/pos/${po.id}/assignments`, admin, { user_ids: [b1id] });
  const assigned = (await list()).items.find((n: Row) => n.type === 'po_assigned' && n.po_id === po.id);
  assert.equal(assigned.can_open, true);
});

test('thông báo: lấy theo từng đợt, số chưa đọc tính trên toàn bộ', async () => {
  const b1 = await login('buyer1', 'buyer123');
  const list = async (query: string) => (await api('GET', `/notifications${query}`, b1)).data;
  const all = await list('?limit=1000');
  assert.ok(all.items.length > 3);
  assert.equal(all.has_more, false);

  const first = await list('?limit=2');
  assert.deepEqual(first.items.map((n: Row) => n.id), all.items.slice(0, 2).map((n: Row) => n.id));
  assert.equal(first.has_more, true);
  assert.equal(first.unread, all.items.filter((n: Row) => !n.is_read).length);
  assert.equal((await list(`?limit=${all.items.length}`)).has_more, false);
  assert.equal((await api('GET', '/notifications?limit=0', b1)).status, 400);
});

test('thông báo: lọc theo nhóm, số chưa đọc vẫn tính mọi nhóm', async () => {
  const b1 = await login('buyer1', 'buyer123');
  const all = (await api('GET', '/notifications?limit=1000', b1)).data;
  const comments = (await api('GET', '/notifications?limit=1000&group=comment', b1)).data;
  assert.ok(comments.items.length > 0);
  assert.ok(comments.items.every((n: Row) => n.type.startsWith('comment')));
  assert.equal(comments.items.length, all.items.filter((n: Row) => n.type.startsWith('comment')).length);
  assert.equal(comments.unread, all.unread);
  const assigned = (await api('GET', '/notifications?group=assign', b1)).data;
  assert.ok(assigned.items.every((n: Row) => n.type === 'po_assigned'));
  assert.equal((await api('GET', '/notifications?group=khac', b1)).status, 400);
});

test('Gantt: lấy mọi bình luận của một PO, theo quyền', async () => {
  const b1 = await login('buyer1', 'buyer123');
  const b2 = await login('buyer2', 'buyer123');
  const kho = await login('kho1', 'kho123');
  const po = (await api('GET', '/pos', b1)).data[0];
  const lines = (await api('GET', `/pos/${po.id}/lines`, b1)).data;
  const rows = (await api('GET', `/pos/${po.id}/comments`, b1)).data;

  assert.equal(rows.length, lines.reduce((sum: number, l: Row) => sum + Number(l.comment_count), 0));
  assert.ok(rows.length > 0);
  assert.ok(rows.every((c: Row) => lines.some((l: Row) => l.id === c.po_line_id)));
  assert.deepEqual(Object.keys(rows[0]).sort(), ['body', 'created_at', 'full_name', 'id', 'parent_id', 'po_line_id', 'user_id']);
  assert.equal((await api('GET', `/pos/${po.id}/comments`, b2)).status, 404);
  assert.equal((await api('GET', `/pos/${po.id}/comments`, kho)).status, 403);
});

// --- BOM Coordinator ------------------------------------------------------------------
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function upload(cookie: string | null, poId: number, body: Buffer | string, type = 'image/png'): Promise<{ status: number; data: any }> {
  const res = await fetch(`${base}/pos/${poId}/bom/images`, {
    method: 'POST', headers: { 'Content-Type': type, ...(cookie ? { Cookie: cookie } : {}) }, body,
  });
  return { status: res.status, data: await res.json() };
}

test('BOM: lưu bàn làm việc, bản gửi sau cùng ghi đè bản đang có', async () => {
  const admin = await login('admin', 'admin123');
  const b1 = await login('buyer1', 'buyer123');
  const poId = (await api('GET', '/pos', b1)).data[0].id;

  const empty = (await api('GET', `/pos/${poId}/bom`, b1)).data;
  assert.equal(empty.state, null);
  assert.equal(empty.po.po_number, 'PO-0806');

  const save = (items: Row[]) => api('PUT', `/pos/${poId}/bom`, b1, { state: { items, images: [] } });
  const itemsNow = async () => (await api('GET', `/pos/${poId}/bom`, b1)).data.state.items.length;
  const first = await save([{ id: 'i1' }, { id: 'i2' }]);
  assert.equal(first.status, 200);
  assert.ok(first.data.updated_at);
  assert.equal(await itemsNow(), 2);
  assert.equal((await save([{ id: 'i1' }])).status, 200); // không còn chống ghi đè
  assert.equal(await itemsNow(), 1);

  // Hai lần lưu đầu tiên đến cùng lúc đều thành công
  const po = (await api('POST', '/pos', admin, { po_number: 'PO-SAVE' })).data;
  const both = await Promise.all([1, 2].map(() => api('PUT', `/pos/${po.id}/bom`, admin, { state: { images: [] } })));
  assert.deepEqual(both.map((r) => r.status), [200, 200]);
});

test('BOM: phân quyền theo PO (chưa đăng nhập 401, kho 403, người mua khác 404)', async () => {
  const admin = await login('admin', 'admin123');
  const b1 = await login('buyer1', 'buyer123');
  const b2 = await login('buyer2', 'buyer123');
  const kho = await login('kho1', 'kho123');
  const poId = (await api('GET', '/pos', b1)).data[0].id;

  assert.equal((await api('GET', `/pos/${poId}/bom`)).status, 401);
  assert.equal((await api('GET', `/pos/${poId}/bom`, kho)).status, 403);
  assert.equal((await api('GET', `/pos/${poId}/bom`, b2)).status, 404); // PO không giao cho buyer2
  assert.equal((await api('PUT', `/pos/${poId}/bom`, b2, { state: {} })).status, 404);
  assert.equal((await upload(b2, poId, PNG)).status, 404);
  assert.equal((await api('GET', `/pos/${poId}/bom`, admin)).status, 200);
  assert.equal((await api('GET', '/pos/abc/bom', admin)).status, 404);
});

test('BOM: tải ảnh, chỉ nhận ảnh thật, người ngoài không xem được, ảnh bị bỏ khỏi state thì bị xóa', async () => {
  const b1 = await login('buyer1', 'buyer123');
  const b2 = await login('buyer2', 'buyer123');
  const poId = (await api('GET', '/pos', b1)).data[0].id;

  const up = await upload(b1, poId, PNG);
  assert.equal(up.status, 201);
  assert.match(up.data.url, new RegExp(`^/api/pos/${poId}/bom/images/\\d+$`));

  const img = await fetch(`http://localhost:${API_PORT}${up.data.url}`, { headers: { Cookie: b1 } });
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
  assert.equal(img.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(Buffer.from(await img.arrayBuffer()), PNG);
  assert.equal((await fetch(`http://localhost:${API_PORT}${up.data.url}`, { headers: { Cookie: b2 } })).status, 404);
  assert.equal((await fetch(`http://localhost:${API_PORT}${up.data.url}`)).status, 401);

  // Không phải ảnh / SVG (có thể chứa script) / thiếu nội dung → từ chối
  assert.equal((await upload(b1, poId, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'), 'image/svg+xml')).status, 400);
  assert.equal((await upload(b1, poId, Buffer.from('not an image at all, just text'), 'image/png')).status, 400);
  assert.equal((await upload(b1, poId, Buffer.alloc(0))).status, 400);

  // State còn tham chiếu thì giữ ảnh; bỏ tham chiếu thì xóa (ảnh đủ cũ) cả dòng lẫn tệp
  await db.prisma.$executeRawUnsafe("UPDATE bom_images SET created_at = now() - interval '1 hour' WHERE po_id = $1", poId);
  const kept = await api('PUT', `/pos/${poId}/bom`, b1, { state: { images: [{ id: 'im1', src: up.data.url }] } });
  assert.equal(kept.status, 200);
  assert.equal((await fetch(`http://localhost:${API_PORT}${up.data.url}`, { headers: { Cookie: b1 } })).status, 200);
  const files = () => fs.readdirSync(path.join(uploadDir, 'bom')).length;
  const before = files();
  await api('PUT', `/pos/${poId}/bom`, b1, { state: { images: [] } });
  assert.equal((await fetch(`http://localhost:${API_PORT}${up.data.url}`, { headers: { Cookie: b1 } })).status, 404);
  assert.equal(files(), before - 1);
});

test('BOM: PO đã đóng thì chỉ xem, không lưu được', async () => {
  const admin = await login('admin', 'admin123');
  const po = (await api('POST', '/pos', admin, { po_number: 'PO-CLOSED' })).data;
  assert.equal((await api('PATCH', `/pos/${po.id}`, admin, { status: 'closed' })).status, 200);
  assert.equal((await api('GET', `/pos/${po.id}/bom`, admin)).data.po.closed, true);
  assert.equal((await api('PUT', `/pos/${po.id}/bom`, admin, { state: {} })).status, 400);
  assert.equal((await upload(admin, po.id, PNG)).status, 400);
});

// --- Sinh dòng vật tư từ BOM -----------------------------------------------------------
test('sinh dòng vật tư: thiếu tên danh mục thì không tạo gì; sinh xong BOM vẫn sửa được', async () => {
  const admin = await login('admin', 'admin123');
  const po = (await api('POST', '/pos', admin, { po_number: 'PO-GEN' })).data;
  const gen = (body: Row = {}) => api('POST', `/pos/${po.id}/bom/generate-lines`, admin, body);
  const linesOf = async () => (await api('GET', `/pos/${po.id}/lines`, admin)).data;

  // Chưa có dấu nào
  let r = await gen();
  assert.equal(r.status, 422);
  assert.deepEqual(r.data.issues, [{ code: 'no_markers' }]);

  const state = {
    cell: 100,
    cats: [
      { id: 'c1', names: { vi: 'Sản phẩm', zh: '产品' } },
      { id: 'cx', names: { vi: 'Danh mục riêng', zh: ' ' } },
      { id: 'cy', names: { vi: '', zh: '' } }, // không có dấu → không bắt buộc tên
    ],
    images: [{ id: 'im1', src: '', ox: 0, oy: 0, w: 1000, h: 1000 }],
    items: [
      { id: 'a', no: 1, catId: 'c1', imgId: 'im1', x: 0.05, y: 0.05, data: {} },
      { id: 'b', no: 2, catId: 'cx', imgId: 'im1', x: 0.35, y: 0.25, data: { name: 'Ốc', spec: 'M3', mat: 'Thép' } },
    ],
  };
  const save = () => api('PUT', `/pos/${po.id}/bom`, admin, { state });
  assert.equal((await save()).status, 200);

  r = await gen();
  assert.equal(r.status, 422);
  assert.deepEqual(r.data.issues, [{ code: 'category_names', category: 2, names: { vi: 'Danh mục riêng', zh: ' ' } }]);
  assert.equal((await linesOf()).length, 0);
  assert.equal((await api('GET', `/pos/${po.id}/bom`, admin)).data.generated_at, null);

  state.cats[1].names.zh = '自定义';
  assert.equal((await save()).status, 200);

  // Chạy thử không ghi gì
  r = await gen({ dry_run: true });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data, { created: 2, updated: 0, renamed: 0, removed: [] });
  assert.equal((await linesOf()).length, 0);

  // Người ngoài phạm vi và kho không sinh được
  const b2 = await login('buyer2', 'buyer123');
  const kho = await login('kho1', 'kho123');
  assert.equal((await api('POST', `/pos/${po.id}/bom/generate-lines`, b2, {})).status, 404);
  assert.equal((await api('POST', `/pos/${po.id}/bom/generate-lines`, kho, {})).status, 403);

  r = await gen();
  assert.equal(r.status, 201);
  assert.equal(r.data.created, 2);
  assert.ok(r.data.generated_at);

  const [l1, l2] = await linesOf();
  assert.equal(l1.line_code, 'PO-GEN-1-01-A01');
  assert.equal(l2.line_code, 'PO-GEN-2-02-D03');
  assert.equal(l1.material_code, l1.line_code);
  assert.equal(l1.material_name, 'Vật tư 1 / 物料 1');
  assert.deepEqual([l2.material_name, l2.material_spec, l2.material_grade], ['Ốc', 'M3', 'Thép']);
  assert.equal(l2.category_key, 'cx');
  assert.deepEqual(l2.category_names, { vi: 'Danh mục riêng', zh: '自定义' });
  assert.equal(l2.bom_item_id, 'b');
  assert.equal(l2.status, 'pending');

  // Không khóa: vẫn lưu, tải ảnh được; sinh lại khi BOM không đổi thì không có gì thay đổi
  assert.ok((await api('GET', `/pos/${po.id}/bom`, admin)).data.generated_at);
  assert.equal((await save()).status, 200);
  assert.equal((await upload(admin, po.id, PNG)).status, 201);
  r = await gen();
  assert.equal(r.status, 201);
  assert.deepEqual([r.data.created, r.data.updated, r.data.removed], [0, 0, []]);
  assert.equal((await linesOf()).length, 2);

  // Sửa thông tin vật tư ở dòng sinh từ BOM
  r = await api('PATCH', `/lines/${l1.id}`, admin, { material_name: 'Vỏ hộp', material_spec: 'B5', material_grade: '' });
  assert.equal(r.status, 200);
  const edited = (await linesOf())[0];
  assert.deepEqual([edited.material_name, edited.material_spec, edited.material_grade], ['Vỏ hộp', 'B5', null]);
  // Đồng bộ hai chiều: marker trên BOM nhận lại tên, quy cách, chất liệu; cập nhật dòng sau đó không ghi đè
  const back = (await api('GET', `/pos/${po.id}/bom`, admin)).data.state.items.find((i: Row) => i.id === 'a');
  assert.deepEqual([back.data.name, back.data.spec, back.data.mat], ['Vỏ hộp', 'B5', '']);
  r = await gen();
  assert.equal(r.data.updated, 0);
  assert.equal((await linesOf())[0].material_name, 'Vỏ hộp');
  assert.equal((await api('PATCH', `/lines/${l1.id}`, admin, { material_name: '  ' })).status, 400);
  // Dòng không sinh từ BOM dùng vật tư chung nên không sửa ở đây
  const po1 = (await api('GET', '/pos', admin)).data.find((p: Row) => p.po_number === 'PO-0806');
  const old = (await api('GET', `/pos/${po1.id}/lines`, admin)).data[0];
  assert.equal((await api('PATCH', `/lines/${old.id}`, admin, { material_name: 'x' })).status, 400);
  // Thêm dòng thủ công đã bỏ
  assert.equal((await api('POST', `/pos/${po.id}/lines`, admin, { material_id: l1.material_id })).status, 404);
});

test('cập nhật dòng theo BOM: đổi mã có lịch sử, xóa dòng chưa dùng, chặn xóa dòng đã có hàng, đổi chỗ hai mã', async () => {
  const admin = await login('admin', 'admin123');
  const po = (await api('POST', '/pos', admin, { po_number: 'PO-SYNC' })).data;
  const gen = (body: Row = {}) => api('POST', `/pos/${po.id}/bom/generate-lines`, admin, body);
  const linesOf = async () => (await api('GET', `/pos/${po.id}/lines`, admin)).data as Row[];
  const byItem = async (id: string) => (await linesOf()).find((l) => l.bom_item_id === id);
  const state = {
    cell: 100,
    cats: [{ id: 'c1', names: { vi: 'Khung', zh: '框架' } }, { id: 'c2', names: { vi: 'Ốc', zh: '螺丝' } }],
    images: [{ id: 'im1', src: '', ox: 0, oy: 0, w: 1000, h: 1000 }],
    items: [
      { id: 'a', no: 1, catId: 'c1', imgId: 'im1', x: 0.05, y: 0.05, data: { name: 'Tấm A' } },
      { id: 'b', no: 2, catId: 'c1', imgId: 'im1', x: 0.15, y: 0.05, data: {} },
      { id: 'c', no: 3, catId: 'c2', imgId: 'im1', x: 0.25, y: 0.05, data: {} },
    ],
  };
  const save = async () => assert.equal((await api('PUT', `/pos/${po.id}/bom`, admin, { state })).status, 200);
  await save();
  assert.equal((await gen()).status, 201);
  assert.deepEqual((await linesOf()).map((l) => l.line_code), ['PO-SYNC-1-01-A01', 'PO-SYNC-1-02-B01', 'PO-SYNC-2-03-C01']);

  // Dòng của b có bình luận (vẫn xóa được); dòng của c đã nhập kho (không xóa được)
  const lb = (await byItem('b'))!;
  const root = (await api('POST', `/lines/${lb.id}/comments`, admin, { body: 'Hỏi' })).data;
  await api('POST', `/lines/${lb.id}/comments`, admin, { body: 'Đáp', parent_id: root.id });
  const lc = (await byItem('c'))!;
  const loc = (await api('GET', '/catalog/locations', admin)).data[0].id;
  assert.equal((await api('POST', '/stock/inbound', admin, { position: 'A', po_line_id: lc.id, location_id: loc, qty: 1 })).status, 201);

  // Di chuyển a sang cột D, xóa b, thêm d
  state.items[0].x = 0.35;
  state.items.splice(1, 1);
  state.items.push({ id: 'd', no: 4, catId: 'c2', imgId: 'im1', x: 0.45, y: 0.05, data: {} });
  await save();
  let r = await gen({ dry_run: true });
  assert.deepEqual(r.data, { created: 1, updated: 1, renamed: 1, removed: ['PO-SYNC-1-02-B01'] });
  assert.equal((await linesOf()).length, 3); // chạy thử không ghi gì
  r = await gen();
  assert.equal(r.status, 201);
  const la = (await byItem('a'))!;
  assert.equal(la.line_code, 'PO-SYNC-1-01-D01');
  assert.equal(la.material_code, 'PO-SYNC-1-01-D01');
  assert.match(la.code_change_log, /^PO-SYNC-1-01-A01 → PO-SYNC-1-01-D01 \(\d\d\/\d\d\/\d{4}\)$/);
  assert.equal(await byItem('b'), undefined);
  assert.ok(await byItem('d'));
  assert.equal((await api('GET', `/lines/${lb.id}/comments`, admin)).status, 404);

  // Xóa c (đã có hàng): báo lỗi, không làm gì
  state.items = state.items.filter((i) => i.id !== 'c');
  await save();
  r = await gen();
  assert.equal(r.status, 422);
  assert.deepEqual(r.data.issues, [{ code: 'line_in_use', value: 'PO-SYNC-2-03-C01' }]);
  assert.ok(await byItem('c'));

  // Trả c lại rồi cho a và d đổi chỗ (đổi mã cho nhau qua mã tạm, không vướng mã trùng)
  state.items.push({ id: 'c', no: 3, catId: 'c2', imgId: 'im1', x: 0.25, y: 0.05, data: {} });
  const [a, d] = [state.items.find((i) => i.id === 'a')!, state.items.find((i) => i.id === 'd')!];
  [a.catId, a.no, d.catId, d.no] = ['c2', 4, 'c1', 1];
  [a.x, d.x] = [d.x, a.x];
  await save();
  r = await gen();
  assert.equal(r.status, 201);
  assert.equal(r.data.renamed, 2);
  assert.equal((await byItem('d'))!.line_code, 'PO-SYNC-1-01-D01');
  assert.equal((await byItem('a'))!.line_code, 'PO-SYNC-2-04-E01');
  assert.equal((await byItem('a'))!.code_change_log.split('\n').length, 2);
});

test('lỗi trả kèm mã; mọi mã đều có câu hiển thị ở giao diện', async () => {
  const { ERRORS } = await import('../src/errors.js');
  const ui = fs.readFileSync(path.join(import.meta.dirname, '../../frontend/src/errors.ts'), 'utf8');
  assert.deepEqual(Object.keys(ERRORS).filter((code) => !new RegExp(`\\n  ${code}: msg\\(`).test(ui)), []);

  assert.equal((await api('POST', '/auth/login', null, { username: 'admin', password: 'sai' })).data.code, 'login_failed');
  const admin = await login('admin', 'admin123');
  const short = await api('POST', '/users', admin, { full_name: 'x', username: 'ngan', password: '1', role: 'warehouse' });
  assert.deepEqual([short.status, short.data.code], [400, 'password_short']);
  assert.equal((await api('GET', '/khong-co', admin)).data.code, 'not_found');
  const missing = await api('GET', '/stock/material?code=KHONG-CO', admin);
  assert.deepEqual([missing.data.code, missing.data.params], ['material_code_not_found', { code: 'KHONG-CO' }]);
  // JSON hỏng: không gửi thông điệp gốc của máy chủ ra ngoài
  const broken = await fetch(base + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' });
  assert.deepEqual(await broken.json(), { error: 'Dữ liệu không hợp lệ', code: 'invalid_input' });
  // Lưu nhiều dòng: giữ mã lỗi của dòng, kèm mã dòng
  const po = (await api('GET', '/pos', admin)).data.find((p: Row) => p.po_number === 'PO-0806');
  const line = (await api('GET', `/pos/${po.id}/lines`, admin)).data[0];
  const rejected = await api('PATCH', `/pos/${po.id}/lines`, admin, { changes: [{ id: line.id, material_name: 'x' }] });
  assert.deepEqual([rejected.data.code, rejected.data.params.line], ['material_not_from_bom', line.line_code]);
});

/** Mở luồng sự kiện như trình duyệt; `next` chờ sự kiện đầu tiên khớp điều kiện, `seen` là mọi sự kiện đã nhận. */
async function listenEvents(cookie: string) {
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

test('sự kiện đẩy (SSE): chỉ người được phép nhận; bình luận, thông báo, BOM lưu và BOM đổi từ dòng PO', async () => {
  assert.equal((await api('GET', '/events')).status, 401);
  const admin = await login('admin', 'admin123');
  const b1 = await login('buyer1', 'buyer123');
  const b2 = await login('buyer2', 'buyer123');
  const kho = await login('kho1', 'kho123');
  const po = (await api('POST', '/pos', b1, { po_number: 'PO-SSE' })).data; // buyer1 tự tạo nên được giao
  const state = {
    cell: 100,
    cats: [{ id: 'c1', names: { vi: 'Khung', zh: '框架' } }],
    images: [{ id: 'im1', src: '', ox: 0, oy: 0, w: 1000, h: 1000 }],
    items: [{ id: 'a', no: 1, catId: 'c1', imgId: 'im1', x: 0.05, y: 0.05, data: { name: 'Tấm A' } }],
  };
  const streams = await Promise.all([admin, b1, b2, kho].map(listenEvents));
  const [sAdmin, sB1, sB2, sKho] = streams;
  try {
    const saved = await fetch(`${base}/pos/${po.id}/bom`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json', Cookie: b1, 'X-Client-Id': 'tab-1' }, body: JSON.stringify({ state }),
    });
    assert.equal(saved.status, 200);
    const savedAt = ((await saved.json()) as Row).updated_at;
    assert.deepEqual(await sAdmin.next((e) => e.type === 'bom'), { type: 'bom', po: po.id, origin: 'tab-1' });
    assert.equal((await api('GET', `/pos/${po.id}/bom/updated-at`, b1)).data.updated_at, savedAt);
    assert.equal((await api('GET', `/pos/${po.id}/bom/updated-at`, b2)).status, 404);

    // Sửa tên vật tư ở dòng PO ghi ngược vào BOM: báo và đổi mốc lưu
    assert.equal((await api('POST', `/pos/${po.id}/bom/generate-lines`, admin, {})).status, 201);
    const line = (await api('GET', `/pos/${po.id}/lines`, admin)).data[0];
    assert.equal((await api('PATCH', `/lines/${line.id}`, admin, { material_name: 'Tấm B' })).status, 200);
    await sB1.next((e) => e.type === 'bom' && e.origin === null);
    assert.notEqual((await api('GET', `/pos/${po.id}/bom/updated-at`, b1)).data.updated_at, savedAt);

    assert.equal((await api('POST', `/lines/${line.id}/comments`, admin, { body: 'Xem giúp' })).status, 201);
    assert.deepEqual(await sB1.next((e) => e.type === 'comments'), { type: 'comments', po: po.id, line: line.id });
    await sB1.next((e) => e.type === 'notifications');

    // Người không được giao và kho không nhận gì (chờ thêm một nhịp cho chắc)
    await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual(sB2.seen, []);
    assert.deepEqual(sKho.seen, []);

    // Đánh dấu đã đọc: chỉ các thẻ của chính người đó được báo
    const before = sAdmin.seen.length;
    await api('POST', '/notifications/read', b2, {});
    await sB2.next((e) => e.type === 'notifications');
    assert.equal(sAdmin.seen.length, before);
  } finally {
    streams.forEach((s) => s.close());
  }
});

test('danh sách chia trang (limit, offset, X-Has-More); thống kê PO tính trên toàn bộ PO khớp bộ lọc', async () => {
  const admin = await login('admin', 'admin123');
  const page = (url: string) => fetch(base + url, { headers: { Cookie: admin } });
  const all = (await api('GET', '/pos', admin)).data;
  assert.ok(all.length >= 2);
  const first = await page('/pos?limit=1');
  assert.equal(first.headers.get('X-Has-More'), '1');
  const page1 = (await first.json()) as Row[];
  assert.deepEqual(page1.map((p: Row) => p.id), [all[0].id]);
  assert.deepEqual((await api('GET', '/pos?limit=1&offset=1', admin)).data.map((p: Row) => p.id), [all[1].id]);
  assert.equal((await page(`/pos?limit=${all.length}`)).headers.get('X-Has-More'), '0');
  // Không gửi limit thì trả như cũ (tối đa 500), không ảnh hưởng nơi gọi cũ
  assert.equal((await page('/pos')).headers.get('X-Has-More'), '0');

  // Thống kê khớp với cộng tay trên toàn bộ danh sách
  const stats = (await api('GET', '/pos/stats', admin)).data;
  const sum = (k: string) => all.reduce((n: number, p: Row) => n + Number(p[k]), 0);
  assert.equal(stats.po_count, all.length);
  assert.equal(stats.open_count, all.filter((p: Row) => p.status === 'open').length);
  assert.equal(stats.unassigned_count, all.filter((p: Row) => !p.assignees.length).length);
  assert.equal(stats.line_count, sum('line_count'));
  assert.equal(stats.delivered_count, sum('delivered_count'));
  assert.equal(stats.overdue_count, sum('overdue_count'));
  const closed = (await api('GET', '/pos/stats?status=closed', admin)).data;
  assert.equal(closed.po_count, all.filter((p: Row) => p.status === 'closed').length);
  // Người mua hàng chỉ được tính PO được giao
  const b1 = await login('buyer1', 'buyer123');
  assert.equal((await api('GET', '/pos/stats', b1)).data.po_count, (await api('GET', '/pos', b1)).data.length);

  // Các danh sách khác cũng chia trang
  for (const url of ['/stock/transactions?limit=1', '/catalog/materials?limit=1', '/stock/balances?limit=1', '/documents?limit=1', '/stock/receivable-lines?limit=1']) {
    const r = await page(url);
    assert.equal(r.status, 200, url);
    assert.ok(((await r.json()) as Row[]).length <= 1, url);
    assert.match(r.headers.get('X-Has-More') ?? '', /^[01]$/, url);
  }
  // Lọc tồn thấp, hết hàng trên máy chủ: đặt ngưỡng rất cao cho một vật tư để chắc chắn có dòng tồn thấp, xong trả lại
  const mat = (await api('GET', '/catalog/materials', admin)).data[0];
  assert.equal((await api('PUT', `/stock/rules/${mat.id}`, admin, { min_qty: 1e9 })).status, 200);
  const low = (await api('GET', '/stock/balances?level=low', admin)).data;
  assert.ok(low.some((b: Row) => b.material_id === mat.id));
  assert.ok(low.every((b: Row) => b.is_low));
  await api('PUT', `/stock/rules/${mat.id}`, admin, { min_qty: mat.min_qty });
  assert.ok((await api('GET', '/stock/balances?level=empty', admin)).data.every((b: Row) => b.is_empty));
  const txns = (await api('GET', '/stock/transactions', admin)).data;
  if (txns.length >= 2) {
    assert.deepEqual((await api('GET', '/stock/transactions?limit=1&offset=1', admin)).data.map((t: Row) => t.id), [txns[1].id]);
  }
});
