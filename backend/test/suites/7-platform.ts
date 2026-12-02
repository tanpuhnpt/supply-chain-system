// Mã lỗi, sự kiện đẩy (SSE), chia trang.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { api, loginAs, base, listenEvents, type Row } from '../helpers.js';

test('lỗi trả kèm mã; mọi mã đều có câu hiển thị ở giao diện', async () => {
  const { ERRORS } = await import('../../src/errors.js');
  const ui = fs.readFileSync(path.join(import.meta.dirname, '../../../frontend/src/errors.ts'), 'utf8');
  assert.deepEqual(
    Object.keys(ERRORS).filter((code) => !new RegExp(`\\n  ${code}: msg\\(`).test(ui)),
    [],
  );

  assert.equal((await api('POST', '/auth/login', null, { username: 'admin', password: 'sai' })).data.code, 'login_failed');
  const admin = await loginAs.admin();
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

test('sự kiện đẩy (SSE): chỉ người được phép nhận; bình luận, thông báo, BOM lưu, BOM đổi từ dòng PO, tiến độ làm mẫu', async () => {
  assert.equal((await api('GET', '/events')).status, 401);
  const admin = await loginAs.admin();
  const b1 = await loginAs.buyer1();
  const b2 = await loginAs.buyer2();
  const kho = await loginAs.kho();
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
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: b1, 'X-Client-Id': 'tab-1' },
      body: JSON.stringify({ state }),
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

    // Tiến độ làm mẫu: lưu giai đoạn báo cho người được giao PO
    assert.equal((await api('PATCH', `/lines/${line.id}`, admin, { status: 'prototyping' })).status, 200);
    assert.equal((await api('POST', `/lines/${line.id}/stages/trial_run/start`, admin, {})).status, 200);
    assert.deepEqual(await sB1.next((e) => e.type === 'stages'), { type: 'stages', po: po.id, line: line.id });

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
  const admin = await loginAs.admin();
  const page = (url: string) => fetch(base + url, { headers: { Cookie: admin } });
  const all = (await api('GET', '/pos', admin)).data;
  assert.ok(all.length >= 2);
  const first = await page('/pos?limit=1');
  assert.equal(first.headers.get('X-Has-More'), '1');
  const page1 = (await first.json()) as Row[];
  assert.deepEqual(
    page1.map((p: Row) => p.id),
    [all[0].id],
  );
  assert.deepEqual(
    (await api('GET', '/pos?limit=1&offset=1', admin)).data.map((p: Row) => p.id),
    [all[1].id],
  );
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
  const b1 = await loginAs.buyer1();
  assert.equal((await api('GET', '/pos/stats', b1)).data.po_count, (await api('GET', '/pos', b1)).data.length);

  // Các danh sách khác cũng chia trang
  for (const url of [
    '/stock/transactions?limit=1',
    '/catalog/materials?limit=1',
    '/stock/balances?limit=1',
    '/documents?limit=1',
    '/stock/receivable-lines?limit=1',
  ]) {
    const r = await page(url);
    assert.equal(r.status, 200, url);
    assert.ok(((await r.json()) as Row[]).length <= 1, url);
    assert.match(r.headers.get('X-Has-More') ?? '', /^[01]$/, url);
  }
  // Danh sách phân trang theo số trang: tổng số dòng khớp bộ lọc, không phụ thuộc trang đang lấy
  for (const url of [
    '/pos',
    '/stock/transactions',
    '/stock/transactions?type=inbound',
    '/catalog/materials',
    '/stock/balances',
    '/stock/balances?level=empty',
    '/documents',
  ]) {
    const sep = url.includes('?') ? '&' : '?';
    const whole = ((await (await page(`${url}${sep}limit=5000`)).json()) as Row[]).length;
    for (const query of ['limit=1', 'limit=1&offset=100000']) {
      assert.equal((await page(`${url}${sep}${query}`)).headers.get('X-Total-Count'), String(whole), url);
    }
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
    assert.deepEqual(
      (await api('GET', '/stock/transactions?limit=1&offset=1', admin)).data.map((t: Row) => t.id),
      [txns[1].id],
    );
  }
});
