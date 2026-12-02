import { Router } from 'express';
import {
  prisma,
  Prisma,
  tx,
  wrap,
  parse,
  z,
  authenticate,
  requireRole,
  assertPoAccess,
  assertLineAccess,
  notify,
  lockRow,
  flattenUser,
  bad,
  forbidden,
  notFound,
  HttpError,
  poStakeholders,
  prismaCode,
  publish,
  ymd,
  num,
  isoDate,
  escapeLike,
  likePattern,
  pageOf,
  sendPage,
  type Db,
  type AuthUser,
  type Row,
  idParam,
} from '../core.js';
import type { PoLine } from '../generated/prisma/client.js';
import { recomputeLineStatus } from '../lineStatus.js';
import { mentionableUsers, mentionedIds } from '../mentions.js';
import { STAGES, STAGE_LATE } from '../stageAlerts.js';

export const posRouter = Router();
posRouter.use(authenticate);
// Nhân viên kho không truy cập PO; chỉ xem dòng chờ nhận qua /stock/receivable-lines
posRouter.use(requireRole('admin', 'purchaser'));

/** Mọi trạng thái của dòng PO (enum line_status). */
const STATUSES_ALL = ['pending', 'inquiry', 'prototyping', 'in_production', 'half_delivery', 'delivered'] as const;

/** Quá hạn: đã qua ngày hoàn thành dự kiến (ngày phát hợp đồng + chu kỳ sản xuất) mà chưa giao đủ. */
const OVERDUE = Prisma.sql`(l.expected_date < CURRENT_DATE AND l.status <> 'delivered')`;
/** Sắp đến hạn: chưa giao đủ, còn từ 0 tới N ngày tới ngày hoàn thành dự kiến; N là ngưỡng cảnh báo của PO (due_warning_days). */
const DUE_SOON = Prisma.sql`(l.status <> 'delivered' AND l.expected_date >= CURRENT_DATE
  AND l.expected_date <= CURRENT_DATE + (SELECT p.due_warning_days FROM purchase_orders p WHERE p.id = l.po_id))`;

/** Cột `date` của dòng PO → "YYYY-MM-DD" (giữ định dạng API). */
const formatLine = <T extends Pick<PoLine, 'contract_date' | 'expected_date'>>(l: T) => ({
  ...l,
  contract_date: ymd(l.contract_date),
  expected_date: ymd(l.expected_date),
});

const assigneesOf = (assignments: { user: { id: bigint; full_name: string } }[]) =>
  assignments.map((a) => ({ id: a.user.id, full_name: a.user.full_name })).sort((a, b) => a.full_name.localeCompare(b.full_name));

const withAssignees = { assignments: { include: { user: { select: { id: true, full_name: true } } } } } as const;

// --- Danh sách PO (người mua hàng chỉ thấy PO được giao) ------------------------
/** Điều kiện lọc chung của danh sách PO và thống kê của nó. */
function poWhere(req: { query: Record<string, unknown>; user: AuthUser }): Prisma.PurchaseOrderWhereInput {
  const search = req.query.q ? String(req.query.q) : '';
  const and: Prisma.PurchaseOrderWhereInput[] = [];
  if (req.user.role === 'purchaser') and.push({ assignments: { some: { user_id: req.user.id } } });
  if (search)
    and.push({
      OR: [
        { po_number: { contains: escapeLike(search), mode: 'insensitive' } },
        { customer: { contains: escapeLike(search), mode: 'insensitive' } },
      ],
    });
  if (req.query.status === 'open' || req.query.status === 'closed') and.push({ status: req.query.status });
  if (req.query.unassigned === '1' && req.user.role === 'admin') and.push({ assignments: { none: {} } });
  return { AND: and };
}

/** Cùng bộ lọc với `poWhere`, viết bằng SQL trên bí danh `p` (purchase_orders), để thống kê dòng không phải tải danh sách id
    PO về rồi gửi lại. Hai bên cùng thoát ký tự đặc biệt của LIKE (`escapeLike`), nên khớp nhau. */
function poSqlWhere(req: { query: Record<string, unknown>; user: AuthUser }): Prisma.Sql {
  const and: Prisma.Sql[] = [Prisma.sql`TRUE`];
  if (req.user.role === 'purchaser')
    and.push(Prisma.sql`EXISTS (SELECT 1 FROM po_assignments a WHERE a.po_id = p.id AND a.user_id = ${req.user.id})`);
  if (req.query.q) {
    const like = likePattern(req.query.q);
    and.push(Prisma.sql`(p.po_number ILIKE ${like} OR p.customer ILIKE ${like})`);
  }
  if (req.query.status === 'open' || req.query.status === 'closed') and.push(Prisma.sql`p.status = ${req.query.status}::po_status`);
  if (req.query.unassigned === '1' && req.user.role === 'admin')
    and.push(Prisma.sql`NOT EXISTS (SELECT 1 FROM po_assignments a WHERE a.po_id = p.id)`);
  return Prisma.join(and, ' AND ');
}

