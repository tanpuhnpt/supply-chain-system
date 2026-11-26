import express, { Router } from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  prisma, Prisma, config, tx, wrap, parse, z, authenticate, bad, notFound, advisoryLock, ymd, isoDate, pageOf, sendPage, type Db, type Row,
} from '../core.js';
import { renderPdf, IMAGE_DIR, IMAGE_NAME_RE, IMAGE_URL_PREFIX, type PdfDocData } from '../documentPdf.js';
import { sniffImage } from '../images.js';

export const documentsRouter = Router();
documentsRouter.use(authenticate); // Admin, Người mua hàng, Nhân viên kho đều được tạo phiếu

async function saveFile(file: string, data: Buffer) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, data);
}

// --- Ảnh dòng phiếu -------------------------------------------------------------------
// Chỉ nhận JPEG (giao diện tự chuyển và thu nhỏ ảnh trước khi gửi) vì đây là định dạng nhúng PDF an toàn
documentsRouter.post('/images', express.raw({ type: 'image/*', limit: '5mb' }), wrap(async (req, res) => {
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || sniffImage(buf) !== 'jpg') throw bad('Chỉ nhận ảnh JPEG');
  const name = `${randomUUID()}.jpg`;
  await saveFile(path.join(IMAGE_DIR, name), buf);
  res.status(201).json({ url: IMAGE_URL_PREFIX + name });
}));

documentsRouter.get('/images/:name', wrap(async (req, res, next) => {
  const name = String(req.params.name);
  if (!IMAGE_NAME_RE.test(name)) throw notFound('Không tìm thấy ảnh');
  res.set({ 'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=86400' });
  res.sendFile(path.join(IMAGE_DIR, name), (err) => {
    if (err && !res.headersSent) next(notFound('Không tìm thấy ảnh'));
  });
}));

// --- Tạo phiếu -------------------------------------------------------------------------
const compact = (d: string) => d.replaceAll('-', '');

/** Số phiếu dạng TRIHO-YYYYMMDD-NNNN, tăng dần trong ngày (khóa tư vấn để hai phiếu cùng lúc không trùng số). */
async function nextDocNo(db: Db, date: string) {
  await advisoryLock(db, 2, Number(compact(date)));
  const prefix = `TRIHO-${compact(date)}-`;
  const [row] = await db.$queryRaw<Row[]>`
    SELECT COALESCE(MAX(SUBSTRING(doc_no FROM '[0-9]+$')::int), 0) + 1 AS n FROM documents WHERE doc_no LIKE ${prefix + '%'}`;
  return prefix + String(row.n).padStart(4, '0');
}

const imageRef = z.string().refine(
  (v) => v.startsWith(IMAGE_URL_PREFIX) && IMAGE_NAME_RE.test(v.slice(IMAGE_URL_PREFIX.length)), 'Ảnh phải được tải lên trước',
).optional().nullable();
const boxCount = z.number().int().positive('Số thùng phải là số nguyên > 0');
const lineSchema = z.object({
  product_name: z.string().trim().min(1, 'Thiếu tên').max(300), material_code: z.string('Thiếu mã').trim().min(1, 'Thiếu mã').max(100),
  qty_per_box: z.number().int('Số lượng mỗi thùng phải là số nguyên').positive('Số lượng mỗi thùng phải > 0'),
  boxes: boxCount.default(1), image_url: imageRef,
});

const docSchema = z.object({
  doc_type: z.enum(['inbound', 'outbound']),
  doc_date: isoDate.refine((d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d), 'Ngày không hợp lệ').optional(),
  partner_name: z.string().trim().max(300).optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
  // Sinh phiếu từ giao dịch kho (nguồn chính); boxes mặc định 1, image_url thay ảnh của vật tư
  from_transactions: z.array(z.object({ id: z.number().int(), boxes: boxCount.optional(), image_url: imageRef })).max(500).optional(),
  // Vẫn cho tạo phiếu tay
  lines: z.array(lineSchema).max(500).optional(),
});

/** Nội dung phiếu sẽ lưu (dùng chung cho xem trước và tạo thật). Số liệu dòng sinh từ giao dịch lấy từ sổ kho. */
async function prepare(db: Db, body: unknown) {
  const b = parse(docSchema, body);
  const picked = b.from_transactions ?? [];
  if (!picked.length && !b.lines?.length) throw bad('Phiếu cần ít nhất một dòng');
  if (new Set(picked.map((t) => t.id)).size !== picked.length) throw bad('Một giao dịch chỉ được đưa vào phiếu một lần');

  const rows = await db.stockTransaction.findMany({ where: { id: { in: picked.map((t) => t.id) } }, include: { material: true } });
  const byId = new Map(rows.map((r) => [Number(r.id), r]));
  const fromStock = picked.map((t) => {
    const row = byId.get(t.id);
    if (!row) throw bad(`Giao dịch ${t.id} không tồn tại`);
    if (row.type !== b.doc_type) throw bad(`Giao dịch ${t.id} là ${row.type}, không khớp phiếu ${b.doc_type}`);
    const total = row.qty_delta.abs();
    const boxes = t.boxes ?? 1;
    const perBox = total.div(boxes);
    if (!perBox.isInteger()) throw bad(`Giao dịch ${t.id}: tổng ${total} chia ${boxes} thùng không ra số nguyên mỗi thùng`);
    return {
      stock_transaction_id: row.id as bigint | null, product_name: row.material.name, material_code: row.material.code as string | null,
      qty_per_box: perBox, boxes, image_url: t.image_url ?? row.material.image_url,
    };
  });
  const manual = (b.lines ?? []).map((l) => ({
    stock_transaction_id: null as bigint | null, product_name: l.product_name, material_code: l.material_code as string | null,
    qty_per_box: new Prisma.Decimal(l.qty_per_box), boxes: l.boxes, image_url: l.image_url ?? null,
  }));

  const partner = b.partner_name;
  if (!partner) throw bad(`Thiếu ${b.doc_type === 'inbound' ? 'nhà cung cấp' : 'khách hàng'}`);

  return {
    doc_type: b.doc_type,
    doc_date: b.doc_date ?? new Date().toISOString().slice(0, 10),
    partner_name: partner,
    notes: b.notes?.trim() || null,
    lines: [...fromStock, ...manual].map((l, i) => ({ line_no: i + 1, ...l })),
  };
}

