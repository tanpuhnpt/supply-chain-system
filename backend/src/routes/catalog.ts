import { Router, type RequestHandler } from 'express';
import {
  prisma,
  wrap,
  parse,
  z,
  authenticate,
  requireRole,
  forbidden,
  notFound,
  bad,
  prismaCode,
  pageOf,
  sendPage,
  type Role,
  type Row,
  idParam,
  escapeLike,
} from '../core.js';

export const catalogRouter = Router();
catalogRouter.use(authenticate);

const opt = <T extends z.ZodType>(s: T) => s.optional().nullable();

/** Phần chung của các delegate Prisma (material, location) mà `crud` cần. */
interface Delegate {
  findMany(args: object): Promise<Row[]>;
  count(args: object): Promise<number>;
  findUnique(args: object): Promise<Row | null>;
  create(args: object): Promise<Row>;
  update(args: object): Promise<Row>;
}

interface CrudOptions {
  order?: string;
  writers?: Role[];
  searchCols?: string[];
  deactivatable?: boolean;
  /** Điều kiện lọc riêng của danh mục theo tham số trên địa chỉ. */
  filter?: (query: Record<string, unknown>) => Row;
}

type Model = 'material' | 'location';

const delegate = (model: Model) => prisma[model] as unknown as Delegate;

const duplicate = (e: unknown): never => {
  if (prismaCode(e) === 'P2002') throw bad('duplicate_value');
  throw e;
};

/**
 * Danh mục: mọi vai trò xem; thêm/sửa theo quyền.
 * `writers`: vai trò được thêm/sửa. `deactivatable`: model có `is_active`; Admin được xóa (= vô hiệu hóa)
 * và danh sách chỉ trả mục còn hoạt động (trừ khi `?all=1`).
 */
function crud(
  path: string,
  model: Model,
  schema: z.ZodObject,
  { order = 'id', writers = ['admin', 'purchaser'], searchCols = [], deactivatable = false, filter }: CrudOptions,
) {
  const patchSchema = schema.partial();
  const writerOnly: RequestHandler = (req, _res, next) => (writers.includes(req.user.role) ? next() : next(forbidden()));

  catalogRouter.get(
    `/${path}`,
    wrap(async (req, res) => {
      const search = req.query.q ? String(req.query.q) : '';
      const where: Row = { ...filter?.(req.query) };
      if (search && searchCols.length) where.OR = searchCols.map((c) => ({ [c]: { contains: escapeLike(search), mode: 'insensitive' } }));
      if (deactivatable && req.query.all !== '1') where.is_active = true;
      const page = pageOf(req.query, 1000);
      const [rows, total] = await Promise.all([
        delegate(model).findMany({ where, orderBy: { [order]: 'asc' }, take: page.take, skip: page.offset }),
        delegate(model).count({ where }),
      ]);
      sendPage(res, rows, page.limit, undefined, total);
    }),
  );

  catalogRouter.post(
    `/${path}`,
    writerOnly,
    wrap(async (req, res) => {
      const b = parse(schema, req.body);
      const row = await delegate(model).create({ data: b }).catch(duplicate);
      res.status(201).json(row);
    }),
  );

  catalogRouter.patch(
    `/${path}/:id`,
    writerOnly,
    wrap(async (req, res) => {
      const id = idParam(req.params.id);
      const b = parse(patchSchema, req.body);
      if (!Object.keys(b).length) throw bad('nothing_to_update');
      const d = delegate(model);
      if (!(await d.findUnique({ where: { id } }))) throw notFound();
      const row = await d.update({ where: { id }, data: b }).catch(duplicate);
      res.json(row);
    }),
  );

  if (deactivatable) {
    catalogRouter.delete(
      `/${path}/:id`,
      requireRole('admin'),
      wrap(async (req, res) => {
        const id = idParam(req.params.id);
        const d = delegate(model);
        if (!(await d.findUnique({ where: { id } }))) throw notFound();
        await d.update({ where: { id }, data: { is_active: false } });
        res.json({ ok: true });
      }),
    );
  }
}

crud(
  'materials',
  'material',
  z.object({
    code: z.string().min(1),
    name: z.string().min(1),
    spec: opt(z.string()),
    material: opt(z.string()),
    unit: opt(z.string()),
    image_url: opt(z.string()),
  }),
  {
    order: 'code',
    searchCols: ['code', 'name'],
    // ?received=1: chỉ vật tư đã nhập kho theo dòng PO (chọn vật tư để kiểm kê)
    filter: (q) => (q.received === '1' ? { stockTransactions: { some: { type: 'inbound' } } } : {}),
  },
);

crud(
  'locations',
  'location',
  z.object({
    code: z.string().min(1),
    note: opt(z.string()),
    is_active: z.boolean().optional(),
  }),
  { order: 'code', writers: ['admin'], deactivatable: true, searchCols: ['code'] },
);