/** Số liệu trên toàn bộ PO khớp bộ lọc (không chỉ trang đang tải). */
posRouter.get(
  '/stats',
  wrap(async (req, res) => {
    const where = poWhere(req);
    const [po_count, open_count, unassigned_count, [s]] = await Promise.all([
      prisma.purchaseOrder.count({ where }),
      prisma.purchaseOrder.count({ where: { AND: [where, { status: 'open' }] } }),
      prisma.purchaseOrder.count({ where: { AND: [where, { assignments: { none: {} } }] } }),
      prisma.$queryRaw<Row[]>`
        SELECT COUNT(*) AS line_count,
          COUNT(*) FILTER (WHERE l.status = 'delivered') AS delivered_count,
          COUNT(*) FILTER (WHERE ${OVERDUE}) AS overdue_count,
          COUNT(*) FILTER (WHERE ${DUE_SOON}) AS due_soon_count
        FROM po_lines l WHERE l.po_id IN (SELECT p.id FROM purchase_orders p WHERE ${poSqlWhere(req)})`,
    ]);
    res.json({
      po_count,
      open_count,
      unassigned_count,
      line_count: num(s.line_count),
      delivered_count: num(s.delivered_count),
      overdue_count: num(s.overdue_count),
      due_soon_count: num(s.due_soon_count),
    });
  }),
);

posRouter.get(
  '/',
  wrap(async (req, res) => {
    const page = pageOf(req.query, 500);
    const where = poWhere(req);
    const [pos, total] = await Promise.all([
      prisma.purchaseOrder.findMany({
        where,
        include: withAssignees,
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        take: page.take,
        skip: page.offset,
      }),
      prisma.purchaseOrder.count({ where }),
    ]);
    const counts = pos.length
      ? await prisma.$queryRaw<Row[]>`
        SELECT l.po_id, COUNT(*) AS line_count,
          COUNT(*) FILTER (WHERE l.status = 'delivered') AS delivered_count,
          COUNT(*) FILTER (WHERE ${OVERDUE}) AS overdue_count,
          COUNT(*) FILTER (WHERE ${DUE_SOON}) AS due_soon_count
        FROM po_lines l WHERE l.po_id IN (${Prisma.join(pos.map((p) => p.id))}) GROUP BY l.po_id`
      : [];
    const byPo = new Map(counts.map((c) => [Number(c.po_id), c]));
    sendPage(
      res,
      pos,
      page.limit,
      ({ assignments, ...p }) => {
        const c = byPo.get(Number(p.id));
        return {
          ...p,
          line_count: c?.line_count ?? 0,
          delivered_count: c?.delivered_count ?? 0,
          overdue_count: c?.overdue_count ?? 0,
          due_soon_count: c?.due_soon_count ?? 0,
          assignees: assigneesOf(assignments),
        };
      },
      total,
    );
  }),
);

posRouter.post(
  '/',
  wrap(async (req, res) => {
    const b = parse(
      z.object({
        po_number: z.string().min(1, 'po_number_required'),
        customer: z.string().optional().nullable(),
        note: z.string().optional().nullable(),
        assignee_ids: z.array(z.number().int()).optional(), // chỉ Admin được chỉ định người khác
      }),
      req.body,
    );
    const po = await tx(async (db) => {
      const created = await db.purchaseOrder.create({
        data: { po_number: b.po_number, customer: b.customer ?? null, note: b.note ?? null, created_by: req.user.id },
      });
      // Người mua hàng tự tạo PO: tự giao cho chính mình
      const assignees = req.user.role === 'admin' ? (b.assignee_ids ?? []) : [req.user.id];
      await assign(db, created.id, assignees, req.user);
      return created;
    }).catch((e) => {
      if (prismaCode(e) === 'P2002') throw bad('po_number_taken');
      throw e;
    });
    res.status(201).json(po);
  }),
);

async function assign(db: Db, poId: number | bigint, userIds: number[], actor: AuthUser) {
  if (!userIds.length) return [];
  const valid = await db.user.findMany({ where: { id: { in: userIds }, role: 'purchaser', is_active: true }, select: { id: true } });
  if (valid.length !== new Set(userIds).size) throw bad('assignee_invalid');
  await db.poAssignment.createMany({
    data: valid.map((u) => ({ po_id: poId, user_id: u.id, assigned_by: actor.id })),
    skipDuplicates: true,
  });
  return valid.map((v) => Number(v.id));
}

