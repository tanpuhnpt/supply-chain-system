import { Router } from 'express';
import {
  prisma, Prisma, tx, wrap, parse, z, authenticate, requireRole, assertPoAccess, assertLineAccess, notify, lockRow, flattenUser,
  getSetting, bad, notFound, poStakeholders, prismaCode, ymd, num, isoDate, pageOf, sendPage, type Db, type AuthUser, type Row,
} from '../core.js';
import type { PoLine } from '../generated/prisma/client.js';
import { recomputeLineStatus } from '../lineStatus.js';
import { mentionableUsers, mentionedIds } from '../mentions.js';

export const posRouter = Router();
posRouter.use(authenticate);
// Nhân viên kho không truy cập PO; chỉ xem dòng chờ nhận qua /stock/receivable-lines
posRouter.use(requireRole('admin', 'purchaser'));

const OVERDUE = Prisma.sql`(l.expected_date < CURRENT_DATE AND l.status <> 'delivered')`;

/** Cột `date` của dòng PO → "YYYY-MM-DD" (giữ định dạng API). */
const formatLine = <T extends Pick<PoLine, 'contract_date' | 'expected_date'>>(l: T) =>
  ({ ...l, contract_date: ymd(l.contract_date), expected_date: ymd(l.expected_date) });

const assigneesOf = (assignments: { user: { id: bigint; full_name: string } }[]) =>
  assignments.map((a) => ({ id: a.user.id, full_name: a.user.full_name }))
    .sort((a, b) => a.full_name.localeCompare(b.full_name));

const withAssignees = { assignments: { include: { user: { select: { id: true, full_name: true } } } } } as const;

// --- Danh sách PO (người mua hàng chỉ thấy PO được giao) ------------------------
/** Điều kiện lọc chung của danh sách PO và thống kê của nó. */
function poWhere(req: { query: Record<string, unknown>; user: AuthUser }): Prisma.PurchaseOrderWhereInput {
  const search = req.query.q ? String(req.query.q) : '';
  const and: Prisma.PurchaseOrderWhereInput[] = [];
  if (req.user.role === 'purchaser') and.push({ assignments: { some: { user_id: req.user.id } } });
  if (search) and.push({ OR: [{ po_number: { contains: search, mode: 'insensitive' } }, { customer: { contains: search, mode: 'insensitive' } }] });
  if (req.query.status === 'open' || req.query.status === 'closed') and.push({ status: req.query.status });
  if (req.query.unassigned === '1' && req.user.role === 'admin') and.push({ assignments: { none: {} } });
  return { AND: and };
}

/** Số liệu trên toàn bộ PO khớp bộ lọc (không chỉ trang đang tải). */
posRouter.get('/stats', wrap(async (req, res) => {
  const where = poWhere(req);
  const [po_count, open_count, unassigned_count, ids] = await Promise.all([
    prisma.purchaseOrder.count({ where }),
    prisma.purchaseOrder.count({ where: { AND: [where, { status: 'open' }] } }),
    prisma.purchaseOrder.count({ where: { AND: [where, { assignments: { none: {} } }] } }),
    prisma.purchaseOrder.findMany({ where, select: { id: true } }),
  ]);
  const [s] = ids.length
    ? await prisma.$queryRaw<Row[]>`
        SELECT COUNT(*) AS line_count,
          COUNT(*) FILTER (WHERE l.status = 'delivered') AS delivered_count,
          COUNT(*) FILTER (WHERE ${OVERDUE}) AS overdue_count
        FROM po_lines l WHERE l.po_id IN (${Prisma.join(ids.map((p) => p.id))})`
    : [{}];
  res.json({
    po_count, open_count, unassigned_count,
    line_count: num(s.line_count), delivered_count: num(s.delivered_count), overdue_count: num(s.overdue_count),
  });
}));

