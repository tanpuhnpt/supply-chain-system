import 'dotenv/config';
import pg from 'pg';
import path from 'node:path';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { z } from 'zod';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient, type UserRole } from './generated/prisma/client.js';
import { backendRoot } from './paths.js';
import { HttpError, bad, forbidden, notFound, isErrorCode } from './errors.js';

export type Role = UserRole;
export { Prisma };

/** Người dùng đã xác thực (gắn vào req.user bởi `authenticate`). */
export interface AuthUser {
  id: number;
  full_name: string;
  username: string;
  role: Role;
  is_active: boolean;
}

declare module 'express-serve-static-core' {
  interface Request {
    user: AuthUser;
  }
}
declare module 'express-session' {
  interface SessionData {
    userId: number;
  }
}

/** Biến bắt buộc: thiếu hoặc để trống thì dừng ngay khi khởi động. */
const requiredEnv = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`Thiếu biến môi trường ${name} (xem backend/.env.example)`);
  return value;
};

export const config = {
  // Nơi lưu tệp tải lên (ảnh bản vẽ BOM). Mặc định backend/uploads; đổi bằng UPLOAD_DIR.
  uploadDir: path.resolve(process.env.UPLOAD_DIR || path.join(backendRoot, 'uploads')),
  port: Number(process.env.PORT || 3000),
  databaseUrl: requiredEnv('DATABASE_URL'),
  sessionSecret: requiredEnv('SESSION_SECRET'),
  sessionMaxAgeHours: Number(process.env.SESSION_MAX_AGE_HOURS || 12),
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:3000',
};

// --- Prisma -------------------------------------------------------------------
export const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: config.databaseUrl }) });

/** Nơi chạy được truy vấn: `prisma` hoặc client trong transaction (`tx`). */
export type Db = Prisma.TransactionClient;

/** Chạy `fn` trong một transaction; ném lỗi thì rollback. */
export const tx = <T>(fn: (db: Db) => Promise<T>): Promise<T> => prisma.$transaction(fn, { timeout: 15_000 });

/** Kho phiên đăng nhập (connect-pg-simple) cần một pool `pg` riêng; mọi truy vấn dữ liệu đều đi qua Prisma. */
export const sessionPool = new pg.Pool({ connectionString: config.databaseUrl });

/* BigInt (id) và Decimal (số lượng, tiền) không có sẵn trong JSON: trả ra dạng số như trước đây (pg parser). */
(BigInt.prototype as unknown as { toJSON: () => number }).toJSON = function toJSON(this: bigint) {
  return Number(this);
};
(Prisma.Decimal.prototype as unknown as { toJSON: () => number }).toJSON = function toJSON(this: Prisma.Decimal) {
  return this.toNumber();
};

/** Ép giá trị số từ CSDL (bigint / Decimal / number / null) về number. */
export const num = (v: bigint | number | Prisma.Decimal | string | null | undefined): number => Number(v ?? 0);

/** Cột kiểu `date` → "YYYY-MM-DD" (giữ nguyên định dạng API cũ thay vì ISO có giờ). */
export const ymd = (d: Date | null | undefined): string | null => (d ? d.toISOString().slice(0, 10) : null);

/** Dòng kết quả của truy vấn thô ($queryRaw) — cột khác nhau theo từng câu lệnh. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = any;

// --- Lỗi -----------------------------------------------------------------
export { HttpError, bad, forbidden, notFound }; // định nghĩa và danh sách mã lỗi: errors.ts

/** Mã lỗi Prisma (ví dụ P2002 = trùng khóa duy nhất, P2003 = sai khóa ngoại). */
export const prismaCode = (e: unknown): string | undefined => (e instanceof Prisma.PrismaClientKnownRequestError ? e.code : undefined);

export const wrap =
  (fn: (req: Request, res: Response, next: NextFunction) => unknown): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };

export function parse<S extends z.ZodType>(schema: S, data: unknown): z.infer<S> {
  const r = schema.safeParse(data);
  if (!r.success) {
    const known = r.error.issues.map((i) => i.message).find(isErrorCode);
    if (known) throw bad(known);
    // Lỗi không đặt mã: chi tiết kỹ thuật chỉ để log và gỡ lỗi, giao diện hiện câu chung
    const detail = r.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');
    throw new HttpError(400, 'invalid_input', undefined, detail);
  }
  return r.data;
}