posRouter.get(
  '/:id',
  wrap(async (req, res) => {
    const id = idParam(req.params.id);
    await assertPoAccess(req.user, id);
    const po = await prisma.purchaseOrder.findUnique({ where: { id }, include: withAssignees });
    if (!po) throw notFound('po_not_found');
    const { assignments, ...rest } = po;
    res.json({ ...rest, assignees: assigneesOf(assignments) });
  }),
);

posRouter.patch(
  '/:id',
  wrap(async (req, res) => {
    const id = idParam(req.params.id);
    await assertPoAccess(req.user, id);
    const b = parse(
      z.object({
        customer: z.string().nullable().optional(),
        note: z.string().nullable().optional(),
        status: z.enum(['open', 'closed']).optional(),
        due_warning_days: z.number().int('warning_days_integer').min(0, 'warning_days_negative').max(365, 'warning_days_max').optional(),
      }),
      req.body,
    );
    if (!Object.keys(b).length) throw bad('nothing_to_update');
    // Ngưỡng cảnh báo sắp đến hạn chỉ Admin đổi; các trường khác người mua hàng được giao vẫn sửa được
    if (b.due_warning_days !== undefined && req.user.role !== 'admin') throw forbidden();
    const row = await tx(async (db) => {
      await lockRow(db, 'purchase_orders', id);
      const cur = await db.purchaseOrder.findUnique({ where: { id } });
      if (!cur) throw notFound('po_not_found');
      const updated = await db.purchaseOrder.update({ where: { id }, data: b });
      return updated;
    });
    res.json(row);
  }),
);

// --- Giao việc (Admin): đặt lại toàn bộ danh sách người phụ trách -------------------
posRouter.put(
  '/:id/assignments',
  requireRole('admin'),
  wrap(async (req, res) => {
    const id = idParam(req.params.id);
    const { user_ids } = parse(z.object({ user_ids: z.array(z.number().int()) }), req.body);
    const result = await tx(async (db) => {
      await lockRow(db, 'purchase_orders', id);
      const po = await db.purchaseOrder.findUnique({ where: { id } });
      if (!po) throw notFound('po_not_found');
      const before = (await db.poAssignment.findMany({ where: { po_id: id }, select: { user_id: true } })).map((r) => Number(r.user_id));
      const want = [...new Set(user_ids)];
      await assign(db, id, want, req.user);
      await db.poAssignment.deleteMany({ where: { po_id: id, user_id: { notIn: want } } });
      const added = want.filter((u) => !before.includes(u));
      await notify(db, added, 'po_assigned', 'purchase_orders', id, `Bạn được giao phụ trách PO ${po.po_number}`);
      return want;
    });
    res.json({ po_id: id, user_ids: result });
  }),
);

// --- Dòng vật tư --------------------------------------------------------------
/** Dòng PO kèm số liệu: tồn kho của vật tư (tổng và từng chỗ còn hàng), số đã nhận, số bình luận, quá hạn / sắp đến hạn.
    Lọc dòng trước (`where` trên `l` = po_lines, `m` = materials), rồi chỉ gom tồn, số đã nhận và bình luận của các dòng đó,
    mỗi thứ một lần. */
