// Đăng nhập, phiên, phạm vi PO của người mua hàng và kho.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { api, login, loginAs, type Row } from '../helpers.js';

test('đăng nhập sai bị từ chối, đúng thì có phiên', async () => {
  assert.equal((await api('POST', '/auth/login', null, { username: 'admin', password: 'sai' })).status, 401);
  assert.ok(await loginAs.admin());
  assert.equal((await api('GET', '/pos')).status, 401);
  assert.equal((await api('GET', '/pos', 'triho.sid=gia-mao')).status, 401); // cookie không có thật
});

test('tên đăng nhập được bỏ khoảng trắng ở hai đầu, mật khẩu thì không', async () => {
  const signIn = async (username: string, password: string) => (await api('POST', '/auth/login', null, { username, password })).status;
  assert.equal(await signIn('  admin ', 'admin123'), 200);
  assert.equal(await signIn('admin', ' admin123 '), 401);
  // Tạo tài khoản cũng bỏ khoảng trắng, nên không lập được tên chỉ khác ở khoảng trắng
  const admin = await loginAs.admin();
  const r = await api('POST', '/users', admin, { full_name: 'Trùng tên', username: ' kho1 ', password: 'kho12345', role: 'warehouse' });
  assert.equal(r.data.code, 'username_taken');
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
  const admin = await loginAs.admin();
  const users = (await api('GET', '/users', admin)).data;
  const kho = users.find((u: Row) => u.username === 'kho1');

  const khoSession = await loginAs.kho();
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
  const admin = await loginAs.admin();
  const b1 = await loginAs.buyer1();
  const b2 = await loginAs.buyer2();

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
  const kho = await loginAs.kho();
  assert.equal((await api('GET', '/pos', kho)).status, 403);
  const rec = (await api('GET', '/stock/receivable-lines', kho)).data;
  assert.ok(rec.length >= 3);
  assert.equal('unit_price' in rec[0], false);
  assert.equal('supplier_name' in rec[0], false);
  assert.equal((await api('GET', '/users', kho)).status, 403);
});
