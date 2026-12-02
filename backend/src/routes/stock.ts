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
  assertLineAccess,
  lineWithPo,
  notify,
  bad,
  notFound,
  advisoryLock,
  likePattern,
  lockRow,
  purchaserScope,
  num,
  pageOf,
  sendPage,
  type AuthUser,
  type Db,
  type Row,
  idParam,
} from '../core.js';
import { recomputeLineStatus } from '../lineStatus.js';

export const stockRouter = Router();
stockRouter.use(authenticate);

const lockMaterial = (db: Db, materialId: number | bigint) => advisoryLock(db, 1, Number(materialId));

/** Tồn tại một chỗ: vị trí kho + vị trí cụ thể (null = hàng chưa ghi vị trí cụ thể). */
async function balance(db: Db, materialId: number, locationId: number, position: string | null): Promise<Prisma.Decimal> {
  const row = await db.stockBalance.findUnique({
    where: { material_id_location_id_position_key: { material_id: materialId, location_id: locationId, position_key: position ?? '' } },
    select: { qty: true },
  });
  return row?.qty ?? new Prisma.Decimal(0);
}

/** Tổng tồn của vật tư ở mọi chỗ. */
async function materialTotal(db: Db, materialId: number | bigint): Promise<Prisma.Decimal> {
  const agg = await db.stockBalance.aggregate({ where: { material_id: materialId }, _sum: { qty: true } });
  return agg._sum.qty ?? new Prisma.Decimal(0);
}

/** Tên vị trí cụ thể gõ tay: chuẩn hóa dấu và khoảng trắng để cùng một chỗ không thành hai dòng tồn. */
const positionText = z
  .string('position_required')
  .transform((s) => s.normalize('NFC').trim().replace(/\s+/g, ' '))
  .pipe(z.string().max(200));

/** Chỗ đã từng ghi với cùng tên (không phân biệt hoa thường) thì dùng lại cách viết cũ. */
async function knownPosition(db: Db, materialId: number | bigint, locationId: number, position: string) {
  const [found] = await db.$queryRaw<{ position: string }[]>`
    SELECT position FROM stock_transactions
     WHERE material_id = ${materialId} AND location_id = ${locationId} AND lower(position) = lower(${position})
     ORDER BY id LIMIT 1`;
  return found?.position ?? position;
}

async function checkMaterialLocation(db: Db, materialId: number, locationId: number) {
  const m = await db.material.findUnique({ where: { id: materialId }, select: { id: true, code: true, min_qty: true } });
  if (!m) throw bad('material_missing');
  const l = await db.location.findFirst({ where: { id: locationId, is_active: true }, select: { id: true } });
  if (!l) throw bad('location_invalid');
  return m;
}

const like = likePattern;

/** `?material_id=`: số nguyên dương; giá trị sai trả 400 thay vì lọt xuống SQL. */
const materialQuery = (query: unknown) =>
  parse(z.object({ material_id: z.coerce.number().int().positive().optional() }), query).material_id;

/** Kho chỉ cần dòng PO tồn tại (không đọc dữ liệu PO); các vai trò khác phải được giao PO đó. */
const lineForStock = (user: AuthUser, lineId: number, db: Db) =>
  user.role === 'warehouse' ? lineWithPo(lineId, db) : assertLineAccess(user, lineId, db);

// --- Dòng PO chờ nhận (không có giá, nhà cung cấp, thanh toán) -----------------------
// Người mua hàng: chỉ PO được giao. Nhân viên kho và Admin: mọi PO.
stockRouter.get(
  '/receivable-lines',
  wrap(async (req, res) => {
    const where: Prisma.Sql[] = [Prisma.sql`l.status <> 'delivered'`, Prisma.sql`p.status = 'open'`];
    if (req.query.q) {
      const s = like(req.query.q);
      where.push(Prisma.sql`(l.line_code ILIKE ${s} OR m.code ILIKE ${s} OR m.name ILIKE ${s} OR p.po_number ILIKE ${s})`);
    }
    const materialId = materialQuery(req.query);
    if (materialId) where.push(Prisma.sql`l.material_id = ${materialId}`);
    const page = pageOf(req.query, 300);
    sendPage(
      res,
      await prisma.$queryRaw<Row[]>`
    SELECT l.id, l.line_code, p.po_number, l.material_id, m.code AS material_code, m.name AS material_name, m.unit,
       l.contract_qty,
       COALESCE((SELECT SUM(t.qty_delta) FROM stock_transactions t WHERE t.po_line_id = l.id AND t.type = 'inbound'), 0) AS received_qty
     FROM po_lines l JOIN purchase_orders p ON p.id = l.po_id JOIN materials m ON m.id = l.material_id
     WHERE ${Prisma.join(where, ' AND ')} ${purchaserScope(req.user)} ORDER BY p.po_number, l.line_no LIMIT ${page.take} OFFSET ${page.offset}`,
      page.limit,
    );
  }),
);

