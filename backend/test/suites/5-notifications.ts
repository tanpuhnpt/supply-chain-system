// Vị trí cụ thể, ngưỡng tồn, thông báo, Gantt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { api, loginAs, db, type Row } from '../helpers.js';

test('vị trí cụ thể: đếm tồn riêng từng chỗ; nhập, xuất, kiểm kê đều ghi đúng chỗ', async () => {
  const admin = await loginAs.admin();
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
  const admin = await loginAs.admin();
  const material = (await api('POST', '/catalog/materials', admin, { code: 'VT-MIN-1', name: 'Vật tư ngưỡng' })).data;
  const rows = async () => (await api('GET', '/stock/balances?q=VT-MIN-1', admin)).data;
  assert.equal((await rows()).length, 0);
  await api('PUT', `/stock/rules/${material.id}`, admin, { min_qty: 4 });
  const [row] = await rows();
  assert.deepEqual([row.location_id, row.qty, row.min_qty, row.is_low], [null, 0, 4, true]);
  assert.equal((await api('GET', '/catalog/materials?q=VT-MIN-1', admin)).data[0].min_qty, 4);
  await api('PUT', `/stock/rules/${material.id}`, admin, { min_qty: null });
  assert.equal((await rows()).length, 0);

  // Danh sách gộp (?all=1) vẫn có vật tư chưa vào kho, không tính là hết hàng
  const [never] = (await api('GET', '/stock/balances?all=1&q=VT-MIN-1', admin)).data;
  assert.deepEqual([never.location_id, never.qty, never.is_empty], [null, 0, false]);
  assert.equal((await api('GET', '/stock/balances?all=1&level=empty&q=VT-MIN-1', admin)).data.length, 0);
  // Lọc "chưa trong kho"; vật tư trong kho không lẫn vào
  assert.equal((await api('GET', '/stock/balances?level=unstocked&q=VT-MIN-1', admin)).data.length, 1);
  assert.equal((await api('GET', '/stock/balances?level=unstocked&q=VT-POS-1', admin)).data.length, 0);
  // Chưa nhập kho theo PO thì không kiểm kê được
  assert.equal((await api('GET', '/stock/material?code=VT-MIN-1', admin)).data.received, false);
  assert.equal((await api('GET', '/catalog/materials?received=1&q=VT-MIN-1', admin)).data.length, 0);
  const location = (await api('GET', '/catalog/locations', admin)).data[0];
  const count = await api('POST', '/stock/stocktake', admin, { material_id: material.id, location_id: location.id, position: null, counted_qty: 5 });
  assert.equal(count.data.code, 'stocktake_not_received');
});

test('nhắc tên bằng @: chỉ người đang được phân công PO, mỗi người một thông báo', async () => {
  const admin = await loginAs.admin();
  const b1 = await loginAs.buyer1();
  const b2 = await loginAs.buyer2();
  const kho = await loginAs.kho();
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
  const admin = await loginAs.admin();
  const b1 = await loginAs.buyer1();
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
  const b1 = await loginAs.buyer1();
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
  const b1 = await loginAs.buyer1();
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
  const b1 = await loginAs.buyer1();
  const b2 = await loginAs.buyer2();
  const kho = await loginAs.kho();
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