/** Chứng từ trả về API: doc_date dạng "YYYY-MM-DD". */
const formatDoc = <T extends { doc_date: Date }>(d: T) => ({ ...d, doc_date: ymd(d.doc_date)! });

async function loadDoc(id: number) {
  const doc = await prisma.document.findUnique({
    where: { id }, include: { operator: { select: { full_name: true } }, lines: { orderBy: { line_no: 'asc' } } },
  });
  if (!doc) throw notFound('Không tìm thấy phiếu');
  const { operator, ...rest } = doc;
  return { ...formatDoc(rest), operator_name: operator.full_name };
}

/** Dựng PDF của phiếu đã lưu, ghi ra thư mục tải lên và lưu đường dẫn vào `pdf_url`. */
async function createPdf(doc: PdfDocData & { id: bigint; doc_no: string }) {
  const data = await renderPdf(doc);
  const relative = `documents/${doc.doc_no}-${randomUUID().slice(0, 8)}.pdf`;
  try {
    await saveFile(path.join(config.uploadDir, relative), data);
    await prisma.document.update({ where: { id: doc.id }, data: { pdf_url: relative } });
  } catch (e) {
    console.error('Không lưu được tệp PDF, sẽ tạo lại khi tải', e);
  }
  return data;
}

documentsRouter.post('/', wrap(async (req, res) => {
  const created = await tx(async (db) => {
    const { lines, doc_date, ...data } = await prepare(db, req.body);
    const doc = await db.document.create({
      data: {
        ...data, doc_no: await nextDocNo(db, doc_date), doc_date: new Date(doc_date), operator_id: req.user.id,
        lines: { create: lines },
      },
    });
    return doc;
  });
  // Tạo sẵn tệp PDF; lỗi ở bước này không hủy phiếu đã lưu (tải phiếu sẽ tạo lại)
  await loadDoc(Number(created.id)).then(createPdf).catch((e) => console.error('Không tạo được PDF', e));
  res.status(201).json(formatDoc(await prisma.document.findUniqueOrThrow({ where: { id: created.id } })));
}));

/** Xem trước PDF của phiếu đang soạn: không lưu gì, chưa cấp số. */
documentsRouter.post('/preview', wrap(async (req, res) => {
  const draft = await prepare(prisma, req.body);
  const data = await renderPdf({ ...draft, doc_no: null, operator_name: req.user.full_name });
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline; filename="xem-truoc.pdf"' }).send(data);
}));

// --- Lịch sử phiếu ----------------------------------------------------------------------
documentsRouter.get('/', wrap(async (req, res) => {
  const { q, doc_type } = parse(z.object({ q: z.string().optional(), doc_type: z.enum(['inbound', 'outbound']).or(z.literal('')).optional() }), req.query);
  const contains = { contains: q ?? '', mode: 'insensitive' as const };
  const page = pageOf(req.query, 300);
  const docs = await prisma.document.findMany({
    where: {
      ...(q ? { OR: [{ doc_no: contains }, { partner_name: contains }, { lines: { some: { OR: [{ material_code: contains }, { product_name: contains }] } } }] } : {}),
      ...(doc_type ? { doc_type } : {}),
    },
    include: { operator: { select: { full_name: true } }, _count: { select: { lines: true } } },
    orderBy: [{ created_at: 'desc' }, { id: 'desc' }], take: page.take, skip: page.offset,
  });
  sendPage(res, docs, page.limit, ({ operator, _count, ...d }) => ({ ...formatDoc(d), operator_name: operator.full_name, line_count: _count.lines }));
}));

const docId = (v: unknown) => parse(z.coerce.number().int().positive(), v);

documentsRouter.get('/:id', wrap(async (req, res) => res.json(await loadDoc(docId(req.params.id)))));

// `?download=1`: tải về thay vì mở trong trình duyệt
documentsRouter.get('/:id/pdf', wrap(async (req, res) => {
  const doc = await loadDoc(docId(req.params.id));
  // Phiếu không sửa được nên tải lại đúng tệp đã tạo; thiếu tệp (phiếu cũ, mất tệp) thì tạo lại
  const stored = doc.pdf_url ? await fs.readFile(path.join(config.uploadDir, doc.pdf_url)).catch(() => null) : null;
  const data = stored ?? (await createPdf(doc));
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${doc.doc_no}.pdf"`,
  }).send(data);
}));