posRouter.get('/', wrap(async (req, res) => {
  const page = pageOf(req.query, 500);
  const pos = await prisma.purchaseOrder.findMany({
    where: poWhere(req), include: withAssignees, orderBy: [{ created_at: 'desc' }, { id: 'desc' }], take: page.take, skip: page.offset,
  });
  const counts = pos.length
    ? await prisma.$queryRaw<Row[]>`
        SELECT l.po_id, COUNT(*) AS line_count,
          COUNT(*) FILTER (WHERE l.status = 'delivered') AS delivered_count,
          COUNT(*) FILTER (WHERE ${OVERDUE}) AS overdue_count
        FROM po_lines l WHERE l.po_id IN (${Prisma.join(pos.map((p) => p.id))}) GROUP BY l.po_id`
    : [];
  const byPo = new Map(counts.map((c) => [Number(c.po_id), c]));
  sendPage(res, pos, page.limit, ({ assignments, ...p }) => {
    const c = byPo.get(Number(p.id));
    return {
      ...p, line_count: c?.line_count ?? 0, delivered_count: c?.delivered_count ?? 0, overdue_count: c?.overdue_count ?? 0,
      assignees: assigneesOf(assignments),
    };
  });
}));

posRouter.post('/', wrap(async (req, res) => {
  const b = parse(z.object({
    po_number: z.string().min(1), customer: z.string().optional().nullable(), note: z.string().optional().nullable(),
    assignee_ids: z.array(z.number().int()).optional(), // chỉ Admin được chỉ định người khác
  }), req.body);
  const po = await tx(async (db) => {
    const created = await db.purchaseOrder.create({
      data: { po_number: b.po_number, customer: b.customer ?? null, note: b.note ?? null, created_by: req.user.id },
    });
    // Người mua hàng tự tạo PO: tự giao cho chính mình
    const assignees = req.user.role === 'admin' ? (b.assignee_ids ?? []) : [req.user.id];
    await assign(db, created.id, assignees, req.user);
    return created;
  }).catch((e) => { if (prismaCode(e) === 'P2002') throw bad('Số PO đã tồn tại'); throw e; });
  res.status(201).json(po);
}));

async function assign(db: Db, poId: number | bigint, userIds: number[], actor: AuthUser) {
  if (!userIds.length) return [];
  const valid = await db.user.findMany({ where: { id: { in: userIds }, role: 'purchaser', is_active: true }, select: { id: true } });
  if (valid.length !== new Set(userIds).size) throw bad('Chỉ giao được cho người mua hàng đang hoạt động');
  await db.poAssignment.createMany({
    data: valid.map((u) => ({ po_id: poId, user_id: u.id, assigned_by: actor.id })), skipDuplicates: true,
  });
  return valid.map((v) => Number(v.id));
}

posRouter.get('/:id', wrap(async (req, res) => {
  const id = Number(req.params.id);
  await assertPoAccess(req.user, id);
  const po = await prisma.purchaseOrder.findUnique({ where: { id }, include: withAssignees });
  if (!po) throw notFound('Không tìm thấy PO');
  const { assignments, ...rest } = po;
  res.json({ ...rest, assignees: assigneesOf(assignments) });
}));

posRouter.patch('/:id', wrap(async (req, res) => {
  const id = Number(req.params.id);
  await assertPoAccess(req.user, id);
  const b = parse(z.object({
    customer: z.string().nullable().optional(), note: z.string().nullable().optional(),
    status: z.enum(['open', 'closed']).optional(),
  }), req.body);
  if (!Object.keys(b).length) throw bad('Không có gì để sửa');
  const row = await tx(async (db) => {
    await lockRow(db, 'purchase_orders', id);
    const cur = await db.purchaseOrder.findUnique({ where: { id } });
    if (!cur) throw notFound('Không tìm thấy PO');
    const updated = await db.purchaseOrder.update({ where: { id }, data: b });
    return updated;
  });
  res.json(row);
}));