export { z };

/** Phân trang danh sách: `?limit` (mặc định `def`, tối đa 5000) và `?offset`. Lấy dư một dòng để biết còn hay hết. */
export function pageOf(query: Request['query'], def: number) {
  const limit = Math.min(5000, Math.max(1, Number(query.limit) || def));
  const offset = Math.max(0, Number(query.offset) || 0);
  return { limit, offset, take: limit + 1 };
}
/** Trả một trang: header `X-Has-More: 1` khi còn dòng sau trang này. `total` (số dòng khớp bộ lọc, mọi trang) gửi ở
    header `X-Total-Count`, cho các danh sách phân trang theo số trang trên giao diện. */
export function sendPage<T>(res: Response, rows: T[], limit: number, map: (r: T) => unknown = (r) => r, total?: number | bigint) {
  res.set('X-Has-More', rows.length > limit ? '1' : '0');
  if (total !== undefined) res.set('X-Total-Count', String(total));
  res.json(rows.slice(0, limit).map(map));
}

/** Ngày dạng "YYYY-MM-DD" (cột `date`) và phải là ngày có thật: "2026-02-30" bị từ chối (Date sẽ lặng lẽ đổi thành 02/03). */
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'date_invalid')
  .refine((d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d), 'date_invalid');

/** Chuỗi gõ vào ô tìm kiếm → dùng trong LIKE/ILIKE như chữ thường: `\\`, `%` và `_` được thoát, nên gõ `_` hay `%` chỉ khớp đúng ký tự đó
    (Postgres thoát bằng dấu gạch chéo ngược). Dùng cho `contains` của Prisma và cho mẫu `%…%` trong SQL thô. */
export const escapeLike = (s: string) => s.replace(/[\\%_]/g, '\\$&');
/** Mẫu `%từ khóa%` an toàn cho ILIKE. */
export const likePattern = (s: unknown) => `%${escapeLike(String(s))}%`;

/** Id trong đường dẫn (`/pos/:id`): không phải số nguyên dương thì coi như không tìm thấy (404), không để lọt xuống CSDL. */
export const idParam = (v: unknown): number => {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n <= 0) throw notFound();
  return n;
};

/** Gắn `full_name` của người thao tác vào dòng kết quả (thay cho quan hệ `user` lồng nhau). */
export const flattenUser = <T extends { user: { full_name: string } | null }>({ user, ...rest }: T) => ({
  ...rest,
  full_name: user?.full_name ?? null,
});

// --- Xác thực / phân quyền ----------------------------------------------
const sessionCall = (fn: (cb: (err?: unknown) => void) => void) =>
  new Promise<void>((resolve, reject) => fn((err) => (err ? reject(err) : resolve())));

/** Tạo phiên mới cho user (cấp lại session id để chống session fixation). */
export async function startSession(req: Request, user: { id: number | bigint }) {
  await sessionCall((cb) => req.session.regenerate(cb));
  req.session.userId = Number(user.id);
  await sessionCall((cb) => req.session.save(cb));
}

export const endSession = (req: Request) => sessionCall((cb) => req.session.destroy(cb));

/** Thu hồi mọi phiên đang đăng nhập của một user (khóa tài khoản, đặt lại mật khẩu...). */
export const revokeUserSessions = (db: Db, userId: number, exceptSid: string | null = null) =>
  db.$executeRaw`DELETE FROM session WHERE (sess->>'userId')::bigint = ${userId} AND sid IS DISTINCT FROM ${exceptSid}`;

export const authenticate = wrap(async (req, _res, next) => {
  const userId = req.session?.userId;
  if (!userId) throw new HttpError(401, 'session_expired');
  // Đọc lại từ CSDL để khóa tài khoản / đổi vai trò có hiệu lực ngay
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, full_name: true, username: true, role: true, is_active: true },
  });
  if (!u || !u.is_active) {
    await endSession(req).catch(() => {});
    throw new HttpError(401, 'account_unavailable');
  }
  req.user = { ...u, id: Number(u.id) };
  next();
});

export const requireRole =
  (...roles: Role[]): RequestHandler =>
  (req, _res, next) =>
    roles.includes(req.user.role) ? next() : next(forbidden());

