import { Router } from 'express';
import bcrypt from 'bcryptjs';
import {
  prisma,
  wrap,
  parse,
  z,
  startSession,
  endSession,
  revokeUserSessions,
  authenticate,
  requireRole,
  HttpError,
  bad,
  tx,
  lockRow,
  idParam,
} from '../core.js';
import type { User } from '../generated/prisma/client.js';

export const authRouter = Router();

/** Hash bcrypt (cost 10, như mật khẩu thật) của một chuỗi ngẫu nhiên, chỉ để so khi tên đăng nhập không tồn tại. */
const DUMMY_HASH = bcrypt.hashSync(Math.random().toString(36), 10);
export const usersRouter = Router();

type PublicUserSource = Omit<Pick<User, 'id' | 'full_name' | 'username' | 'role' | 'is_active'>, 'id'> & { id: number | bigint };
const publicUser = (u: PublicUserSource) => ({
  id: Number(u.id),
  full_name: u.full_name,
  username: u.username,
  role: u.role,
  is_active: u.is_active,
});

authRouter.post(
  '/login',
  wrap(async (req, res) => {
    // Bàn phím điện thoại hay thêm khoảng trắng quanh tên đăng nhập; mật khẩu giữ nguyên từng ký tự
    const { username, password } = parse(z.object({ username: z.string().trim().min(1), password: z.string().min(1) }), req.body);
    const u = await prisma.user.findUnique({ where: { username } });
    // Tên không tồn tại vẫn so với một hash giả, để thời gian trả lời không cho biết tên đăng nhập nào có thật
    const ok = await bcrypt.compare(password, u?.password_hash ?? DUMMY_HASH);
    if (!u || !ok) throw new HttpError(401, 'login_failed');
    if (!u.is_active) throw new HttpError(403, 'account_locked');
    await startSession(req, u);
    res.json({ user: publicUser(u) });
  }),
);

authRouter.post(
  '/logout',
  wrap(async (req, res) => {
    await endSession(req);
    res.clearCookie('triho.sid');
    res.json({ ok: true });
  }),
);

authRouter.get('/me', authenticate, (req, res) => res.json(publicUser(req.user)));

authRouter.post(
  '/change-password',
  authenticate,
  wrap(async (req, res) => {
    const { old_password, new_password } = parse(
      z.object({ old_password: z.string(), new_password: z.string().min(6, 'password_short') }),
      req.body,
    );
    const u = await prisma.user.findUniqueOrThrow({ where: { id: req.user.id }, select: { password_hash: true } });
    if (!(await bcrypt.compare(old_password, u.password_hash))) throw bad('old_password_wrong');
    await prisma.user.update({ where: { id: req.user.id }, data: { password_hash: await bcrypt.hash(new_password, 10) } });
    await revokeUserSessions(prisma, req.user.id, req.sessionID); // đăng xuất các thiết bị khác
    res.json({ ok: true });
  }),
);

// --- Quản lý người dùng (Admin) -------------------------------------------------
usersRouter.use(authenticate);

// Danh sách rút gọn để chọn người mua hàng khi giao PO
usersRouter.get(
  '/',
  requireRole('admin'),
  wrap(async (_req, res) => {
    res.json(
      await prisma.user.findMany({
        select: { id: true, full_name: true, username: true, role: true, is_active: true, created_at: true },
        orderBy: { id: 'asc' },
      }),
    );
  }),
);

const roleEnum = z.enum(['admin', 'purchaser', 'warehouse']);
// Quản trị viên chỉ tạo bằng `npm run seed`: giao diện và API không tạo mới, không nâng tài khoản khác lên

usersRouter.post(
  '/',
  requireRole('admin'),
  wrap(async (req, res) => {
    const b = parse(
      z.object({
        full_name: z.string().min(1, 'full_name_required'),
        username: z.string().trim().min(3, 'username_short'),
        password: z.string().min(6, 'password_short'),
        role: roleEnum,
      }),
      req.body,
    );
    if (b.role === 'admin') throw bad('admin_not_grantable');
    const user = await tx(async (db) => {
      if (await db.user.findUnique({ where: { username: b.username } })) throw bad('username_taken');
      const created = await db.user.create({
        data: { full_name: b.full_name, username: b.username, password_hash: await bcrypt.hash(b.password, 10), role: b.role },
      });
      return created;
    });
    res.status(201).json(publicUser(user));
  }),
);

usersRouter.patch(
  '/:id',
  requireRole('admin'),
  wrap(async (req, res) => {
    const id = idParam(req.params.id);
    const b = parse(
      z.object({
        full_name: z.string().min(1, 'full_name_required').optional(),
        role: roleEnum.optional(),
        is_active: z.boolean().optional(),
        password: z.string().min(6, 'password_short').optional(),
      }),
      req.body,
    );
    if (id === req.user.id && (b.is_active === false || (b.role && b.role !== 'admin'))) throw bad('self_lockout');
    const user = await tx(async (db) => {
      await lockRow(db, 'users', id);
      const cur = await db.user.findUnique({ where: { id } });
      if (!cur) throw new HttpError(404, 'user_not_found');
      if (b.role === 'admin' && cur.role !== 'admin') throw bad('admin_not_grantable');
      const next = {
        full_name: b.full_name ?? cur.full_name,
        role: b.role ?? cur.role,
        is_active: b.is_active ?? cur.is_active,
        password_hash: b.password ? await bcrypt.hash(b.password, 10) : cur.password_hash,
      };
      // Hạ khỏi vai trò người mua hàng thì thu hồi phân công PO
      if (cur.role === 'purchaser' && next.role !== 'purchaser') await db.poAssignment.deleteMany({ where: { user_id: id } });
      const updated = await db.user.update({ where: { id }, data: next });
      // Khóa tài khoản hoặc đặt lại mật khẩu thì thu hồi mọi phiên đang mở của người đó
      if (b.password || next.is_active === false) await revokeUserSessions(db, id);
      return updated;
    });
    res.json(publicUser(user));
  }),
);
