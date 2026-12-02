// Người dùng, dòng PO, thanh toán, Bảng tính.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { api, loginAs, type Row } from '../helpers.js';

test('quản lý người dùng: chỉ Admin, không tự khóa mình', async () => {
  const admin = await loginAs.admin();
  const b1 = await loginAs.buyer1();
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
  const b1 = await loginAs.buyer1();
  const po = (await api('GET', '/pos', b1)).data[0];
  let s = (await api('GET', `/pos/${po.id}/summary`, b1)).data;
  assert.equal(s.line_count, 3);
  assert.ok(s.total_amount > 0);
  assert.equal(s.due_warning_days, 7); // mặc định
  assert.ok(s.overdue_count >= 1); // X05 quá hạn (2025-12-29), X04 đã giao
  const lineOf = async (code: string) => (await api('GET', `/pos/${po.id}/lines`, b1)).data.find((l: Row) => l.line_code.endsWith(code));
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
  // Chỉ Admin đổi ngưỡng; người mua hàng được giao vẫn sửa được trường khác của PO
  assert.equal((await api('PATCH', `/pos/${po.id}`, b1, { due_warning_days: 3 })).status, 403);
  assert.equal((await api('GET', `/pos/${po.id}/summary`, b1)).data.due_warning_days, 7);
  assert.equal((await api('PATCH', `/pos/${po.id}`, b1, { note: po.note })).status, 200);
  // Ngưỡng 3 ngày: còn 5 ngày thì chưa cảnh báo; ngưỡng chỉ của PO này
  const admin = await loginAs.admin();
  const set = (body: Row) => api('PATCH', `/pos/${po.id}`, admin, body);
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
  const b1 = await loginAs.buyer1();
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
  const b1 = await loginAs.buyer1();
  const po = (await api('GET', '/pos', b1)).data[0];
  const line = (await api('GET', `/pos/${po.id}/lines`, b1)).data[0];
  const ok = await api('PATCH', `/lines/${line.id}`, b1, { contract_date: '2026-01-15' });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.contract_date, '2026-01-15');
  assert.equal((await api('PATCH', `/lines/${line.id}`, b1, { contract_date: '15/01/2026' })).status, 400);
});

test('thanh toán: tick hoặc bỏ tick từng bước tùy ý, không theo thứ tự', async () => {
  const b1 = await loginAs.buyer1();
  const po = (await api('GET', '/pos', b1)).data[0];
  const line = (await api('GET', `/pos/${po.id}/lines`, b1)).data.find(
    (l: Row) => !l.contract_done && !l.prepayment_done && !l.final_payment_done,
  );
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
  const b1 = await loginAs.buyer1();
  const po = (await api('GET', '/pos', b1)).data[0];
  const first = async () => (await api('GET', `/pos/${po.id}/lines`, b1)).data[0];
  const line = await first();
  assert.equal(line.is_confirmed, false);
  assert.equal(line.actual_done_at !== null, line.status === 'delivered'); // có ngày hoàn thành thực tế khi và chỉ khi đã giao đủ
  assert.ok(Array.isArray(line.stock_places));
  const set = (body: Row) => api('PATCH', `/lines/${line.id}`, b1, body);
  assert.equal(
    (
      await set({
        drawing_no: ' BV-01 ',
        qty_per_set: 2.5,
        price_compare_url: 'https://vd.example/gia',
        is_confirmed: true,
        note: 'Gấp',
        code_change_log: 'A-01 → A-02',
      })
    ).status,
    200,
  );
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
  const b1 = await loginAs.buyer1();
  const pos = (await api('GET', '/pos', b1)).data;
  const po = pos[0];
  const lines = async () => (await api('GET', `/pos/${po.id}/lines`, b1)).data as Row[];
  const [a, b] = await lines();
  assert.ok(a && b, 'cần hai dòng trong PO');
  const save = (changes: Row[]) => api('PATCH', `/pos/${po.id}/lines`, b1, { changes });

  const ok = await save([
    { id: a.id, note: 'Lô 1', is_confirmed: true },
    { id: b.id, drawing_no: 'BV-02', unit_price: 12.5 },
  ]);
  assert.equal(ok.status, 200);
  assert.equal(ok.data.updated, 2);
  const pair = await lines();
  let a1 = pair[0];
  const b1l = pair[1];
  assert.deepEqual([a1.note, a1.is_confirmed, b1l.drawing_no, b1l.unit_price], ['Lô 1', true, 'BV-02', 12.5]);

  // Dòng thứ hai sai: cả lượt bị từ chối, lỗi có mã dòng, dòng thứ nhất giữ giá trị cũ
  const rejected = await save([
    { id: a.id, note: 'Lô 2' },
    { id: b.id, price_compare_url: 'ftp://x' },
  ]);
  assert.equal(rejected.status, 400);
  assert.match(rejected.data.error, new RegExp(b.line_code));
  [a1] = await lines();
  assert.equal(a1.note, 'Lô 1');
  const half = await save([
    { id: a.id, note: 'Lô 2' },
    { id: b.id, status: 'delivered' },
  ]);
  assert.equal(half.status, 400);

  assert.equal(
    (
      await save([
        { id: a.id, note: 'x' },
        { id: a.id, note: 'y' },
      ])
    ).status,
    400,
  ); // trùng dòng
  assert.equal((await save([])).status, 400);
  // Dòng của PO khác không sửa qua PO này được
  const other = pos.find((p: Row) => p.id !== po.id);
  if (other) {
    const otherLine = (await api('GET', `/pos/${other.id}/lines`, b1)).data[0];
    if (otherLine) assert.equal((await save([{ id: otherLine.id, note: 'x' }])).status, 400);
  }
  // Người mua hàng không được giao PO thì không thấy PO (404)
  const b2 = await loginAs.buyer2();
  assert.equal((await api('PATCH', `/pos/${po.id}/lines`, b2, { changes: [{ id: a.id, note: 'x' }] })).status, 404);
  // Trả lại giá trị cũ cho các test sau
  assert.equal(
    (
      await save([
        { id: a.id, note: a.note, is_confirmed: a.is_confirmed },
        { id: b.id, drawing_no: b.drawing_no, unit_price: b.unit_price },
      ])
    ).status,
    200,
  );
});

test('nhà cung cấp trên dòng PO là chữ tự do: cắt khoảng trắng, bỏ trống thì gỡ', async () => {
  const b1 = await loginAs.buyer1();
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
  const admin = await loginAs.admin();
  const b1 = await loginAs.buyer1();
  const kho = await loginAs.kho();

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