const lineSelect = (where: Prisma.Sql[]) => Prisma.sql`
  WITH sel AS (
    SELECT l.* FROM po_lines l JOIN materials m ON m.id = l.material_id WHERE ${Prisma.join(where, ' AND ')}
  ),
  -- Tồn theo từng chỗ (bảng cộng dồn stock_balances), chỉ các chỗ còn hàng, chỉ vật tư của các dòng đã lọc
  bal AS (
    SELECT b.material_id, b.location_id, b.position, b.qty
    FROM stock_balances b WHERE b.material_id IN (SELECT material_id FROM sel) AND b.qty <> 0
  ),
  stock AS (
    SELECT b.material_id, SUM(b.qty) AS qty,
      json_agg(json_build_object('location', loc.code, 'position', b.position, 'qty', b.qty) ORDER BY loc.code, b.position) AS places
    FROM bal b JOIN locations loc ON loc.id = b.location_id GROUP BY b.material_id
  ),
  recv AS (
    SELECT t.po_line_id, SUM(t.qty_delta) AS qty FROM stock_transactions t
    WHERE t.type = 'inbound' AND t.po_line_id IN (SELECT id FROM sel) GROUP BY t.po_line_id
  ),
  cmt AS (
    SELECT c.po_line_id, COUNT(*) AS n FROM comments c WHERE c.po_line_id IN (SELECT id FROM sel) GROUP BY c.po_line_id
  )
  SELECT l.id, l.po_id, l.line_no, l.line_code, l.category_key, l.category_names, l.bom_item_id, l.material_id, l.supplier_name,
    l.purchase_qty, l.contract_qty, l.unit_price, l.contract_date::text AS contract_date, l.lead_time_days,
    l.expected_date::text AS expected_date, l.status, l.is_key_focus, l.contract_done, l.prepayment_done, l.final_payment_done,
    l.drawing_no, l.qty_per_set, l.price_compare_url, l.is_confirmed, l.note, l.code_change_log,
    -- Ngày thực tế nhận đủ hàng: lần gần nhất dòng chuyển sang delivered (chỉ khi đang ở trạng thái đó)
    CASE WHEN l.status = 'delivered' THEN (SELECT MAX(h.at) FROM po_line_status_history h WHERE h.po_line_id = l.id AND h.to_status = 'delivered') END AS actual_done_at,
    -- Tồn kho của vật tư (mọi chỗ, không riêng dòng này): tổng và từng chỗ còn hàng
    COALESCE(st.qty, 0) AS stock_qty,
    COALESCE(st.places, '[]'::json) AS stock_places,
    m.code AS material_code, m.name AS material_name, m.spec AS material_spec, m.material AS material_grade, m.unit,
    COALESCE(rv.qty, 0) AS received_qty,
    COALESCE(cm.n, 0) AS comment_count,
    ${OVERDUE} AS is_overdue,
    ${DUE_SOON} AS is_due_soon,
    l.contract_qty * l.unit_price AS total_amount
  FROM sel l
  JOIN materials m ON m.id = l.material_id
  LEFT JOIN stock st ON st.material_id = l.material_id
  LEFT JOIN recv rv ON rv.po_line_id = l.id
  LEFT JOIN cmt cm ON cm.po_line_id = l.id
  ORDER BY l.line_no`;

posRouter.get(
  '/:id/lines',
  wrap(async (req, res) => {
    const poId = idParam(req.params.id);
    await assertPoAccess(req.user, poId);
    const {
      status,
      filter,
      q: search,
    } = parse(
      z.object({
        status: z.enum(STATUSES_ALL).or(z.literal('')).optional(),
        filter: z.string().optional(),
        q: z.string().optional(),
      }),
      req.query,
    );
    const where: Prisma.Sql[] = [Prisma.sql`l.po_id = ${poId}`];
    if (status) where.push(Prisma.sql`l.status = ${status}::line_status`);
    if (filter === 'overdue') where.push(OVERDUE);
    if (filter === 'due_soon') where.push(DUE_SOON);
    if (filter === 'key_focus') where.push(Prisma.sql`l.is_key_focus`);
    if (search) {
      const like = likePattern(search);
      where.push(Prisma.sql`(l.line_code ILIKE ${like} OR m.code ILIKE ${like} OR m.name ILIKE ${like})`);
    }
    res.json(await prisma.$queryRaw<Row[]>(lineSelect(where)));
  }),
);

// Mọi bình luận của các dòng trong PO, cũ trước (Gantt đánh dấu ngày có bình luận)
posRouter.get(
  '/:id/comments',
  wrap(async (req, res) => {
    const poId = idParam(req.params.id);
    await assertPoAccess(req.user, poId);
    const rows = await prisma.comment.findMany({
      where: { poLine: { po_id: poId } },
      include: { user: { select: { full_name: true } } },
      orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
    });
    res.json(rows.map(flattenUser));
  }),
);

// Tiến độ giai đoạn làm mẫu của các dòng trong PO (chỉ dòng đã có dữ liệu): kế hoạch và thực tế, ngày "YYYY-MM-DD"
posRouter.get(
  '/:id/timeline',
  wrap(async (req, res) => {
    const poId = idParam(req.params.id);
    await assertPoAccess(req.user, poId);
    const rows = await prisma.poLineStage.findMany({ where: { poLine: { po_id: poId } } });
    const byLine = new Map<number, typeof rows>();
    for (const r of rows) byLine.set(Number(r.po_line_id), [...(byLine.get(Number(r.po_line_id)) ?? []), r]);
    res.json(
      [...byLine].map(([po_line_id, list]) => ({
        po_line_id,
        stages: list
          .sort((a, b) => STAGES.indexOf(a.stage as never) - STAGES.indexOf(b.stage as never))
          .map((r) => ({
            stage: r.stage,
            planned_start: ymd(r.planned_start),
            planned_end: ymd(r.planned_end),
            actual_start: ymd(r.actual_start),
            actual_end: ymd(r.actual_end),
          })),
      })),
    );
  }),
);