// --- Dòng PO của một vật tư để gắn khi xuất kho (kể cả dòng đã nhận đủ; không có giá) ----
stockRouter.get(
  '/material-lines',
  wrap(async (req, res) => {
    const { material_id } = parse(z.object({ material_id: z.coerce.number().int() }), req.query);
    res.json(
      await prisma.$queryRaw<Row[]>`
    SELECT l.id, l.line_code, p.po_number
     FROM po_lines l JOIN purchase_orders p ON p.id = l.po_id
     WHERE l.material_id = ${material_id} ${purchaserScope(req.user)} ORDER BY p.po_number, l.line_no LIMIT 300`,
    );
  }),
);

// --- Một vật tư: thông tin, tồn theo vị trí, ngưỡng (mở bằng QR hoặc tìm kiếm) ----------
stockRouter.get(
  '/material',
  wrap(async (req, res) => {
    const q = parse(z.object({ id: z.coerce.number().int().optional(), code: z.string().trim().min(1).optional() }), req.query);
    if (q.id === undefined && !q.code) throw bad('material_code_required');
    // So mã không phân biệt hoa thường (trùng khít thì ưu tiên)
    const match = q.id !== undefined ? Prisma.sql`m.id = ${q.id}` : Prisma.sql`lower(m.code) = lower(${q.code})`;
    const [material] = await prisma.$queryRaw<Row[]>`
    SELECT m.id, m.code, m.name, m.spec, m.material, m.unit, m.image_url, m.min_qty,
       -- Đã nhập kho theo dòng PO ít nhất một lần: điều kiện để kiểm kê
       EXISTS (SELECT 1 FROM stock_transactions t WHERE t.material_id = m.id AND t.type = 'inbound') AS received
     FROM materials m
     WHERE ${match} ORDER BY (m.code = ${q.code ?? ''}) DESC, m.id LIMIT 1`;
    if (!material) throw q.code ? notFound('material_code_not_found', { code: q.code }) : notFound('material_not_found');
    const balances = await prisma.$queryRaw<Row[]>`
    SELECT b.location_id, loc.code AS location_code, b.position, b.qty
     FROM inventory_balances b JOIN locations loc ON loc.id = b.location_id
     WHERE b.material_id = ${material.id} ORDER BY loc.code, b.position NULLS FIRST`;
    const total = balances.reduce((sum, b) => sum.plus(b.qty), new Prisma.Decimal(0)); // cộng bằng Decimal để không lệch số lẻ
    res.json({ ...material, balances, total_qty: total, is_low: material.min_qty !== null && total.lte(material.min_qty) });
  }),
);