// --- Giao việc (Admin): đặt lại toàn bộ danh sách người phụ trách -------------------
posRouter.put('/:id/assignments', requireRole('admin'), wrap(async (req, res) => {
  const id = Number(req.params.id);
  const { user_ids } = parse(z.object({ user_ids: z.array(z.number().int()) }), req.body);
  const result = await tx(async (db) => {
    await lockRow(db, 'purchase_orders', id);
    const po = await db.purchaseOrder.findUnique({ where: { id } });
    if (!po) throw notFound('Không tìm thấy PO');
    const before = (await db.poAssignment.findMany({ where: { po_id: id }, select: { user_id: true } })).map((r) => Number(r.user_id));
    const want = [...new Set(user_ids)];
    await assign(db, id, want, req.user);
    await db.poAssignment.deleteMany({ where: { po_id: id, user_id: { notIn: want } } });
    const added = want.filter((u) => !before.includes(u));
    await notify(db, added, 'po_assigned', 'purchase_orders', id, `Bạn được giao phụ trách PO ${po.po_number}`);
    return want;
  });
  res.json({ po_id: id, user_ids: result });
}));

// --- Dòng vật tư --------------------------------------------------------------
const LINE_SELECT = Prisma.sql`
  SELECT l.id, l.po_id, l.line_no, l.line_code, l.category_key, l.category_names, l.bom_item_id, l.material_id, l.supplier_name,
    l.purchase_qty, l.contract_qty, l.unit_price, l.contract_date::text AS contract_date, l.lead_time_days,
    l.expected_date::text AS expected_date, l.status, l.is_key_focus, l.contract_done, l.prepayment_done, l.final_payment_done,
    m.code AS material_code, m.name AS material_name, m.spec AS material_spec, m.material AS material_grade, m.unit,
    COALESCE((SELECT SUM(t.qty_delta) FROM stock_transactions t WHERE t.po_line_id = l.id AND t.type = 'inbound'), 0) AS received_qty,
    (SELECT COUNT(*) FROM comments cm WHERE cm.po_line_id = l.id) AS comment_count,
    ${OVERDUE} AS is_overdue,
    l.contract_qty * l.unit_price AS total_amount
  FROM po_lines l
  JOIN materials m ON m.id = l.material_id`;

posRouter.get('/:id/lines', wrap(async (req, res) => {
  const poId = Number(req.params.id);
  await assertPoAccess(req.user, poId);
  const { status, filter, q: search } = req.query;
  const where: Prisma.Sql[] = [Prisma.sql`l.po_id = ${poId}`];
  if (status) where.push(Prisma.sql`l.status = ${String(status)}::line_status`);
  if (filter === 'overdue') where.push(OVERDUE);
  if (filter === 'key_focus') where.push(Prisma.sql`l.is_key_focus`);
  if (search) {
    const like = `%${search}%`;
    where.push(Prisma.sql`(l.line_code ILIKE ${like} OR m.code ILIKE ${like} OR m.name ILIKE ${like})`);
  }
  res.json(await prisma.$queryRaw<Row[]>`${LINE_SELECT} WHERE ${Prisma.join(where, ' AND ')} ORDER BY l.line_no`);
}));

// Mọi bình luận của các dòng trong PO, cũ trước (Gantt đánh dấu ngày có bình luận)
posRouter.get('/:id/comments', wrap(async (req, res) => {
  const poId = Number(req.params.id);
  await assertPoAccess(req.user, poId);
  const rows = await prisma.comment.findMany({
    where: { poLine: { po_id: poId } }, include: { user: { select: { full_name: true } } }, orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
  });
  res.json(rows.map(flattenUser));
}));

