// BOM Coordinator: bàn làm việc (JSON) và ảnh bản vẽ theo từng PO.
// Quyền: Admin và người mua hàng được giao PO (giống các route /pos); nhân viên kho không truy cập.
import express, { Router } from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  prisma,
  Prisma,
  tx,
  wrap,
  parse,
  z,
  config,
  authenticate,
  requireRole,
  assertPoAccess,
  lockRow,
  bad,
  notFound,
  prismaCode,
  publish,
  HttpError,
  type Db,
} from '../core.js';
import { planLines, type PlannedLine } from '../bomLines.js';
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
  if (!po) throw notFound('po_not_found');
  if (forWrite && po.status === 'closed') throw bad('bom_closed');
  return po;
}

// --- Đọc bàn làm việc ---------------------------------------------------------------
bomRouter.get(
  '/:id/bom',
  ...guard,
  wrap(async (req, res) => {
    const poId = idParam(req.params.id);
    await assertPoAccess(req.user, poId);
    const po = await loadPo(prisma, poId);
    const ws = await prisma.bomWorkspace.findUnique({ where: { po_id: poId } });
    res.json({
      po: { id: Number(po.id), po_number: po.po_number, closed: po.status === 'closed' },
      state: ws?.state ?? null,
      updated_at: ws?.updated_at ?? null,
      generated_at: ws?.generated_at ?? null,
    });
  }),
);

// Chỉ lấy mốc lưu gần nhất, để bàn làm việc đang mở biết mình có còn mới không (sau khi mất kết nối sự kiện).
bomRouter.get(
  '/:id/bom/updated-at',
  ...guard,
  wrap(async (req, res) => {
    const poId = idParam(req.params.id);
    await assertPoAccess(req.user, poId);
    const ws = await prisma.bomWorkspace.findUnique({ where: { po_id: poId }, select: { updated_at: true } });
    res.json({ updated_at: ws?.updated_at ?? null });
  }),
);

// --- Lưu bàn làm việc ----------------------------------------------------------------
// Bản gửi sau cùng ghi đè bản đang có (không so phiên bản).
bomRouter.put(
  '/:id/bom',
  ...guard,
  wrap(async (req, res) => {
    const poId = idParam(req.params.id);
    await assertPoAccess(req.user, poId);
    const b = parse(z.object({ state: z.record(z.string(), z.any()) }), req.body);

    const { saved, removed } = await tx(async (db) => {
      await lockRow(db, 'purchase_orders', poId); // lưu và sinh dòng của cùng một PO chạy lần lượt
      await loadPo(db, poId, { forWrite: true });
      const data = { state: b.state as Prisma.InputJsonObject, updated_by: req.user.id, updated_at: new Date() };
      const saved = await db.bomWorkspace.upsert({
        where: { po_id: poId },
        create: { po_id: poId, ...data },
        update: data,
        select: { updated_at: true },
      });
      // Báo các bàn làm việc khác đang mở BOM này (bỏ qua nơi gửi, nhận ra bằng X-Client-Id)
      await publish(db, { type: 'bom', po: poId, origin: req.get('x-client-id')?.slice(0, 64) ?? null });

      // Dọn ảnh không còn được tham chiếu (bản vẽ đã xóa). Chừa ảnh mới tải lên trong 1 phút
      // vì có thể đang chờ lần lưu kế tiếp.
      const keep = (Array.isArray(b.state.images) ? b.state.images : [])
        .map((im) => IMAGE_URL_RE.exec(String(im?.src ?? ''))?.[1])
        .filter(Boolean)
        .map(Number);
      const stale = await db.bomImage.findMany({
        where: { po_id: poId, id: { notIn: keep }, created_at: { lt: new Date(Date.now() - 60_000) } },
        select: { id: true, file_url: true },
      });
      await db.bomImage.deleteMany({ where: { id: { in: stale.map((i) => i.id) } } });
      return { saved, removed: stale.map((r) => r.file_url) };
    });

    await Promise.all(removed.map((f) => fs.unlink(path.join(config.uploadDir, f)).catch(() => {})));
    res.json({ updated_at: saved.updated_at });
  }),
);

