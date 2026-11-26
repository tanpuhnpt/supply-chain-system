// Nhắc tên "@tên_đăng_nhập" trong bình luận. Cách nhận diện phải khớp frontend/src/mentions.tsx.
import { prisma, type Db } from './core.js';

/** Người nhắc tên được: người mua hàng đang được phân công PO và đang hoạt động. */
export async function mentionableUsers(poId: number | bigint, db: Db = prisma) {
  const users = await db.user.findMany({
    where: { is_active: true, role: 'purchaser', assignmentsAsUser: { some: { po_id: poId } } },
    select: { id: true, username: true, full_name: true },
    orderBy: { full_name: 'asc' },
  });
  return users.map((u) => ({ ...u, id: Number(u.id) }));
}

/** Chữ Latin, số, gạch dưới đứng sát tên thì không tính (tránh bắt nhầm email hoặc tên dài hơn). Chữ Hán viết liền vẫn được. */
const WORD = /[\p{Script=Latin}\p{N}_]/u;

/** Id những người được nhắc trong nội dung; tên dài được xét trước. */
export function mentionedIds(body: string, users: { id: number; username: string }[]): number[] {
  const byLength = [...users].sort((a, b) => b.username.length - a.username.length);
  const found = new Set<number>();
  for (let at = body.indexOf('@'); at >= 0; at = body.indexOf('@', at + 1)) {
    if (WORD.test(body.charAt(at - 1))) continue;
    const user = byLength.find((u) => {
      const end = at + 1 + u.username.length;
      return body.slice(at + 1, end).toLowerCase() === u.username.toLowerCase() && !WORD.test(body.charAt(end));
    });
    if (user) found.add(user.id);
  }
  return [...found];
}
