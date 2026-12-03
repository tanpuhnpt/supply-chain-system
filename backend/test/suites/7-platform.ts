// Mã lỗi, sự kiện đẩy (SSE), chia trang.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { api, loginAs, base, listenEvents, upload, db, uploadDir, PNG, type Row } from '../helpers.js';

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
    const stage = { stage: 'trial_run', planned_start: null, planned_end: null, actual_start: '2026-01-05', actual_end: null };
    assert.equal((await api('PUT', `/lines/${line.id}/stages`, admin, { stages: [stage] })).status, 200);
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
  const openPos = all.filter((p: Row) => p.status === 'open');
  const openSum = (k: string) => openPos.reduce((n: number, p: Row) => n + Number(p[k]), 0);
  assert.equal(stats.open_count, openPos.length);
  assert.equal(stats.open_line_count, openSum('line_count'));
  assert.equal(stats.open_delivered_count, openSum('delivered_count'));
  assert.equal(stats.unassigned_count, all.filter((p: Row) => !p.assignees.length).length);
  assert.equal(stats.line_count, sum('line_count'));
  assert.equal(stats.overdue_count, sum('overdue_count'));
  const closed = (await api('GET', '/pos/stats?status=closed', admin)).data;
  assert.equal(closed.po_count, all.filter((p: Row) => p.status === 'closed').length);
  // Số liệu của PO đang mở không đổi theo bộ lọc
  for (const k of ['open_count', 'open_line_count', 'due_soon_count', 'stage_late_po_count']) assert.equal(closed[k], stats[k], k);
  // Người mua hàng được giao tự đóng và mở lại PO; PO đóng thì không còn được đếm
  const buyer = await loginAs.buyer1();
  const mine = (await api('GET', '/pos?status=open', buyer)).data[0];
  const openBefore = (await api('GET', '/pos/stats', buyer)).data.open_count;
  assert.equal((await api('PATCH', `/pos/${mine.id}`, buyer, { status: 'closed' })).status, 200);
  assert.equal((await api('GET', '/pos/stats', buyer)).data.open_count, openBefore - 1);
  assert.equal((await api('PATCH', `/pos/${mine.id}`, buyer, { status: 'open' })).status, 200);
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

test('tham số sai trả 404/400 chứ không 500; ngày không có thật bị từ chối; header bảo mật', async () => {
  const admin = await loginAs.admin();
  for (const url of ['/pos/abc', '/pos/0', '/pos/1.5/lines', '/documents/-1', '/lines/abc/comments']) {
    const r = await api('GET', url, admin);
    assert.deepEqual([r.status, r.data.code], [404, 'not_found'], url);
  }
  assert.equal((await api('PUT', '/stock/rules/abc', admin, { min_qty: 1 })).status, 404);
  for (const url of ['/pos/1/lines?status=foo', '/stock/transactions?type=foo', '/stock/balances?material_id=abc']) {
    const r = await api('GET', url, admin);
    assert.deepEqual([r.status, r.data.code], [400, 'invalid_input'], url);
  }
  assert.equal((await api('GET', '/stock/transactions?type=outbound', admin)).status, 200);

  // 2026-02-30 không có thật: trước đây bị lặng lẽ đổi thành 02/03
  const line = (await api('GET', `/pos/${(await api('GET', '/pos?q=PO-0806', admin)).data[0].id}/lines`, admin)).data[0];
  const bad = await api('PATCH', `/lines/${line.id}`, admin, { contract_date: '2026-02-30' });
  assert.deepEqual([bad.status, bad.data.code], [400, 'date_invalid']);
  assert.equal((await api('PATCH', `/lines/${line.id}`, admin, { contract_date: '2028-02-29' })).status, 200); // năm nhuận
  assert.equal((await api('PATCH', `/lines/${line.id}`, admin, { contract_date: line.contract_date })).status, 200);

  const res = await fetch(base + '/health');
  assert.equal(res.headers.get('x-powered-by'), null);
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.match(res.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);

  // Cấu hình chung đã bỏ
  assert.equal((await api('GET', '/settings', admin)).status, 404);
});

test('bình luận tối đa 5000 ký tự; đánh dấu đã đọc với danh sách rỗng không đụng gì; tên đăng nhập lạ báo như sai mật khẩu', async () => {
  const admin = await loginAs.admin();
  const b1 = await loginAs.buyer1();
  const line = (await api('GET', `/pos/${(await api('GET', '/pos?q=PO-0806', b1)).data[0].id}/lines`, b1)).data[0];
  const long = await api('POST', `/lines/${line.id}/comments`, b1, { body: 'x'.repeat(5001) });
  assert.deepEqual([long.status, long.data.code], [400, 'comment_too_long']);
  assert.equal((await api('POST', `/lines/${line.id}/comments`, b1, { body: 'x'.repeat(5000) })).status, 201);

  const unread = async () => (await api('GET', '/notifications', admin)).data.unread;
  const before = await unread();
  assert.ok(before > 0);
  assert.equal((await api('POST', '/notifications/read', admin, { ids: [] })).status, 200);
  assert.equal(await unread(), before);

  const ghost = await api('POST', '/auth/login', null, { username: 'khong-ton-tai', password: 'abcdef' });
  assert.deepEqual([ghost.status, ghost.data.code], [401, 'login_failed']);
});

