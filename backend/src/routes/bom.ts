// BOM Coordinator: bàn làm việc (JSON) và ảnh bản vẽ theo từng PO.
// Quyền: Admin và người mua hàng được giao PO (giống các route /pos); nhân viên kho không truy cập.
import express, { Router } from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  prisma, Prisma, tx, wrap, parse, z, config, authenticate, requireRole, assertPoAccess, lockRow, HttpError, bad, notFound, prismaCode,
  type Db,
} from '../core.js';
import { planLines, type Issue, type PlannedLine } from '../bomLines.js';
import { sniffImage } from '../images.js';

export const bomRouter = Router();
const guard = [authenticate, requireRole('admin', 'purchaser')];

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' };

const idParam = (v: unknown) => {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n <= 0) throw notFound();
  return n;
};

const imageUrl = (poId: number, imageId: number) => `/api/pos/${poId}/bom/images/${imageId}`;
const IMAGE_URL_RE = /\/bom\/images\/(\d+)(?:[?#].*)?$/;

async function loadPo(db: Db, poId: number, { forWrite = false } = {}) {
  const po = await db.purchaseOrder.findUnique({ where: { id: poId }, select: { id: true, po_number: true, status: true } });
  if (!po) throw notFound('Không tìm thấy PO');
  if (forWrite && po.status === 'closed') throw bad('PO đã đóng, không sửa được BOM');
  return po;
}

/** 409 để giao diện đang mở từ trước khi khóa yêu cầu tải lại thay vì thử lưu mãi. */
const lockedError = () => new HttpError(409, 'BOM đã sinh dòng vật tư nên đã khóa, không sửa được');

// --- Đọc bàn làm việc ---------------------------------------------------------------
bomRouter.get('/:id/bom', ...guard, wrap(async (req, res) => {
  const poId = idParam(req.params.id);
  await assertPoAccess(req.user, poId);
  const po = await loadPo(prisma, poId);
  const ws = await prisma.bomWorkspace.findUnique({ where: { po_id: poId } });
  res.json({
    po: { id: Number(po.id), po_number: po.po_number, closed: po.status === 'closed' },
    state: ws?.state ?? null,
    updated_at: ws?.updated_at ?? null,
    locked_at: ws?.locked_at ?? null,
  });
}));

// --- Lưu bàn làm việc ----------------------------------------------------------------
// Bản gửi sau cùng ghi đè bản đang có (không so phiên bản).
bomRouter.put('/:id/bom', ...guard, wrap(async (req, res) => {
  const poId = idParam(req.params.id);
  await assertPoAccess(req.user, poId);
  const b = parse(z.object({ state: z.record(z.string(), z.any()) }), req.body);

  const { saved, removed } = await tx(async (db) => {
    await lockRow(db, 'purchase_orders', poId); // lưu và sinh dòng của cùng một PO chạy lần lượt
    await loadPo(db, poId, { forWrite: true });
    const cur = await db.bomWorkspace.findUnique({ where: { po_id: poId }, select: { locked_at: true } });
    if (cur?.locked_at) throw lockedError();
    const data = { state: b.state as Prisma.InputJsonObject, updated_by: req.user.id, updated_at: new Date() };
    const saved = await db.bomWorkspace.upsert({
      where: { po_id: poId }, create: { po_id: poId, ...data }, update: data, select: { updated_at: true },
    });

    // Dọn ảnh không còn được tham chiếu (bản vẽ đã xóa). Chừa ảnh mới tải lên trong 1 phút
    // vì có thể đang chờ lần lưu kế tiếp.
    const keep = (Array.isArray(b.state.images) ? b.state.images : [])
      .map((im) => IMAGE_URL_RE.exec(String(im?.src ?? ''))?.[1])
      .filter(Boolean).map(Number);
    const stale = await db.bomImage.findMany({
      where: { po_id: poId, id: { notIn: keep }, created_at: { lt: new Date(Date.now() - 60_000) } },
      select: { id: true, file_url: true },
    });
    await db.bomImage.deleteMany({ where: { id: { in: stale.map((i) => i.id) } } });
    return { saved, removed: stale.map((r) => r.file_url) };
  });

  await Promise.all(removed.map((f) => fs.unlink(path.join(config.uploadDir, f)).catch(() => {})));
  res.json({ updated_at: saved.updated_at });
}));

// --- Sinh dòng vật tư ------------------------------------------------------------------
/** Mã đã được vật tư khác hoặc dòng khác của PO dùng. */
async function takenCodes(db: Db, poId: number, lines: PlannedLine[]): Promise<Issue[]> {
  const codes = lines.map((l) => l.code);
  const [materials, poLines] = await Promise.all([
    db.material.findMany({ where: { code: { in: codes } }, select: { code: true } }),
    db.poLine.findMany({ where: { po_id: poId, line_code: { in: codes } }, select: { line_code: true } }),
  ]);
  const taken = new Set([...materials.map((m) => m.code), ...poLines.map((l) => l.line_code)]);
  return [...taken].sort().map((value) => ({ code: 'code_taken' as const, value }));
}

/** Tạo một vật tư và một dòng PO cho mỗi dấu. */
async function createLines(db: Db, poId: number, lines: PlannedLine[]) {
  const materials = await db.material.createManyAndReturn({
    data: lines.map((l) => ({ code: l.code, name: l.name, spec: l.spec, material: l.material })),
    select: { id: true, code: true },
  });
  const materialId = new Map(materials.map((m) => [m.code, m.id]));
  const lastNo = (await db.poLine.aggregate({ where: { po_id: poId }, _max: { line_no: true } }))._max.line_no ?? 0;
  await db.poLine.createMany({
    data: lines.map((l, i) => ({
      po_id: poId, line_no: lastNo + i + 1, line_code: l.code, material_id: materialId.get(l.code)!,
      category_key: l.categoryKey, category_names: l.categoryNames, bom_item_id: l.itemId,
    })),
  });
}

// Tạo dòng rồi khóa BOM vĩnh viễn. `dry_run` chỉ kiểm tra, không ghi gì.
// Lỗi dữ liệu trả 422 kèm `issues`: có một lỗi thì không tạo dòng nào và không khóa.
bomRouter.post('/:id/bom/generate-lines', ...guard, wrap(async (req, res) => {
  const poId = idParam(req.params.id);
  await assertPoAccess(req.user, poId);
  const b = parse(z.object({ dry_run: z.boolean().optional() }), req.body);

  const result = await tx(async (db) => {
    await lockRow(db, 'purchase_orders', poId);
    const po = await loadPo(db, poId, { forWrite: true });
    const ws = await db.bomWorkspace.findUnique({ where: { po_id: poId } });
    if (ws?.locked_at) throw lockedError();

    const { lines, issues } = planLines(ws?.state, po.po_number);
    if (lines.length) issues.push(...await takenCodes(db, poId, lines));
    if (issues.length) return { status: 422, body: { error: 'Chưa sinh được dòng vật tư', issues } };
    if (b.dry_run) return { status: 200, body: { count: lines.length } };

    await createLines(db, poId, lines);
    const locked = await db.bomWorkspace.update({
      where: { po_id: poId },
      data: { locked_at: new Date(), locked_by: req.user.id },
      select: { locked_at: true },
    });
    return { status: 201, body: { count: lines.length, ...locked } };
  }).catch((e) => { if (prismaCode(e) === 'P2002') throw bad('Mã dòng hoặc mã vật tư đã tồn tại, hãy thử lại'); throw e; });

  res.status(result.status).json(result.body);
}));

// --- Ảnh bản vẽ ------------------------------------------------------------------------
const rawImage = express.raw({ type: 'image/*', limit: '25mb' });

bomRouter.post('/:id/bom/images', ...guard, rawImage, wrap(async (req, res) => {
  const poId = idParam(req.params.id);
  await assertPoAccess(req.user, poId);
  await loadPo(prisma, poId, { forWrite: true });
  const ws = await prisma.bomWorkspace.findUnique({ where: { po_id: poId }, select: { locked_at: true } });
  if (ws?.locked_at) throw lockedError();
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || !buf.length) throw bad('Thiếu dữ liệu ảnh (gửi nội dung ảnh với Content-Type image/*)');
  const ext = sniffImage(buf);
  if (!ext) throw bad('Chỉ nhận ảnh PNG, JPEG, GIF, WebP hoặc BMP');

  const fileUrl = `bom/${randomUUID()}.${ext}`;
  const full = path.join(config.uploadDir, fileUrl);
  await fs.mkdir(path.dirname(full), { recursive: true });
  await fs.writeFile(full, buf);
  try {
    const name = String(req.query.name ?? '').slice(0, 200) || null;
    const image = await prisma.bomImage.create({
      data: { po_id: poId, file_url: fileUrl, name, uploaded_by: req.user.id }, select: { id: true },
    });
    res.status(201).json({ id: Number(image.id), url: imageUrl(poId, Number(image.id)) });
  } catch (e) {
    await fs.unlink(full).catch(() => {});
    throw e;
  }
}));

bomRouter.get('/:id/bom/images/:imageId', ...guard, wrap(async (req, res, next) => {
  const poId = idParam(req.params.id);
  const imageId = idParam(req.params.imageId);
  await assertPoAccess(req.user, poId);
  const row = await prisma.bomImage.findFirst({ where: { id: imageId, po_id: poId }, select: { file_url: true } });
  if (!row) throw notFound('Không tìm thấy ảnh');
  res.set({
    'Content-Type': MIME[path.extname(row.file_url).slice(1)] ?? 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, max-age=86400',
  });
  res.sendFile(path.join(config.uploadDir, row.file_url), (err) => {
    if (err && !res.headersSent) next(notFound('Không tìm thấy ảnh'));
  });
}));