// --- Phạm vi PO của người mua hàng -------------------------------------------
/** Điều kiện SQL: người mua hàng chỉ thấy PO được giao (`alias` là bí danh bảng purchase_orders). */
export const purchaserScope = (user: AuthUser, alias = 'p') =>
  user.role === 'purchaser'
    ? Prisma.sql`AND EXISTS (SELECT 1 FROM po_assignments a WHERE a.po_id = ${Prisma.raw(alias)}.id AND a.user_id = ${user.id})`
    : Prisma.empty;

/** Người mua hàng chỉ truy cập PO được giao. Kho không truy cập PO. */
export async function assertPoAccess(user: AuthUser, poId: number, db: Db = prisma) {
  if (user.role === 'admin') return;
  if (user.role === 'purchaser') {
    const a = await db.poAssignment.findUnique({ where: { po_id_user_id: { po_id: poId, user_id: user.id } } });
    if (a) return;
  }
  // 404 thay vì 403 để không lộ PO có tồn tại
  throw notFound('po_not_found');
}

/** Dòng PO kèm số PO. */
export async function lineWithPo(lineId: number, db: Db = prisma) {
  const line = await db.poLine.findUnique({ where: { id: lineId }, include: { po: { select: { po_number: true } } } });
  if (!line) throw notFound('line_not_found');
  return line;
}

export async function assertLineAccess(user: AuthUser, lineId: number, db: Db = prisma) {
  const line = await lineWithPo(lineId, db);
  await assertPoAccess(user, Number(line.po_id), db);
  return line;
}

// --- Sự kiện đẩy tới trình duyệt (SSE, xem events.ts) ------------------------
export const EVENT_CHANNEL = 'triho_events';

/** Chỉ báo "cái gì vừa đổi", không kèm dữ liệu: trình duyệt tự gọi lại API nên quyền xem giữ nguyên như API.
    `origin`: mã của bàn làm việc BOM đã gây ra thay đổi, để nó bỏ qua sự kiện của chính mình (null: đổi từ nơi khác). */
export type AppEvent =
  | { type: 'notifications'; users: number[] }
  | { type: 'bom'; po: number; origin: string | null }
  | { type: 'comments'; po: number; line: number }
  | { type: 'stages'; po: number; line: number };

/** Phát qua pg_notify: gọi trong transaction thì chỉ tới nơi khi commit, rollback thì không phát. */
export const publish = (db: Db, event: AppEvent) => db.$executeRaw`SELECT pg_notify(${EVENT_CHANNEL}, ${JSON.stringify(event)})`;

// --- Thông báo -----------------------------------------------------
export async function notify(db: Db, userIds: number[], type: string, refEntity: string, refId: number | bigint, body: string) {
  const ids = [...new Set(userIds)];
  if (!ids.length) return;
  await db.notification.createMany({ data: ids.map((user_id) => ({ user_id, type, ref_entity: refEntity, ref_id: refId, body })) });
  await publish(db, { type: 'notifications', users: ids });
}

/** Admin + người mua hàng được giao PO. */
export async function poStakeholders(db: Db, poId: number | bigint): Promise<number[]> {
  const [admins, assigned] = await Promise.all([
    db.user.findMany({ where: { is_active: true, role: 'admin' }, select: { id: true } }),
    db.poAssignment.findMany({ where: { po_id: poId }, select: { user_id: true } }),
  ]);
  return [...new Set([...admins.map((u) => Number(u.id)), ...assigned.map((a) => Number(a.user_id))])];
}

/** Khóa dòng (SELECT ... FOR UPDATE) trong transaction để tuần tự hóa các thay đổi cùng bản ghi. */
const LOCKABLE = { po_lines: 'id', purchase_orders: 'id', users: 'id' } as const;
export const lockRow = (db: Db, table: keyof typeof LOCKABLE, id: number) =>
  db.$queryRaw`SELECT ${Prisma.raw(LOCKABLE[table])} FROM ${Prisma.raw(table)} WHERE ${Prisma.raw(LOCKABLE[table])} = ${id} FOR UPDATE`;

/** Khóa tư vấn theo vật tư/ngày trong transaction (tránh hai người xuất/nhập cùng lúc). */
export const advisoryLock = (db: Db, ns: number, key: number) => db.$executeRaw`SELECT pg_advisory_xact_lock(${ns}::int, ${key}::int)`;