// --- Sinh / cập nhật dòng vật tư theo BOM ---------------------------------------------------
// BOM không khóa: bấm nhiều lần, mỗi lần đưa dòng vật tư của PO về khớp với các marker hiện có.
// - Marker mới: tạo một vật tư và một dòng.
// - Marker đã có dòng: cập nhật mã (ghi "mã cũ → mã mới" vào lịch sử đổi mã), danh mục, tên, quy cách, chất liệu.
// - Marker đã xóa: xóa dòng (kèm bình luận, lịch sử trạng thái) và vật tư của nó, nếu chưa có giao dịch kho hay kiểm kê;
//   có rồi thì báo lỗi `line_in_use` và không làm gì.
// Có một lỗi thì không ghi gì cả.

interface BomLine {
  id: bigint;
  line_code: string;
  bom_item_id: string;
  category_key: string | null;
  category_names: Prisma.JsonValue;
  material_id: bigint;
  code_change_log: string | null;
  material: { code: string; name: string; spec: string | null; material: string | null };
}

const sameNames = (a: Prisma.JsonValue, b: { vi: string; zh: string }) => {
  const o = (a ?? {}) as { vi?: string; zh?: string };
  return o.vi === b.vi && o.zh === b.zh;
};
const changed = (l: BomLine, p: PlannedLine) =>
  l.line_code !== p.code ||
  l.category_key !== p.categoryKey ||
  !sameNames(l.category_names, p.categoryNames) ||
  l.material.name !== p.name ||
  l.material.spec !== p.spec ||
  l.material.material !== p.material;
/** Ngày theo giờ Việt Nam, dạng dd/mm/yyyy, cho lịch sử đổi mã. */
const today = () =>
  new Date().toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' });

async function planSync(db: Db, poId: number, state: unknown, poNumber: string) {
  const existing = (await db.poLine.findMany({
    where: { po_id: poId, bom_item_id: { not: null } },
    select: {
      id: true,
      line_code: true,
      bom_item_id: true,
      category_key: true,
      category_names: true,
      material_id: true,
      code_change_log: true,
      material: { select: { code: true, name: true, spec: true, material: true } },
    },
  })) as BomLine[];
  const plan = planLines(state, poNumber);
  const { lines } = plan;
  let { issues } = plan;
  // Không còn marker nào nhưng đã có dòng: nghĩa là xóa hết dòng (nếu được), không phải lỗi
  if (existing.length && issues.length === 1 && issues[0].code === 'no_markers') issues = [];

  const byItem = new Map(existing.map((l) => [l.bom_item_id, l]));
  const planned = new Set(lines.map((l) => l.itemId));
  const create = lines.filter((p) => !byItem.has(p.itemId));
  const update = lines.flatMap((p) => {
    const l = byItem.get(p.itemId);
    return l && changed(l, p) ? [{ line: l, plan: p }] : [];
  });
  const remove = existing.filter((l) => !planned.has(l.bom_item_id));

  // Dòng sắp xóa mà đã có giao dịch kho hoặc kiểm kê thì không xóa được
  if (remove.length) {
    const ids = remove.map((l) => l.id);
    const mats = remove.map((l) => l.material_id);
    const [byLine, byMat, counted] = await Promise.all([
      db.stockTransaction.findMany({ where: { po_line_id: { in: ids } }, select: { po_line_id: true }, distinct: ['po_line_id'] }),
      db.stockTransaction.findMany({ where: { material_id: { in: mats } }, select: { material_id: true }, distinct: ['material_id'] }),
      db.stocktake.findMany({ where: { material_id: { in: mats } }, select: { material_id: true }, distinct: ['material_id'] }),
    ]);
    const usedLine = new Set(byLine.map((t) => String(t.po_line_id)));
    const usedMat = new Set([...byMat, ...counted].map((t) => String(t.material_id)));
    for (const l of remove) {
      if (usedLine.has(String(l.id)) || usedMat.has(String(l.material_id))) issues.push({ code: 'line_in_use', value: l.line_code });
    }
  }

  // Mã mới đụng mã của vật tư hoặc dòng khác (không tính các dòng BOM của chính PO này, vì chúng đang được đổi hoặc xóa)
  const target = [...create.map((p) => p.code), ...update.filter((u) => u.line.line_code !== u.plan.code).map((u) => u.plan.code)];
  if (target.length) {
    const own = existing.map((l) => l.material_id);
    const [mats, others] = await Promise.all([
      db.material.findMany({ where: { code: { in: target }, id: { notIn: own } }, select: { code: true } }),
      db.poLine.findMany({ where: { po_id: poId, line_code: { in: target }, bom_item_id: null }, select: { line_code: true } }),
    ]);
    const taken = new Set([...mats.map((m) => m.code), ...others.map((l) => l.line_code)]);
    issues.push(...[...taken].sort().map((value) => ({ code: 'code_taken' as const, value })));
  }
  return { create, update, remove, issues };
}