// --- Tồn kho -----------------------------------------------------------------------
// Mỗi dòng là một chỗ để vật tư. Mặc định chỉ gồm vật tư "trong kho": đã có biến động kho (xuất hết thì còn một dòng 0)
// hoặc đã đặt ngưỡng (chưa từng nhập vẫn hiện một dòng 0, chưa có vị trí). `?all=1` thêm các vật tư còn lại, mỗi vật tư một dòng;
// `?level=unstocked` chỉ lấy các vật tư còn lại đó. `low` và `empty` chỉ xét vật tư trong kho.
stockRouter.get(
  '/balances',
  wrap(async (req, res) => {
    const stocked = Prisma.sql`(b.material_id IS NOT NULL OR m.min_qty IS NOT NULL)`;
    const where: Prisma.Sql[] = [
      req.query.level === 'unstocked' ? Prisma.sql`NOT ${stocked}` : req.query.all === '1' ? Prisma.sql`TRUE` : stocked,
    ];
    if (req.query.q) {
      const s = like(req.query.q);
      where.push(Prisma.sql`(m.code ILIKE ${s} OR m.name ILIKE ${s} OR loc.code ILIKE ${s} OR b.position ILIKE ${s})`);
    }
    const materialId = materialQuery(req.query);
    if (materialId) where.push(Prisma.sql`m.id = ${materialId}`);
    // low: vật tư có tổng tồn chạm ngưỡng; empty: chỗ đang hết hàng (lọc trên máy chủ để đúng khi chia trang)
    if (req.query.level === 'low') {
      where.push(
        Prisma.sql`m.min_qty IS NOT NULL AND (SELECT COALESCE(SUM(qty), 0) FROM inventory_balances x WHERE x.material_id = m.id) <= m.min_qty`,
      );
    } else if (req.query.level === 'empty') where.push(stocked, Prisma.sql`COALESCE(b.qty, 0) = 0`);
    const page = pageOf(req.query, 1000);
    const from = Prisma.sql`
     FROM materials m
     LEFT JOIN inventory_balances b ON b.material_id = m.id
     LEFT JOIN locations loc ON loc.id = b.location_id
     WHERE ${Prisma.join(where, ' AND ')}`;
    const [rows, [count]] = await Promise.all([
      prisma.$queryRaw<Row[]>`
      SELECT m.id AS material_id, m.code AS material_code, m.name AS material_name, m.unit,
         b.location_id, loc.code AS location_code, b.position, COALESCE(b.qty, 0) AS qty,
         m.min_qty,
         (SELECT COALESCE(SUM(qty), 0) FROM inventory_balances x WHERE x.material_id = m.id) AS total_qty,
         (COALESCE(b.qty, 0) = 0 AND ${stocked}) AS is_empty
       ${from}
       ORDER BY m.code, loc.code, b.position NULLS FIRST LIMIT ${page.take} OFFSET ${page.offset}`,
      prisma.$queryRaw<Row[]>`SELECT COUNT(*) AS n ${from}`,
    ]);
    sendPage(res, rows, page.limit, (r) => ({ ...r, is_low: r.min_qty !== null && num(r.total_qty) <= num(r.min_qty) }), count.n);
  }),
);

stockRouter.get(
  '/stats',
  wrap(async (_req, res) => {
    const [mats] = await prisma.$queryRaw<Row[]>`SELECT COUNT(DISTINCT material_id) AS n FROM inventory_balances WHERE qty > 0`;
    const [low] = await prisma.$queryRaw<Row[]>`
    SELECT COUNT(*) AS n FROM materials m
     WHERE m.min_qty IS NOT NULL
       AND (SELECT COALESCE(SUM(qty),0) FROM inventory_balances b WHERE b.material_id = m.id) <= m.min_qty`;
    const moves24 = await prisma.stockTransaction.count({ where: { created_at: { gt: new Date(Date.now() - 24 * 3600 * 1000) } } });
    const top5 = await prisma.$queryRaw<Row[]>`
    SELECT m.code, m.name, SUM(-t.qty_delta) AS used FROM stock_transactions t JOIN materials m ON m.id = t.material_id
     WHERE t.type = 'outbound' GROUP BY m.code, m.name ORDER BY used DESC LIMIT 5`;
    res.json({ material_count: mats.n, low_count: low.n, moves_24h: moves24, top5 });
  }),
);

const RANGES: Record<string, string> = { today: '1 day', '3d': '3 days', week: '7 days', month: '30 days' };