test('dọn dẹp định kỳ: ảnh bản vẽ bỏ dở, ảnh phiếu không dùng, thông báo đã đọc quá hạn', async () => {
  const admin = await loginAs.admin();
  const { cleanBomImages, cleanDocumentImages, pruneOldRows, NOTIFICATION_KEEP_DAYS } = await import('../../src/maintenance.js');
  const po = (await api('POST', '/pos', admin, { po_number: 'PO-CLEAN' })).data;
  const kept = (await upload(admin, po.id, PNG)).data;
  const dropped = (await upload(admin, po.id, PNG)).data;
  const state = { cell: 100, cats: [], items: [], images: [{ id: 'im1', src: kept.url, ox: 0, oy: 0, w: 1, h: 1 }] };
  assert.equal((await api('PUT', `/pos/${po.id}/bom`, admin, { state })).status, 200);
  const fileOf = async (id: number) =>
    (await db.prisma.bomImage.findUnique({ where: { id }, select: { file_url: true } }))?.file_url ?? null;
  const droppedFile = path.join(uploadDir, (await fileOf(dropped.id))!);
  // Ảnh mới tải lên (chưa qua một ngày) thì chưa đụng tới
  await cleanBomImages();
  assert.ok(await fileOf(dropped.id));
  await db.prisma.$executeRaw`UPDATE bom_images SET created_at = now() - interval '2 days' WHERE po_id = ${po.id}`;
  await cleanBomImages();
  assert.equal(await fileOf(dropped.id), null);
  assert.equal(fs.existsSync(droppedFile), false);
  assert.ok(await fileOf(kept.id)); // ảnh còn trong bàn làm việc

  // Ảnh dòng phiếu không thuộc phiếu hay vật tư nào, cũ hơn một ngày
  const dir = path.join(uploadDir, 'documents', 'images');
  fs.mkdirSync(dir, { recursive: true });
  const orphan = path.join(dir, '00000000-0000-0000-0000-000000000000.jpg');
  fs.writeFileSync(orphan, 'x');
  const old = new Date(Date.now() - 2 * 86_400_000);
  fs.utimesSync(orphan, old, old);
  const used = (await db.prisma.documentLine.findFirst({ where: { image_url: { not: null } }, select: { image_url: true } }))?.image_url;
  await cleanDocumentImages();
  assert.equal(fs.existsSync(orphan), false);
  if (used) assert.ok(fs.existsSync(path.join(dir, used.split('/').pop()!)));

  // Thông báo đã đọc quá hạn bị xóa; chưa đọc thì giữ
  const me = (await api('GET', '/auth/me', admin)).data.id;
  const ago = new Date(Date.now() - (NOTIFICATION_KEEP_DAYS + 1) * 86_400_000);
  const [oldRead, oldUnread] = await Promise.all(
    [true, false].map((is_read) =>
      db.prisma.notification.create({ data: { user_id: me, type: 'comment', body: 'cũ', is_read, created_at: ago } }),
    ),
  );
  await pruneOldRows();
  assert.equal(await db.prisma.notification.findUnique({ where: { id: oldRead.id } }), null);
  assert.ok(await db.prisma.notification.findUnique({ where: { id: oldUnread.id } }));
});

test('ô tìm kiếm: % và _ là ký tự thường, không khớp mọi bản ghi', async () => {
  const admin = await loginAs.admin();
  const po = (await api('GET', '/pos?q=PO-0806', admin)).data[0];
  assert.ok(po);
  for (const q of ['%', '_', '%25', 'PO_0806', 'PO%0806', '\\']) {
    const enc = encodeURIComponent(q);
    const urls = [
      '/pos',
      `/pos/${po.id}/lines`,
      '/catalog/materials',
      '/stock/balances?all=1',
      '/stock/transactions',
      '/stock/receivable-lines',
      '/documents',
    ].map((u) => `${u}${u.includes('?') ? '&' : '?'}q=${enc}`);
    for (const url of urls) {
      const r = await api('GET', url, admin);
      assert.equal(r.status, 200, url);
      assert.equal(r.data.length, 0, `${url} khớp ${r.data.length} bản ghi`);
    }
    assert.equal((await api('GET', `/pos/stats?q=${enc}`, admin)).data.po_count, 0, q);
  }
  // Từ khóa bình thường vẫn tìm được, kể cả khi có dấu gạch ngang
  assert.ok((await api('GET', '/pos?q=po-08', admin)).data.length >= 1);
  assert.ok((await api('GET', `/pos/${po.id}/lines?q=th395`, admin)).data.length >= 1);
  assert.equal((await api('GET', '/pos/stats?q=PO-0806', admin)).data.po_count, 1);
});