posRouter.get(
  '/:id/summary',
  wrap(async (req, res) => {
    const poId = idParam(req.params.id);
    await assertPoAccess(req.user, poId);
    const [s] = await prisma.$queryRaw<Row[]>`
    SELECT COUNT(*) AS line_count,
       COUNT(*) FILTER (WHERE l.status = 'delivered') AS delivered_count,
       COUNT(*) FILTER (WHERE ${OVERDUE}) AS overdue_count,
       COUNT(*) FILTER (WHERE ${DUE_SOON}) AS due_soon_count,
       COALESCE(SUM(l.contract_qty * l.unit_price), 0) AS total_amount,
       (SELECT COUNT(*) FROM po_line_stages s JOIN po_lines sl ON sl.id = s.po_line_id WHERE sl.po_id = ${poId} AND ${STAGE_LATE}) AS stage_late_count
     FROM po_lines l WHERE l.po_id = ${poId}`;
    const byStatus = await prisma.poLine.groupBy({ by: ['status'], where: { po_id: poId }, _count: { _all: true } });
    const { due_warning_days } = await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: poId }, select: { due_warning_days: true } });
    const lines = num(s.line_count);
    const delivered = num(s.delivered_count);
    const overdue = num(s.overdue_count);
    res.json({
      line_count: lines,
      delivered_count: delivered,
      overdue_count: overdue,
      total_amount: num(s.total_amount),
      delivered_ratio: lines ? delivered / lines : 0,
      overdue_ratio: lines ? overdue / lines : 0,
      due_soon_count: num(s.due_soon_count),
      due_warning_days,
      stage_late_count: num(s.stage_late_count),
      by_status: Object.fromEntries(byStatus.map((r) => [r.status, r._count._all])),
    });
  }),
);

const lineShape = z.object({
  purchase_qty: z.number().min(0),
  contract_qty: z.number().min(0),
  unit_price: z.number().min(0),
  contract_date: isoDate.nullable(),
  lead_time_days: z.number().int().min(0).nullable(),
  is_key_focus: z.boolean(),
  contract_done: z.boolean(),
  prepayment_done: z.boolean(),
  final_payment_done: z.boolean(),
});

/** Chuỗi "YYYY-MM-DD" → Date (UTC) cho cột `date`. */
const toDate = (v: string | null | undefined) => (v ? new Date(v) : null);

export const linesRouter = Router();
linesRouter.use(authenticate, requireRole('admin', 'purchaser'));

/** Các trường sửa được của một dòng (modal "Sửa dòng", bảng tính, bước thanh toán, Key Focus). */
const linePatchShape = lineShape.partial().extend({
  status: z.enum(['pending', 'inquiry', 'prototyping', 'in_production']).optional(), // half/delivered do hệ thống đặt
  // Thông tin vật tư, chỉ sửa được ở dòng sinh từ BOM (mỗi dòng có vật tư riêng)
  material_name: z.string().trim().min(1, 'material_name_required').optional(),
  material_spec: z.string().trim().nullable().optional(),
  material_grade: z.string().trim().nullable().optional(),
  supplier_name: z.string().trim().max(200).nullable().optional(), // trống = bỏ nhà cung cấp
  // Cột nhập tay của chế độ Bảng tính; chữ trống = bỏ giá trị
  drawing_no: z.string().trim().max(200).nullable().optional(),
  qty_per_set: z.number().min(0).nullable().optional(),
  price_compare_url: z
    .string()
    .trim()
    .max(2000)
    .refine((v) => !v || /^https?:\/\/\S+$/i.test(v), 'link_invalid')
    .nullable()
    .optional(),
  is_confirmed: z.boolean().optional(),
  note: z.string().trim().max(2000).nullable().optional(),
  code_change_log: z.string().trim().max(2000).nullable().optional(),
});
const linePatch = linePatchShape.strict();
type LinePatch = z.infer<typeof linePatch>;

/** Đồng bộ hai chiều với BOM: tên, quy cách, chất liệu sửa ở dòng thì ghi lại vào marker của nó (item.data.name/spec/mat),
    để lần cập nhật dòng từ BOM sau đó không ghi đè. Marker đã bị xóa khỏi BOM thì bỏ qua. */
async function writeBackToBom(db: Db, poId: bigint, itemId: string, m: { name: string; spec: string | null; material: string | null }) {
  const ws = await db.bomWorkspace.findUnique({ where: { po_id: poId }, select: { state: true } });
  const state = ws?.state as { items?: { id?: unknown; data?: Record<string, unknown> }[] } | null;
  const item = Array.isArray(state?.items) ? state.items.find((i) => i?.id === itemId) : undefined;
  if (!item) return;
  item.data = { ...item.data, name: m.name, spec: m.spec ?? '', mat: m.material ?? '' };
  await db.bomWorkspace.update({ where: { po_id: poId }, data: { state: state as Prisma.InputJsonObject, updated_at: new Date() } });
  await publish(db, { type: 'bom', po: Number(poId), origin: null });
}

