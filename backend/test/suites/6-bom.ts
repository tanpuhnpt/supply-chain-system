// Bàn làm việc BOM và dòng vật tư sinh từ BOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { api, loginAs, db, uploadDir, PNG, upload, API_PORT, type Row } from '../helpers.js';

// --- BOM Coordinator ------------------------------------------------------------------
test('BOM: lưu bàn làm việc, bản gửi sau cùng ghi đè bản đang có', async () => {
  const admin = await loginAs.admin();
  const b1 = await loginAs.buyer1();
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
  const admin = await loginAs.admin();
  const b1 = await loginAs.buyer1();
  const b2 = await loginAs.buyer2();
  const kho = await loginAs.kho();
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
  const b1 = await loginAs.buyer1();
  const b2 = await loginAs.buyer2();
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
  const admin = await loginAs.admin();
  const po = (await api('POST', '/pos', admin, { po_number: 'PO-CLOSED' })).data;
  assert.equal((await api('PATCH', `/pos/${po.id}`, admin, { status: 'closed' })).status, 200);
  assert.equal((await api('GET', `/pos/${po.id}/bom`, admin)).data.po.closed, true);
  assert.equal((await api('PUT', `/pos/${po.id}/bom`, admin, { state: {} })).status, 400);
  assert.equal((await upload(admin, po.id, PNG)).status, 400);
});

// --- Sinh dòng vật tư từ BOM -----------------------------------------------------------
test('sinh dòng vật tư: thiếu tên danh mục thì không tạo gì; sinh xong BOM vẫn sửa được', async () => {
  const admin = await loginAs.admin();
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
  const b2 = await loginAs.buyer2();
  const kho = await loginAs.kho();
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
  const admin = await loginAs.admin();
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
