// Nhập, xuất kho, tồn và sổ giao dịch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { api, loginAs, db, type Row } from '../helpers.js';

test('nhập kho cập nhật tồn, số đã nhận và trạng thái; xuất kho không vượt tồn', async () => {
  const kho = await loginAs.kho();
  const admin = await loginAs.admin();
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
  const kho = await loginAs.kho();
  const admin = await loginAs.admin();
  const b2 = await loginAs.buyer2();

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
  const b2 = await loginAs.buyer2();
  const kho = await loginAs.kho();
  const loc = (await api('GET', '/catalog/locations', kho)).data[0].id;
  const rec = (await api('GET', '/stock/receivable-lines?q=X05', kho)).data[0];
  assert.equal((await api('POST', '/stock/inbound', b2, { position: 'A', po_line_id: rec.id, location_id: loc, qty: 1 })).status, 404);
  assert.equal((await api('GET', '/stock/receivable-lines', b2)).data.length, 0);
});

test('sổ giao dịch kho không sửa, không xóa được', async () => {
  await assert.rejects(db.prisma.$executeRawUnsafe('UPDATE stock_transactions SET qty_delta = 1'), /chỉ được thêm/);
  await assert.rejects(db.prisma.$executeRawUnsafe('DELETE FROM stock_transactions'), /chỉ được thêm/);
});