/** Xóa dòng đã kiểm tra là chưa dùng: bình luận (trả lời trước), lịch sử trạng thái, dòng, rồi vật tư riêng của nó. */
async function removeLines(db: Db, lines: BomLine[]) {
  if (!lines.length) return;
  const ids = lines.map((l) => l.id);
  const mats = lines.map((l) => l.material_id);
  await db.comment.deleteMany({ where: { po_line_id: { in: ids }, parent_id: { not: null } } });
  await db.comment.deleteMany({ where: { po_line_id: { in: ids } } });
  await db.poLineStatusHistory.deleteMany({ where: { po_line_id: { in: ids } } });
  await db.poLineStage.deleteMany({ where: { po_line_id: { in: ids } } });
  await db.poLine.deleteMany({ where: { id: { in: ids } } });
  await db.labelPrintLog.deleteMany({ where: { material_id: { in: mats } } });
  await db.material.deleteMany({ where: { id: { in: mats } } });
}

/** Cập nhật dòng đã có. Đổi mã làm hai bước (qua mã tạm) để hai dòng đổi mã cho nhau không vướng ràng buộc duy nhất. */
async function updateLines(db: Db, items: { line: BomLine; plan: PlannedLine }[]) {
  const renamed = items.filter((u) => u.line.line_code !== u.plan.code);
  for (const { line } of renamed) {
    const tmp = `~${line.id}~${randomUUID()}`;
    await db.poLine.update({ where: { id: line.id }, data: { line_code: tmp } });
    await db.material.update({ where: { id: line.material_id }, data: { code: tmp } });
  }
  const day = today();
  for (const { line, plan } of items) {
    const rename = line.line_code !== plan.code;
    await db.material.update({
      where: { id: line.material_id },
      data: { code: plan.code, name: plan.name, spec: plan.spec, material: plan.material },
    });
    await db.poLine.update({
      where: { id: line.id },
      data: {
        line_code: plan.code,
        category_key: plan.categoryKey,
        category_names: plan.categoryNames,
        ...(rename && { code_change_log: [line.code_change_log, `${line.line_code} → ${plan.code} (${day})`].filter(Boolean).join('\n') }),
      },
    });
  }
}

/** Tạo một vật tư và một dòng PO cho mỗi marker mới, số thứ tự dòng nối tiếp. */
async function createLines(db: Db, poId: number, lines: PlannedLine[]) {
  if (!lines.length) return;
  const materials = await db.material.createManyAndReturn({
    data: lines.map((l) => ({ code: l.code, name: l.name, spec: l.spec, material: l.material })),
    select: { id: true, code: true },
  });
  const materialId = new Map(materials.map((m) => [m.code, m.id]));
  const lastNo = (await db.poLine.aggregate({ where: { po_id: poId }, _max: { line_no: true } }))._max.line_no ?? 0;
  await db.poLine.createMany({
    data: lines.map((l, i) => ({
      po_id: poId,
      line_no: lastNo + i + 1,
      line_code: l.code,
      material_id: materialId.get(l.code)!,
      category_key: l.categoryKey,
      category_names: l.categoryNames,
      bom_item_id: l.itemId,
    })),
  });
}