/** Ghi thay đổi của một dòng trong transaction `db`; người gọi đã kiểm tra quyền với dòng.
    `poLocked`: người gọi đã khóa PO của dòng (lưu bảng tính khóa một lần cho mọi dòng). */
async function applyLinePatch(db: Db, user: AuthUser, id: number, b: LinePatch, { poLocked = false } = {}) {
  if (!Object.keys(b).length) throw bad('nothing_to_update');
  const {
    contract_date,
    material_name,
    material_spec,
    material_grade,
    supplier_name,
    drawing_no,
    price_compare_url,
    note,
    code_change_log,
    ...rest
  } = b;
  const material: Prisma.MaterialUpdateInput = {};
  if (material_name !== undefined) material.name = material_name;
  if (material_spec !== undefined) material.spec = material_spec || null;
  if (material_grade !== undefined) material.material = material_grade || null;
  const data: Prisma.PoLineUncheckedUpdateInput = { ...rest };
  if (contract_date !== undefined) data.contract_date = toDate(contract_date);
  if (supplier_name !== undefined) data.supplier_name = supplier_name || null;
  if (drawing_no !== undefined) data.drawing_no = drawing_no || null;
  if (price_compare_url !== undefined) data.price_compare_url = price_compare_url || null;
  if (note !== undefined) data.note = note || null;
  if (code_change_log !== undefined) data.code_change_log = code_change_log || null;
  // Khóa PO trước rồi mới tới dòng, cùng thứ tự với lưu BOM và cập nhật dòng từ BOM (routes/bom.ts), để không khóa chéo
  if (!poLocked) {
    const { po_id } = await db.poLine.findUniqueOrThrow({ where: { id }, select: { po_id: true } });
    await lockRow(db, 'purchase_orders', Number(po_id));
  }
  await lockRow(db, 'po_lines', id);
  const cur = await db.poLine.findUniqueOrThrow({ where: { id } });
  if (b.status && ['half_delivery', 'delivered'].includes(cur.status)) throw bad('line_status_locked');
  if (Object.keys(material).length) {
    if (!cur.bom_item_id) throw bad('material_not_from_bom');
    const m = await db.material.update({
      where: { id: cur.material_id },
      data: material,
      select: { name: true, spec: true, material: true },
    });
    await writeBackToBom(db, cur.po_id, cur.bom_item_id, m);
  }
  await db.poLine.update({ where: { id }, data });
  if (b.status && b.status !== cur.status) {
    await db.poLineStatusHistory.create({
      data: { po_line_id: id, from_status: cur.status, to_status: b.status, user_id: user.id },
    });
  }
  if ('contract_qty' in b) await recomputeLineStatus(db, id, user.id);
  return db.poLine.findUniqueOrThrow({ where: { id } });
}

linesRouter.patch(
  '/:id',
  wrap(async (req, res) => {
    const id = idParam(req.params.id);
    await assertLineAccess(req.user, id);
    const b = parse(linePatch, req.body);
    res.json(formatLine(await tx((db) => applyLinePatch(db, req.user, id, b))));
  }),
);

/** Lỗi của một dòng khi lưu nhiều dòng: giữ mã lỗi, thêm mã dòng (`params.line`). */
const lineError = (e: unknown, line: string) =>
  e instanceof HttpError ? new HttpError(400, e.code, { ...e.params, line }, `Dòng ${line}: ${e.message}`) : e;

/* Bảng tính: lưu một lượt mọi thay đổi trên nhiều dòng của một PO, trong một transaction: có một dòng lỗi thì không dòng nào
   được ghi, lỗi báo kèm mã dòng. Cùng quy tắc với PATCH /lines/:id. */
