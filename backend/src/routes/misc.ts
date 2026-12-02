import { Router } from 'express';
import { prisma, wrap, parse, z, authenticate, requireRole, publish, type AuthUser } from '../core.js';
import type { Notification } from '../generated/prisma/client.js';

export const miscRouter = Router();
miscRouter.use(authenticate);

// --- Thông báo ---------------------------------------------------------------
/** Thêm thông tin để mở đúng nơi được nhắc đến. `can_open` tính theo quyền hiện tại, không phải lúc gửi. */
async function withTargets(user: AuthUser, items: Notification[]) {
  const refs = (entity: string) => items.filter((n) => n.ref_entity === entity && n.ref_id !== null).map((n) => n.ref_id!);
  // Thông báo bình luận trỏ tới bình luận (bản cũ trỏ tới dòng): quy cả hai về dòng của nó
  const comments = await prisma.comment.findMany({ where: { id: { in: refs('comments') } }, select: { id: true, po_line_id: true } });
  const lineOfComment = new Map(comments.map((c) => [Number(c.id), Number(c.po_line_id)]));
  const [lines, materials, assigned] = await Promise.all([
    prisma.poLine.findMany({
      where: { id: { in: [...refs('po_lines'), ...comments.map((c) => c.po_line_id)] } },
      select: { id: true, po_id: true },
    }),
    prisma.material.findMany({ where: { id: { in: refs('materials') } }, select: { id: true, code: true } }),
    user.role === 'purchaser' ? prisma.poAssignment.findMany({ where: { user_id: user.id }, select: { po_id: true } }) : [],
  ]);
  const poOfLine = new Map(lines.map((l) => [Number(l.id), Number(l.po_id)]));
  const codeOf = new Map(materials.map((m) => [Number(m.id), m.code]));
  const myPos = new Set(assigned.map((a) => Number(a.po_id)));

  return items.map((n) => {
    const ref = Number(n.ref_id);
    const comment_id = n.ref_entity === 'comments' && lineOfComment.has(ref) ? ref : null;
    const line_id = n.ref_entity === 'po_lines' ? ref : comment_id === null ? null : lineOfComment.get(comment_id)!;
    const po_id = n.ref_entity === 'purchase_orders' ? ref : line_id === null ? null : (poOfLine.get(line_id) ?? null);
    const material_code = n.ref_entity === 'materials' ? (codeOf.get(ref) ?? null) : null;
    const can_open = po_id !== null ? user.role === 'admin' || myPos.has(po_id) : material_code !== null;
    return { ...n, po_id, line_id, comment_id, material_code, can_open };
  });
}

// `limit`: số thông báo mới nhất cần lấy; `has_more` cho biết còn cái cũ hơn. `unread` đếm trên toàn bộ.
/** Nhóm thông báo để lọc trong khung thông báo (frontend: NOTIFICATION_GROUPS trong App.tsx). */
const NOTIFICATION_GROUPS = {
  comment: ['comment', 'comment_mention', 'comment_reply'],
  assign: ['po_assigned'],
  delivery: ['line_delivered'],
  sample: ['stage_late'],
  stock: ['low_stock'],
} as const;

miscRouter.get(
  '/notifications',
  wrap(async (req, res) => {
    const { limit, group } = parse(
      z.object({
        limit: z.coerce.number().int().min(1).max(1000).default(100),
        group: z.enum(Object.keys(NOTIFICATION_GROUPS) as [keyof typeof NOTIFICATION_GROUPS]).optional(),
      }),
      req.query,
    );
    // Số chưa đọc luôn tính trên mọi nhóm (chấm đỏ trên chuông)
    const [rows, unread] = await Promise.all([
      prisma.notification.findMany({
        where: { user_id: req.user.id, ...(group ? { type: { in: [...NOTIFICATION_GROUPS[group]] } } : {}) },
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        take: limit + 1,
      }),
      prisma.notification.count({ where: { user_id: req.user.id, is_read: false } }),
    ]);
    res.json({ unread, has_more: rows.length > limit, items: await withTargets(req.user, rows.slice(0, limit)) });
  }),
);

miscRouter.post(
  '/notifications/read',
  wrap(async (req, res) => {
    const { ids } = parse(z.object({ ids: z.array(z.number().int()).optional() }), req.body);
    await prisma.notification.updateMany({
      where: { user_id: req.user.id, ...(ids?.length ? { id: { in: ids } } : {}) },
      data: { is_read: true },
    });
    await publish(prisma, { type: 'notifications', users: [req.user.id] }); // số chưa đọc ở các thẻ khác của người này
    res.json({ ok: true });
  }),
);

// --- Cấu hình (Admin) -----------------------------------------------------------
miscRouter.get(
  '/settings',
  requireRole('admin'),
  wrap(async (_req, res) => {
    res.json(Object.fromEntries((await prisma.setting.findMany()).map((r) => [r.key, r.value])));
  }),
);

miscRouter.put(
  '/settings/:key',
  requireRole('admin'),
  wrap(async (req, res) => {
    const key = String(req.params.key);
    const { value } = parse(z.object({ value: z.string() }), req.body);
    await prisma.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
    res.json({ key, value });
  }),
);