posRouter.get('/:id/summary', wrap(async (req, res) => {
  const poId = Number(req.params.id);
  await assertPoAccess(req.user, poId);
  const [s] = await prisma.$queryRaw<Row[]>`
    SELECT COUNT(*) AS line_count,
       COUNT(*) FILTER (WHERE l.status = 'delivered') AS delivered_count,
       COUNT(*) FILTER (WHERE ${OVERDUE}) AS overdue_count,
       COALESCE(SUM(l.contract_qty * l.unit_price), 0) AS total_amount
     FROM po_lines l WHERE l.po_id = ${poId}`;
  const byStatus = await prisma.poLine.groupBy({ by: ['status'], where: { po_id: poId }, _count: { _all: true } });
  const threshold = Number(await getSetting('overdue_threshold', '7'));
  const lines = num(s.line_count);
  const delivered = num(s.delivered_count);
  const overdue = num(s.overdue_count);
  res.json({
    line_count: lines, delivered_count: delivered, overdue_count: overdue, total_amount: num(s.total_amount),
    delivered_ratio: lines ? delivered / lines : 0,
    overdue_ratio: lines ? overdue / lines : 0,
    overdue_threshold: threshold,
    overdue_alert: overdue > threshold, // vượt ngưỡng thì thẻ đỏ
    by_status: Object.fromEntries(byStatus.map((r) => [r.status, r._count._all])),
  });
}));

const lineShape = z.object({
  purchase_qty: z.number().min(0), contract_qty: z.number().min(0), unit_price: z.number().min(0),
  contract_date: isoDate.nullable(), lead_time_days: z.number().int().min(0).nullable(),
  is_key_focus: z.boolean(), contract_done: z.boolean(), prepayment_done: z.boolean(), final_payment_done: z.boolean(),
});

/** Chuỗi "YYYY-MM-DD" → Date (UTC) cho cột `date`. */
const toDate = (v: string | null | undefined) => (v ? new Date(v) : null);

export const linesRouter = Router();
linesRouter.use(authenticate, requireRole('admin', 'purchaser'));

linesRouter.patch('/:id', wrap(async (req, res) => {
  const id = Number(req.params.id);
  await assertLineAccess(req.user, id);
  const b = parse(lineShape.partial().extend({
    status: z.enum(['pending', 'inquiry', 'prototyping', 'in_production']).optional(), // half/delivered do hệ thống đặt
    // Thông tin vật tư, chỉ sửa được ở dòng sinh từ BOM (mỗi dòng có vật tư riêng)
    material_name: z.string().trim().min(1, 'Tên không được trống').optional(),
    material_spec: z.string().trim().nullable().optional(),
    material_grade: z.string().trim().nullable().optional(),
    supplier_name: z.string().trim().max(200).nullable().optional(), // trống = bỏ nhà cung cấp
  }).strict(), req.body);
  if (!Object.keys(b).length) throw bad('Không có gì để sửa');
  const { contract_date, material_name, material_spec, material_grade, supplier_name, ...rest } = b;
  const material: Prisma.MaterialUpdateInput = {};
  if (material_name !== undefined) material.name = material_name;
  if (material_spec !== undefined) material.spec = material_spec || null;
  if (material_grade !== undefined) material.material = material_grade || null;
  const data: Prisma.PoLineUncheckedUpdateInput = { ...rest };
  if (contract_date !== undefined) data.contract_date = toDate(contract_date);
  if (supplier_name !== undefined) data.supplier_name = supplier_name || null;
  const result = await tx(async (db) => {
    await lockRow(db, 'po_lines', id);
    const cur = await db.poLine.findUniqueOrThrow({ where: { id } });
    if (b.status && ['half_delivery', 'delivered'].includes(cur.status))
      throw bad('Dòng đã có hàng nhận, trạng thái do hệ thống quản lý');
    if (Object.keys(material).length) {
      if (!cur.bom_item_id) throw bad('Chỉ sửa được thông tin vật tư của dòng sinh từ BOM');
      await db.material.update({ where: { id: cur.material_id }, data: material });
    }
    await db.poLine.update({ where: { id }, data });
    if (b.status && b.status !== cur.status) {
      await db.poLineStatusHistory.create({
        data: { po_line_id: id, from_status: cur.status, to_status: b.status, user_id: req.user.id },
      });
    }
    if ('contract_qty' in b) await recomputeLineStatus(db, id, req.user.id);
    return db.poLine.findUniqueOrThrow({ where: { id } });
  });
  res.json(formatLine(result));
}));