// `dry_run` chỉ kiểm tra và đếm, không ghi gì. Lỗi dữ liệu trả 422 kèm `issues`.
bomRouter.post(
  '/:id/bom/generate-lines',
  ...guard,
  wrap(async (req, res) => {
    const poId = idParam(req.params.id);
    await assertPoAccess(req.user, poId);
    const b = parse(z.object({ dry_run: z.boolean().optional() }), req.body);

    const result = await tx(async (db) => {
      await lockRow(db, 'purchase_orders', poId); // lưu BOM, sửa dòng và cập nhật dòng của cùng một PO chạy lần lượt
      const po = await loadPo(db, poId, { forWrite: true });
      const ws = await db.bomWorkspace.findUnique({ where: { po_id: poId } });
      const { create, update, remove, issues } = await planSync(db, poId, ws?.state, po.po_number);
      if (issues.length) return { status: 422, body: { ...new HttpError(422, 'bom_generate_failed').body(), issues } };

      const summary = {
        created: create.length,
        updated: update.length,
        renamed: update.filter((u) => u.line.line_code !== u.plan.code).length,
        removed: remove.map((l) => l.line_code).sort(),
      };
      if (b.dry_run) return { status: 200, body: summary };

      await removeLines(db, remove);
      await updateLines(db, update);
      await createLines(db, poId, create);
      const saved = await db.bomWorkspace.update({
        where: { po_id: poId },
        data: { generated_at: new Date(), generated_by: req.user.id },
        select: { generated_at: true },
      });
      return { status: 201, body: { ...summary, ...saved } };
    }).catch((e) => {
      if (prismaCode(e) === 'P2002') throw bad('bom_code_taken');
      throw e;
    });

    res.status(result.status).json(result.body);
  }),
);

// --- Ảnh bản vẽ ------------------------------------------------------------------------
const rawImage = express.raw({ type: 'image/*', limit: '25mb' });

bomRouter.post(
  '/:id/bom/images',
  ...guard,
  rawImage,
  wrap(async (req, res) => {
    const poId = idParam(req.params.id);
    await assertPoAccess(req.user, poId);
    await loadPo(prisma, poId, { forWrite: true });
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || !buf.length) throw bad('image_missing');
    const ext = sniffImage(buf);
    if (!ext) throw bad('image_type');

    const fileUrl = `bom/${randomUUID()}.${ext}`;
    const full = path.join(config.uploadDir, fileUrl);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, buf);
    try {
      const name = String(req.query.name ?? '').slice(0, 200) || null;
      const image = await prisma.bomImage.create({
        data: { po_id: poId, file_url: fileUrl, name, uploaded_by: req.user.id },
        select: { id: true },
      });
      res.status(201).json({ id: Number(image.id), url: imageUrl(poId, Number(image.id)) });
    } catch (e) {
      await fs.unlink(full).catch(() => {});
      throw e;
    }
  }),
);

bomRouter.get(
  '/:id/bom/images/:imageId',
  ...guard,
  wrap(async (req, res, next) => {
    const poId = idParam(req.params.id);
    const imageId = idParam(req.params.imageId);
    await assertPoAccess(req.user, poId);
    const row = await prisma.bomImage.findFirst({ where: { id: imageId, po_id: poId }, select: { file_url: true } });
    if (!row) throw notFound('image_not_found');
    res.set({
      'Content-Type': MIME[path.extname(row.file_url).slice(1)] ?? 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=86400',
    });
    res.sendFile(path.join(config.uploadDir, row.file_url), (err) => {
      if (err && !res.headersSent) next(notFound('image_not_found'));
    });
  }),
);
