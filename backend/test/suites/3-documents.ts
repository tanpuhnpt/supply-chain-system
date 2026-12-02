// Bình luận và phiếu nhập, xuất.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { api, loginAs, base, db, uploadDir, type Row } from '../helpers.js';

test('trả lời bình luận: hai cấp, cùng dòng, có thông báo', async () => {
  const admin = await loginAs.admin();
  const b1 = await loginAs.buyer1();
  const b2 = await loginAs.buyer2();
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
    /hai cấp/,
  );
});

test('phiếu nhập sinh từ giao dịch kho, số phiếu tăng dần, PDF hợp lệ', async () => {
  const kho = await loginAs.kho();
  // Phiếu nhập chia thùng nguyên: bỏ các lần nhập số lẻ (test tồn kho nhập 0.1 và 0.2)
  const txns = ((await api('GET', '/stock/transactions?type=inbound', kho)).data as Row[]).filter((t) => Number.isInteger(t.qty_delta));
  const d1 = (
    await api('POST', '/documents', kho, {
      doc_type: 'inbound',
      partner_name: 'NCC A',
      from_transactions: [{ id: txns[0].id }],
    })
  ).data;
  const d2 = (
    await api('POST', '/documents', kho, {
      doc_type: 'inbound',
      partner_name: 'NCC A',
      from_transactions: [{ id: txns[1].id }],
    })
  ).data;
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
  const kho = await loginAs.kho();
  const raw = async (url: string, init: RequestInit = {}) => fetch(base + url, { ...init, headers: { Cookie: kho, ...init.headers } });
  const upload = (body: Buffer) =>
    raw('/documents/images', { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: new Uint8Array(body) });

  // Ảnh: chỉ nhận JPEG theo nội dung; JPEG 1×1 điểm ảnh
  const jpeg = Buffer.from(
    '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==',
    'base64',
  );
  assert.equal((await upload(Buffer.from('\x89PNG\r\n\x1a\n0000000000', 'latin1'))).status, 400);
  const up = await upload(jpeg);
  assert.equal(up.status, 201);
  const { url } = (await up.json()) as { url: string };
  const served = await fetch(base.replace(/\/api$/, '') + url, { headers: { Cookie: kho } });
  assert.equal(served.headers.get('content-type'), 'image/jpeg');
  assert.equal((await fetch(base.replace(/\/api$/, '') + url)).status, 401);
  assert.equal((await raw('/documents/images/..%2F..%2Fpackage.json')).status, 404);

  const body = {
    doc_type: 'outbound',
    doc_date: '2026-03-05',
    partner_name: '客户甲',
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
  assert.equal(
    (await api('POST', '/documents', kho, { ...body, lines: [{ ...body.lines[0], image_url: 'http://example.com/a.jpg' }] })).status,
    400,
  );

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
  assert.deepEqual(
    found.map((d: Row) => d.doc_no),
    ['TRIHO-20260305-0001'],
  );
  assert.equal((await api('GET', `/documents?q=${encodeURIComponent('物料-02')}&doc_type=inbound`, kho)).data.length, 0);
  assert.equal((await api('GET', '/documents/abc', kho)).status, 404);
});

test('phiếu từ giao dịch: số lượng mỗi thùng nguyên, không đưa một giao dịch hai lần', async () => {
  const admin = await loginAs.admin();
  const material = (await api('GET', '/stock/material?code=TH395-1-RED-B5', admin)).data; // đã nhập kho theo PO nên kiểm kê được
  const location = (await api('GET', '/catalog/locations', admin)).data[0];
  await api('POST', '/stock/stocktake', admin, { material_id: material.id, location_id: location.id, position: 'A', counted_qty: 10 });
  const out = async (qty: number) =>
    (await api('POST', '/stock/outbound', admin, { material_id: material.id, location_id: location.id, position: 'A', qty })).data;
  const txn = await out(6);
  const odd = await out(2.5);
  const make = (from_transactions: Row[]) =>
    api('POST', '/documents', admin, { doc_type: 'outbound', partner_name: 'Khách A', from_transactions });

  assert.equal((await make([{ id: txn.id }, { id: txn.id }])).status, 400);
  assert.equal((await make([{ id: txn.id, boxes: 4 }])).status, 400); // 6 / 4 = 1,5 mỗi thùng
  assert.equal((await make([{ id: odd.id }])).status, 400); // tổng lẻ thì không chia ra số nguyên được
  assert.equal((await make([{ id: odd.id, boxes: 5 }])).status, 400);
  const split = await make([{ id: txn.id, boxes: 3 }]);
  assert.equal(split.status, 201);
  const line = (await api('GET', `/documents/${split.data.id}`, admin)).data.lines[0];
  assert.equal(line.qty_per_box, 2);
  assert.equal(line.boxes, 3);
  assert.deepEqual(
    (await api('GET', `/stock/transactions?ids=${txn.id}`, admin)).data.map((t: Row) => t.id),
    [txn.id],
  );
});

test('phiếu kiểm kê và phiếu tổng hợp: gồm cả lần đếm khớp, trộn nhiều loại giao dịch', async () => {
  const admin = await loginAs.admin();
  const material = (await api('GET', '/stock/material?code=TH395-1-RED-B5', admin)).data; // đã nhập kho theo PO nên kiểm kê được
  const location = (await api('GET', '/catalog/locations', admin)).data[0];
  const at = { material_id: material.id, location_id: location.id, position: 'A' };
  const count = async (counted_qty: number) => (await api('POST', '/stock/stocktake', admin, { ...at, counted_qty })).data;
  await count(20);
  const same = await count(20); // đếm khớp: không có giao dịch, lịch sử vẫn liệt kê bằng id âm
  assert.equal(same.transaction_id, null);
  await api('POST', '/stock/outbound', admin, { ...at, qty: 2.5 });

  const history: Row[] = (await api('GET', `/stock/transactions?material_id=${material.id}`, admin)).data;
  const [out, matched, counted] = history;
  assert.equal(matched.id, -same.id);
  assert.deepEqual([matched.type, matched.qty_delta, matched.system_qty, matched.counted_qty], ['adjustment', 0, 20, 20]);
  assert.equal(counted.counted_qty, 20);
  assert.deepEqual(
    (await api('GET', `/stock/transactions?ids=${matched.id},${counted.id}`, admin)).data.map((t: Row) => t.id),
    [matched.id, counted.id],
  );

  const make = (doc_type: string, ids: number[], extra: Row = {}) =>
    api('POST', '/documents', admin, { doc_type, from_transactions: ids.map((id) => ({ id })), ...extra });
  // Phiếu kiểm kê chỉ gồm dòng kiểm kê, không có đối tác
  assert.equal((await make('stocktake', [out.id])).data.code, 'doc_txn_type_mismatch');
  assert.equal((await make('outbound', [matched.id], { partner_name: 'Khách A' })).data.code, 'doc_txn_type_mismatch');
  const sheet = await make('stocktake', [counted.id, matched.id], { partner_name: 'bỏ qua' });
  assert.equal(sheet.status, 201);
  assert.equal(sheet.data.partner_name, null);
  const lines = (await api('GET', `/documents/${sheet.data.id}`, admin)).data.lines;
  assert.deepEqual(
    [lines[1].line_type, lines[1].qty_delta, lines[1].system_qty, lines[1].counted_qty, lines[1].stock_transaction_id],
    ['adjustment', 0, 20, 20, null],
  );

  // Phiếu tổng hợp: số lẻ vẫn nhận (không chia thùng), đối tác không bắt buộc, không nhận dòng tay
  const manual = { lines: [{ product_name: 'x', material_code: 'x', qty_per_box: 1 }] };
  assert.equal((await make('mixed', [out.id], manual)).data.code, 'doc_summary_manual');
  const inbound = (await api('GET', '/stock/transactions?type=inbound', admin)).data[0];
  const mixed = await make('mixed', [inbound.id, out.id, matched.id], { partner_name: 'bỏ qua', standard_images: true });
  assert.equal(mixed.status, 201);
  // Phiếu tổng hợp không có đối tác; chế độ hình ảnh tiêu chuẩn lưu theo phiếu
  assert.deepEqual([mixed.data.partner_name, mixed.data.standard_images, sheet.data.standard_images], [null, true, false]);
  const full = (await api('GET', `/documents/${mixed.data.id}`, admin)).data;
  assert.deepEqual(
    full.lines.map((l: Row) => l.line_type),
    ['inbound', 'outbound', 'adjustment'],
  );
  assert.equal(full.lines[1].qty_delta, -2.5);
  const pdf = await api('GET', `/documents/${mixed.data.id}/pdf`, admin);
  assert.equal(Buffer.from(pdf.data).subarray(0, 4).toString(), '%PDF');
  assert.deepEqual(
    (await api('GET', '/documents?doc_type=stocktake', admin)).data.map((d: Row) => d.id),
    [sheet.data.id],
  );
});