stockRouter.get(
  '/transactions',
  wrap(async (req, res) => {
    const where: Prisma.Sql[] = [];
    const range = String(req.query.range ?? '');
    const iv = Object.hasOwn(RANGES, range) ? RANGES[range] : undefined; // chỉ nhận khóa có sẵn (giá trị được ghép vào SQL)
    if (range === 'today') where.push(Prisma.sql`t.created_at >= CURRENT_DATE`);
    else if (iv) where.push(Prisma.sql`t.created_at > now() - ${iv}::interval`);
    if (req.query.q) {
      const s = like(req.query.q);
      where.push(Prisma.sql`(m.code ILIKE ${s} OR m.name ILIKE ${s} OR t.note ILIKE ${s} OR t.position ILIKE ${s})`);
    }
    const materialId = materialQuery(req.query);
    if (materialId) where.push(Prisma.sql`t.material_id = ${materialId}`);
    const { type } = parse(z.object({ type: z.enum(['inbound', 'outbound', 'adjustment']).or(z.literal('')).optional() }), req.query);
    if (type) where.push(Prisma.sql`t.type = ${type}::txn_type`);
    if (req.query.ids) {
      // đúng các giao dịch đã chọn (lập phiếu), "1,2,3"
      const ids = String(req.query.ids).split(',').map(Number).filter(Number.isSafeInteger);
      where.push(ids.length ? Prisma.sql`t.id IN (${Prisma.join(ids)})` : Prisma.sql`false`);
    }
    const page = pageOf(req.query, 300);
    // Lần kiểm kê đếm khớp không tạo giao dịch: vẫn liệt kê trong lịch sử, `id` âm (= -stocktakes.id) để không trùng giao dịch
    const from = Prisma.sql`
     FROM (
       SELECT x.id, x.type, x.qty_delta, x.note, x.created_at, x.po_line_id, x.material_id, x.location_id, x.position, x.user_id,
          s.system_qty, s.counted_qty
         FROM stock_transactions x LEFT JOIN stocktakes s ON s.transaction_id = x.id
       UNION ALL
       SELECT -s.id, 'adjustment'::txn_type, 0, NULL, s.created_at, NULL, s.material_id, s.location_id, s.position, s.user_id,
          s.system_qty, s.counted_qty
         FROM stocktakes s WHERE s.transaction_id IS NULL
     ) t
     JOIN materials m ON m.id = t.material_id JOIN locations loc ON loc.id = t.location_id
     JOIN users u ON u.id = t.user_id LEFT JOIN po_lines l ON l.id = t.po_line_id
     ${where.length ? Prisma.sql`WHERE ${Prisma.join(where, ' AND ')}` : Prisma.empty}`;
    const [rows, [count]] = await Promise.all([
      prisma.$queryRaw<Row[]>`
      SELECT t.id, t.type, t.qty_delta, t.note, t.created_at, t.po_line_id, t.system_qty, t.counted_qty,
         m.code AS material_code, m.name AS material_name, m.image_url, loc.code AS location_code, t.position, u.full_name AS user_name,
         l.line_code
       ${from}
       ORDER BY t.created_at DESC, t.id DESC LIMIT ${page.take} OFFSET ${page.offset}`,
      prisma.$queryRaw<Row[]>`SELECT COUNT(*) AS n ${from}`,
    ]);
    sendPage(res, rows, page.limit, undefined, count.n);
  }),
);

// --- Nhập kho ------------------------------------------------------------------------
stockRouter.post(
  '/inbound',
  requireRole('admin', 'purchaser', 'warehouse'),
  wrap(async (req, res) => {
    const b = parse(
      z.object({
        po_line_id: z.number().int(),
        location_id: z.number().int(),
        position: positionText.pipe(z.string().min(1, 'position_required')),
        qty: z.number().positive('qty_positive'),
        note: z.string().optional().nullable(),
      }),
      req.body,
    );
    const result = await tx(async (db) => {
      const line = await lineForStock(req.user, b.po_line_id, db);
      // Khóa dòng rồi mới xét trạng thái, để hai lần nhập cùng lúc không cùng thấy "chưa nhận đủ"
      await lockRow(db, 'po_lines', b.po_line_id);
      const { status } = await db.poLine.findUniqueOrThrow({ where: { id: b.po_line_id }, select: { status: true } });
      if (status === 'delivered') throw bad('line_delivered');
      await lockMaterial(db, line.material_id);
      await checkMaterialLocation(db, Number(line.material_id), b.location_id);
      const position = await knownPosition(db, line.material_id, b.location_id, b.position);
      const transaction = await db.stockTransaction.create({
        data: {
          material_id: line.material_id,
          location_id: b.location_id,
          po_line_id: b.po_line_id,
          type: 'inbound',
          qty_delta: b.qty,
          position,
          note: b.note ?? null,
          user_id: req.user.id,
        },
      });
      const st = await recomputeLineStatus(db, b.po_line_id, req.user.id);
      return { transaction, line_status: st.status, received_qty: st.received };
    });
    res.status(201).json(result);
  }),
);

// --- Xuất kho ------------------------------------------------------------------------
stockRouter.post(
  '/outbound',
  requireRole('admin', 'purchaser', 'warehouse'),
  wrap(async (req, res) => {
    const b = parse(
      z.object({
        material_id: z.number().int(),
        location_id: z.number().int(),
        qty: z.number().positive('qty_positive'),
        position: z.string('position_required').nullable(), // đúng chỗ đang có hàng; null = hàng chưa ghi vị trí
        po_line_id: z.number().int().optional().nullable(),
        note: z.string().optional().nullable(),
      }),
      req.body,
    );
    const result = await tx(async (db) => {
      if (b.po_line_id) {
        const line = await lineForStock(req.user, b.po_line_id, db);
        if (Number(line.material_id) !== b.material_id) throw bad('line_material_mismatch');
      }
      await lockMaterial(db, b.material_id);
      const mat = await checkMaterialLocation(db, b.material_id, b.location_id);
      const have = await balance(db, b.material_id, b.location_id, b.position);
      // So bằng Decimal như số lưu trong sổ kho (0.1 + 0.2 không thành 0.30000000000000004)
      if (new Prisma.Decimal(b.qty).gt(have)) throw bad('stock_short', { have: have.toNumber(), qty: b.qty });
      const created = await db.stockTransaction.create({
        data: {
          material_id: b.material_id,
          location_id: b.location_id,
          po_line_id: b.po_line_id ?? null,
          type: 'outbound',
          qty_delta: -b.qty,
          position: b.position,
          note: b.note ?? null,
          user_id: req.user.id,
        },
      });
      await lowStockCheck(db, mat, new Prisma.Decimal(-b.qty));
      return created;
    });
    res.status(201).json(result);
  }),
);