posRouter.patch(
  '/:id/lines',
  wrap(async (req, res) => {
    const poId = idParam(req.params.id);
    await assertPoAccess(req.user, poId);
    const { changes: raw } = parse(
      z
        .object({
          changes: z
            .array(z.object({ id: z.number().int() }).passthrough())
            .min(1, 'nothing_to_save')
            .max(2000),
        })
        .strict(),
      req.body,
    );
    if (new Set(raw.map((c) => c.id)).size !== raw.length) throw bad('line_duplicated');
    const lines = await prisma.poLine.findMany({
      where: { po_id: poId, id: { in: raw.map((c) => c.id) } },
      select: { id: true, line_code: true },
    });
    const codeOf = new Map(lines.map((l) => [Number(l.id), l.line_code]));
    if (raw.some((c) => !codeOf.has(c.id))) throw bad('line_not_in_po');
    // Kiểm tra từng dòng riêng để lỗi ghi mã dòng thay vì vị trí trong mảng
    const changes = raw.map(({ id, ...body }) => {
      try {
        return { id, ...parse(linePatch, body) };
      } catch (e) {
        throw lineError(e, codeOf.get(id)!);
      }
    });
    await tx(async (db) => {
      // Khóa PO một lần (mọi dòng đều thuộc PO này), rồi khóa dòng theo thứ tự id để hai lượt lưu không chờ nhau vòng tròn
      await lockRow(db, 'purchase_orders', poId);
      for (const { id, ...b } of [...changes].sort((x, y) => x.id - y.id)) {
        try {
          await applyLinePatch(db, req.user, id, b, { poLocked: true });
        } catch (e) {
          throw lineError(e, codeOf.get(id)!);
        }
      }
    });
    res.json({ updated: changes.length });
  }),
);

// Ghi tiến độ các giai đoạn làm mẫu (thay toàn bộ); chỉ khi dòng đang ở trạng thái Đang làm mẫu. Mảng rỗng = xóa hết.
const dateField = isoDate.nullable();
const stagesBody = z
  .object({
    stages: z
      .array(
        z
          .object({
            stage: z.enum(STAGES),
            planned_start: dateField,
            planned_end: dateField,
            actual_start: dateField,
            actual_end: dateField,
          })
          .strict(),
      )
      .max(STAGES.length),
  })
  .strict();

linesRouter.put(
  '/:id/stages',
  wrap(async (req, res) => {
    const id = idParam(req.params.id);
    const line = await assertLineAccess(req.user, id);
    const { stages } = parse(stagesBody, req.body);
    if (new Set(stages.map((s) => s.stage)).size !== stages.length) throw bad('stage_duplicated');
    for (const s of stages) {
      if (
        (s.planned_start && s.planned_end && s.planned_start > s.planned_end) ||
        (s.actual_start && s.actual_end && s.actual_start > s.actual_end)
      )
        throw bad('stage_range_invalid');
    }
    await tx(async (db) => {
      await lockRow(db, 'purchase_orders', Number(line.po_id));
      await lockRow(db, 'po_lines', id);
      const cur = await db.poLine.findUniqueOrThrow({ where: { id }, select: { status: true } });
      if (cur.status !== 'prototyping') throw bad('line_not_prototyping');
      // Giữ mốc "đã báo trễ" nếu ngày dự kiến kết thúc không đổi, để lưu lại không làm báo lặp
      const old = new Map((await db.poLineStage.findMany({ where: { po_line_id: id } })).map((r) => [r.stage, r]));
      await db.poLineStage.deleteMany({ where: { po_line_id: id } });
      await db.poLineStage.createMany({
        data: stages
          .filter((s) => s.planned_start || s.planned_end || s.actual_start || s.actual_end)
          .map((s) => {
            const prev = old.get(s.stage);
            return {
              po_line_id: id,
              stage: s.stage,
              planned_start: toDate(s.planned_start),
              planned_end: toDate(s.planned_end),
              actual_start: toDate(s.actual_start),
              actual_end: toDate(s.actual_end),
              late_notified_at: prev && ymd(prev.planned_end) === s.planned_end ? prev.late_notified_at : null,
            };
          }),
      });
      await publish(db, { type: 'stages', po: Number(line.po_id), line: id });
    });
    res.json({ po_line_id: id, stages });
  }),
);

// Thao tác nhanh: bắt đầu hoặc xong một giai đoạn hôm nay (chỉ ghi ngày còn trống; xong thì cũng ghi ngày bắt đầu nếu thiếu)
linesRouter.post(
  '/:id/stages/:stage/:action',
  wrap(async (req, res) => {
    const id = idParam(req.params.id);
    const line = await assertLineAccess(req.user, id);
    const { stage, action } = parse(z.object({ stage: z.enum(STAGES), action: z.enum(['start', 'finish']) }), req.params);
    const row = await tx(async (db) => {
      await lockRow(db, 'purchase_orders', Number(line.po_id));
      await lockRow(db, 'po_lines', id);
      const cur = await db.poLine.findUniqueOrThrow({ where: { id }, select: { status: true } });
      if (cur.status !== 'prototyping') throw bad('line_not_prototyping');
      // Ngày theo giờ Việt Nam (người dùng bấm lúc 6h sáng thì vẫn là hôm nay, không phải hôm qua theo UTC)
      const today = new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }));
      const prev = await db.poLineStage.findUnique({ where: { po_line_id_stage: { po_line_id: id, stage } } });
      const actual_start = prev?.actual_start ?? today;
      if (actual_start > today) throw bad('stage_range_invalid'); // ngày bắt đầu nhập trước nằm trong tương lai
      const actual_end = action === 'finish' ? (prev?.actual_end ?? today) : (prev?.actual_end ?? null);
      const saved = await db.poLineStage.upsert({
        where: { po_line_id_stage: { po_line_id: id, stage } },
        create: { po_line_id: id, stage, actual_start, actual_end },
        update: { actual_start, actual_end },
      });
      await publish(db, { type: 'stages', po: Number(line.po_id), line: id });
      return saved;
    });
    res.json({ stage, actual_start: ymd(row.actual_start), actual_end: ymd(row.actual_end) });
  }),
);