linesRouter.get('/:id/history', wrap(async (req, res) => {
  const id = Number(req.params.id);
  await assertLineAccess(req.user, id);
  const rows = await prisma.poLineStatusHistory.findMany({
    where: { po_line_id: id }, include: { user: { select: { full_name: true } } }, orderBy: { at: 'asc' },
  });
  res.json(rows.map(flattenUser));
}));

// --- Bình luận và trả lời -----------------------------------------------------------
linesRouter.get('/:id/mentionable', wrap(async (req, res) => {
  const line = await assertLineAccess(req.user, Number(req.params.id));
  res.json(await mentionableUsers(line.po_id));
}));

linesRouter.get('/:id/comments', wrap(async (req, res) => {
  const id = Number(req.params.id);
  await assertLineAccess(req.user, id);
  const rows = (await prisma.comment.findMany({
    where: { po_line_id: id }, include: { user: { select: { full_name: true } } }, orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
  })).map(({ user, ...c }) => ({
    id: c.id, parent_id: c.parent_id, body: c.body, created_at: c.created_at, user_id: c.user_id, full_name: user.full_name,
  }));
  // Trả về cây hai cấp: bình luận gốc kèm replies
  const roots = rows.filter((r) => r.parent_id === null).map((r) => ({ ...r, replies: [] as typeof rows }));
  const byId = new Map(roots.map((r) => [r.id, r]));
  for (const r of rows.filter((x) => x.parent_id !== null)) byId.get(r.parent_id as bigint)?.replies.push(r);
  res.json(roots);
}));

linesRouter.post('/:id/comments', wrap(async (req, res) => {
  const id = Number(req.params.id);
  const line = await assertLineAccess(req.user, id);
  const b = parse(z.object({
    body: z.string().trim().min(1, 'Nội dung trống'), parent_id: z.number().int().nullable().optional(),
  }), req.body);
  const comment = await tx(async (db) => {
    let parentId: bigint | null = null;
    let parentAuthor: number | null = null;
    if (b.parent_id) {
      const p = await db.comment.findUnique({ where: { id: b.parent_id } });
      if (!p || Number(p.po_line_id) !== id) throw bad('Bình luận được trả lời không thuộc dòng này');
      // Trả lời một câu trả lời thì gắn về bình luận gốc (chỉ hai cấp)
      parentId = p.parent_id ?? p.id;
      parentAuthor = Number(p.user_id);
    }
    const c = await db.comment.create({ data: { po_line_id: id, user_id: req.user.id, parent_id: parentId, body: b.body } });
    // Mỗi người nhận một thông báo: được nhắc tên > được trả lời > có bình luận mới
    const mentioned = mentionedIds(b.body, await mentionableUsers(line.po_id, db)).filter((u) => u !== req.user.id);
    await notify(db, mentioned, 'comment_mention', 'comments', c.id,
      `${req.user.full_name} nhắc đến bạn ở dòng ${line.line_code}`);
    const others = (await poStakeholders(db, line.po_id))
      .filter((u) => u !== req.user.id && u !== parentAuthor && !mentioned.includes(u));
    await notify(db, others, 'comment', 'comments', c.id, `${req.user.full_name} bình luận ở dòng ${line.line_code}`);
    if (parentAuthor && parentAuthor !== req.user.id && !mentioned.includes(parentAuthor))
      await notify(db, [parentAuthor], 'comment_reply', 'comments', c.id,
        `${req.user.full_name} trả lời bình luận của bạn ở dòng ${line.line_code}`);
    return c;
  });
  res.status(201).json({ ...comment, full_name: req.user.full_name });
}));