/** Báo tồn thấp khi tổng tồn của vật tư vừa tụt từ trên ngưỡng xuống chạm ngưỡng (`delta`: thay đổi vừa ghi).
    Đang ở dưới ngưỡng mà xuất tiếp thì không báo lại, để không gửi cùng một cảnh báo sau mỗi lần xuất. */
async function lowStockCheck(db: Db, mat: { id: bigint; code: string; min_qty: Prisma.Decimal | null }, delta: Prisma.Decimal) {
  if (mat.min_qty === null || !delta.isNegative()) return;
  const after = await materialTotal(db, mat.id);
  const before = after.minus(delta);
  if (after.lte(mat.min_qty) && before.gt(mat.min_qty)) {
    const total = after.toNumber();
    const users = await db.user.findMany({ where: { is_active: true, role: { in: ['admin', 'warehouse'] } }, select: { id: true } });
    await notify(
      db,
      users.map((u) => Number(u.id)),
      'low_stock',
      'materials',
      mat.id,
      `Tồn thấp: ${mat.code} còn ${total} (ngưỡng ${num(mat.min_qty)})`,
    );
  }
}

// --- Kiểm kê (Admin) -----------------------------------------------------------------
stockRouter.post(
  '/stocktake',
  requireRole('admin'),
  wrap(async (req, res) => {
    const b = parse(
      z.object({
        material_id: z.number().int(),
        location_id: z.number().int(),
        counted_qty: z.number().min(0),
        position: positionText.nullable(), // null = hàng chưa ghi vị trí
        note: z.string().optional().nullable(),
      }),
      req.body,
    );
    const result = await tx(async (db) => {
      await lockMaterial(db, b.material_id);
      const mat = await checkMaterialLocation(db, b.material_id, b.location_id);
      // Chỉ kiểm kê vật tư đã nhập kho theo dòng PO
      const received = await db.stockTransaction.findFirst({
        where: { material_id: b.material_id, type: 'inbound' },
        select: { id: true },
      });
      if (!received) throw bad('stocktake_not_received');
      const position = b.position ? await knownPosition(db, b.material_id, b.location_id, b.position) : null;
      const system = await balance(db, b.material_id, b.location_id, position);
      const diff = new Prisma.Decimal(b.counted_qty).minus(system);
      let txnId: bigint | null = null;
      if (!diff.isZero()) {
        const adj = await db.stockTransaction.create({
          data: {
            material_id: b.material_id,
            location_id: b.location_id,
            position,
            type: 'adjustment',
            qty_delta: diff,
            note: b.note ?? 'Kiểm kê',
            user_id: req.user.id,
          },
        });
        txnId = adj.id;
      }
      const st = await db.stocktake.create({
        data: {
          material_id: b.material_id,
          location_id: b.location_id,
          position,
          counted_qty: b.counted_qty,
          system_qty: system,
          diff,
          transaction_id: txnId,
          user_id: req.user.id,
        },
      });
      await lowStockCheck(db, mat, diff);
      return st;
    });
    res.status(201).json(result);
  }),
);

// --- Ngưỡng cảnh báo tồn thấp (Admin, mục 2) ------------------------------------------
// min_qty = null: bỏ ngưỡng, vật tư không còn bị cảnh báo
stockRouter.put(
  '/rules/:materialId',
  requireRole('admin'),
  wrap(async (req, res) => {
    const { min_qty } = parse(z.object({ min_qty: z.number().min(0).nullable() }), req.body);
    const id = idParam(req.params.materialId);
    const { count } = await prisma.material.updateMany({ where: { id }, data: { min_qty } });
    if (!count) throw notFound('material_not_found');
    res.json({ material_id: id, min_qty });
  }),
);