linesRouter.get(
  '/:id/history',
  wrap(async (req, res) => {
    const id = idParam(req.params.id);
    await assertLineAccess(req.user, id);
    const rows = await prisma.poLineStatusHistory.findMany({
      where: { po_line_id: id },
      include: { user: { select: { full_name: true } } },
      orderBy: { at: 'asc' },
    });
    res.json(rows.map(flattenUser));
  }),
);

// --- Bình luận và trả lời -----------------------------------------------------------
linesRouter.get(
  '/:id/mentionable',
  wrap(async (req, res) => {
    const line = await assertLineAccess(req.user, idParam(req.params.id));
    res.json(await mentionableUsers(line.po_id));
  }),
);

linesRouter.get(
  '/:id/comments',
  wrap(async (req, res) => {
    const id = idParam(req.params.id);
    await assertLineAccess(req.user, id);
    const rows = (
      await prisma.comment.findMany({
        where: { po_line_id: id },
        include: { user: { select: { full_name: true } } },
        orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
      })
    ).map(({ user, ...c }) => ({
      id: c.id,
      parent_id: c.parent_id,
      body: c.body,
      created_at: c.created_at,
      user_id: c.user_id,
      full_name: user.full_name,
    }));
    // Trả về cây hai cấp: bình luận gốc kèm replies
    const roots = rows.filter((r) => r.parent_id === null).map((r) => ({ ...r, replies: [] as typeof rows }));
    const byId = new Map(roots.map((r) => [r.id, r]));
    for (const r of rows.filter((x) => x.parent_id !== null)) byId.get(r.parent_id as bigint)?.replies.push(r);
    res.json(roots);
  }),
);

linesRouter.post(
  '/:id/comments',
  wrap(async (req, res) => {
    const id = idParam(req.params.id);
    const line = await assertLineAccess(req.user, id);
    const b = parse(
      z.object({
        body: z.string().trim().min(1, 'comment_empty').max(5000, 'comment_too_long'),
        parent_id: z.number().int().nullable().optional(),
      }),
      req.body,
    );
    const comment = await tx(async (db) => {
      let parentId: bigint | null = null;
      let parentAuthor: number | null = null;
      if (b.parent_id) {
        const p = await db.comment.findUnique({ where: { id: b.parent_id } });
        if (!p || Number(p.po_line_id) !== id) throw bad('comment_parent_invalid');
        // Trả lời một câu trả lời thì gắn về bình luận gốc (chỉ hai cấp)
        parentId = p.parent_id ?? p.id;
        parentAuthor = Number(p.user_id);
      }
      const c = await db.comment.create({ data: { po_line_id: id, user_id: req.user.id, parent_id: parentId, body: b.body } });
      // Mỗi người nhận một thông báo: được nhắc tên > được trả lời > có bình luận mới
      const mentioned = mentionedIds(b.body, await mentionableUsers(line.po_id, db)).filter((u) => u !== req.user.id);
      await notify(db, mentioned, 'comment_mention', 'comments', c.id, `${req.user.full_name} nhắc đến bạn ở dòng ${line.line_code}`);
      const others = (await poStakeholders(db, line.po_id)).filter(
        (u) => u !== req.user.id && u !== parentAuthor && !mentioned.includes(u),
      );
      await notify(db, others, 'comment', 'comments', c.id, `${req.user.full_name} bình luận ở dòng ${line.line_code}`);
      if (parentAuthor && parentAuthor !== req.user.id && !mentioned.includes(parentAuthor))
        await notify(
          db,
          [parentAuthor],
          'comment_reply',
          'comments',
          c.id,
          `${req.user.full_name} trả lời bình luận của bạn ở dòng ${line.line_code}`,
        );
      await publish(db, { type: 'comments', po: Number(line.po_id), line: id });
      return c;
    });
    res.status(201).json({ ...comment, full_name: req.user.full_name });
  }),
);
