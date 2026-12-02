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

  assert.equal(
    (await api('POST', '/stock/outbound', kho, { material_id: rec.material_id, location_id: loc, position: 'A', qty: 101 })).status,
    400,
  );
  assert.equal(
    (await api('POST', '/stock/outbound', kho, { material_id: rec.material_id, location_id: loc, position: 'A', qty: 30 })).status,
    201,
  );
  assert.equal((await api('GET', '/stock/balances?q=TH395-1', kho)).data[0].qty, 70);

  // Kiểm kê chỉ Admin; ghi giao dịch adjustment bằng chênh lệch
  assert.equal(
    (await api('POST', '/stock/stocktake', kho, { material_id: rec.material_id, location_id: loc, position: 'A', counted_qty: 65 })).status,
    403,
  );
  const st = await api('POST', '/stock/stocktake', admin, {
    material_id: rec.material_id,
    location_id: loc,
    position: 'A',
    counted_qty: 65,
  });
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
  assert.deepEqual(
    lines.map((l: Row) => l.line_code),
    ['PO-0806-5-16-X04'],
  );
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

/** Một PO mới có một dòng sinh từ BOM, số lượng hợp đồng `qty`: dòng riêng cho test, không đụng dữ liệu mẫu. */
async function freshLine(admin: string, poNumber: string, qty: number) {
  const po = (await api('POST', '/pos', admin, { po_number: poNumber })).data;
  const state = {
    cell: 100,
    cats: [{ id: 'c1', names: { vi: 'Sản phẩm', zh: '产品' } }],
    images: [{ id: 'im1', src: '', ox: 0, oy: 0, w: 1000, h: 1000 }],
    items: [{ id: 'a', no: 1, catId: 'c1', imgId: 'im1', x: 0.05, y: 0.05, data: { name: 'Vật tư ' + poNumber } }],
  };
  assert.equal((await api('PUT', `/pos/${po.id}/bom`, admin, { state })).status, 200);
  assert.equal((await api('POST', `/pos/${po.id}/bom/generate-lines`, admin, {})).status, 201);
  const line = (await api('GET', `/pos/${po.id}/lines`, admin)).data[0];
  assert.equal((await api('PATCH', `/lines/${line.id}`, admin, { contract_qty: qty })).status, 200);
  return line as Row;
}

test('tồn thấp: chỉ báo khi tồn vừa tụt xuống ngưỡng, xuất tiếp dưới ngưỡng không báo lại', async () => {
  const admin = await loginAs.admin();
  const kho = await loginAs.kho();
  const loc = (await api('GET', '/catalog/locations', kho)).data[0].id;
  const line = await freshLine(admin, 'PO-LOW', 10);
  assert.equal((await api('POST', '/stock/inbound', kho, { position: 'L', po_line_id: line.id, location_id: loc, qty: 10 })).status, 201);
  assert.equal((await api('PUT', `/stock/rules/${line.material_id}`, admin, { min_qty: 5 })).status, 200);
  const alerts = async () =>
    ((await api('GET', '/notifications?group=stock&limit=1000', kho)).data.items as Row[]).filter((n) =>
      n.body.startsWith(`Tồn thấp: ${line.material_code} `),
    ).length;
  const out = (qty: number) => api('POST', '/stock/outbound', kho, { material_id: line.material_id, location_id: loc, position: 'L', qty });

  assert.equal((await out(4)).status, 201); // còn 6 > 5
  assert.equal(await alerts(), 0);
  assert.equal((await out(2)).status, 201); // còn 4: vừa chạm ngưỡng
  assert.equal(await alerts(), 1);
  assert.equal((await out(1)).status, 201); // còn 3: vẫn dưới ngưỡng, không báo lại
  assert.equal(await alerts(), 1);
  // Kiểm kê tăng lên trên ngưỡng rồi xuất xuống lại: báo lần nữa
  assert.equal(
    (await api('POST', '/stock/stocktake', admin, { material_id: line.material_id, location_id: loc, position: 'L', counted_qty: 9 }))
      .status,
    201,
  );
  assert.equal(await alerts(), 1);
  assert.equal((await out(5)).status, 201);
  assert.equal(await alerts(), 2);
});

test('số lẻ: nhập 0.1 + 0.2 thì xuất được đúng 0.3; bảng tồn cộng dồn luôn khớp sổ kho', async () => {
  const admin = await loginAs.admin();
  const kho = await loginAs.kho();
  const loc = (await api('GET', '/catalog/locations', kho)).data[0].id;
  const line = await freshLine(admin, 'PO-DEC', 1);
  for (const qty of [0.1, 0.2]) {
    assert.equal((await api('POST', '/stock/inbound', kho, { position: 'D', po_line_id: line.id, location_id: loc, qty })).status, 201);
  }
  const out = (qty: number) => api('POST', '/stock/outbound', kho, { material_id: line.material_id, location_id: loc, position: 'D', qty });
  const short = await out(0.30001);
  assert.deepEqual([short.status, short.data.code, short.data.params.have], [400, 'stock_short', 0.3]);
  assert.equal((await out(0.3)).status, 201);

  // stock_balances (trigger cộng dồn) và tổng của sổ kho trùng nhau ở mọi chỗ
  const diff = await db.prisma.$queryRaw<Row[]>`
    SELECT count(*)::int AS n FROM (
      SELECT material_id, location_id, COALESCE(position, '') AS k, SUM(qty_delta) AS q FROM stock_transactions GROUP BY 1, 2, 3
      EXCEPT SELECT material_id, location_id, position_key, qty FROM stock_balances
    ) x`;
  assert.equal(diff[0].n, 0);
  // Vị trí rỗng không được ghi vào sổ (khóa của bảng tồn coi null và '' là một)
  await assert.rejects(
    db.prisma.$executeRaw`INSERT INTO stock_transactions (material_id, location_id, type, qty_delta, position, user_id)
      VALUES (${line.material_id}, ${loc}, 'adjustment', 1, '', 1)`,
    /stock_transactions_position_check/,
  );
});
