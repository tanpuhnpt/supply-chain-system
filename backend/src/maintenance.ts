/* Việc dọn dẹp định kỳ (chạy lúc khởi động và mỗi ngày, từ server.ts):
   - Ảnh bản vẽ BOM không còn trong bàn làm việc nào: lưu BOM chỉ dọn ảnh của chính PO đó, ảnh tải lên rồi bỏ (đóng trang
     trước khi lưu) thì nằm lại mãi.
   - Tệp trong thư mục tải lên không có bản ghi nào trỏ tới (ảnh bản vẽ, ảnh dòng phiếu).
   - Thông báo đã đọc quá 180 ngày.
   Chỉ đụng tới thứ cũ hơn một ngày, để không xóa ảnh vừa tải lên đang chờ lưu. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { config, prisma, type Row } from './core.js';
import { IMAGE_DIR, IMAGE_URL_PREFIX } from './documentPdf.js';

const DAY_MS = 86_400_000;
const GRACE_MS = DAY_MS;
export const NOTIFICATION_KEEP_DAYS = 180;

/** Tệp trong `dir` cũ hơn thời gian chờ mà `keep` không giữ. Thư mục chưa có thì coi như rỗng. */
async function staleFiles(dir: string, keep: (name: string) => boolean) {
  const names = await fs.readdir(dir).catch(() => [] as string[]);
  const out: string[] = [];
  for (const name of names) {
    if (keep(name)) continue;
    const stat = await fs.stat(path.join(dir, name)).catch(() => null);
    if (stat?.isFile() && Date.now() - stat.mtimeMs > GRACE_MS) out.push(path.join(dir, name));
  }
  return out;
}

const unlinkAll = (files: string[]) => Promise.all(files.map((f) => fs.unlink(f).catch(() => {})));

/** Ảnh bản vẽ mà bàn làm việc của PO không còn nhắc tới (state.images[].src kết thúc bằng /bom/images/<id>). */
export async function cleanBomImages() {
  const orphans = await prisma.$queryRaw<{ id: bigint; file_url: string }[]>`
    SELECT i.id, i.file_url FROM bom_images i
    LEFT JOIN bom_workspaces w ON w.po_id = i.po_id
    WHERE i.created_at < now() - interval '1 day'
      AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof(w.state->'images') = 'array' THEN w.state->'images' ELSE '[]'::jsonb END) im
        WHERE im->>'src' ~ ('/bom/images/' || i.id || '([?#].*)?$'))`;
  if (orphans.length) await prisma.bomImage.deleteMany({ where: { id: { in: orphans.map((o) => o.id) } } });
  await unlinkAll(orphans.map((o) => path.join(config.uploadDir, o.file_url)));

  // Tệp không có bản ghi (ví dụ ghi tệp xong thì máy chủ dừng trước khi lưu bản ghi)
  const known = new Set((await prisma.bomImage.findMany({ select: { file_url: true } })).map((r) => path.basename(r.file_url)));
  const loose = await staleFiles(path.join(config.uploadDir, 'bom'), (name) => known.has(name));
  await unlinkAll(loose);
  return orphans.length + loose.length;
}

/** Ảnh dòng phiếu không thuộc dòng phiếu hay vật tư nào (tải lên trong lúc soạn rồi bỏ phiếu). */
export async function cleanDocumentImages() {
  const used = await prisma.$queryRaw<Row[]>`
    SELECT image_url FROM document_lines WHERE image_url LIKE ${IMAGE_URL_PREFIX + '%'}
    UNION SELECT image_url FROM materials WHERE image_url LIKE ${IMAGE_URL_PREFIX + '%'}`;
  const keep = new Set(used.map((r) => String(r.image_url).slice(IMAGE_URL_PREFIX.length)));
  const files = await staleFiles(IMAGE_DIR, (name) => keep.has(name));
  await unlinkAll(files);
  return files.length;
}

/** Xóa thông báo đã đọc quá hạn lưu. */
export async function pruneOldRows() {
  const { count } = await prisma.notification.deleteMany({
    where: { is_read: true, created_at: { lt: new Date(Date.now() - NOTIFICATION_KEEP_DAYS * DAY_MS) } },
  });
  return { notifications: count };
}

export async function runMaintenance() {
  return { bomImages: await cleanBomImages(), documentImages: await cleanDocumentImages(), ...(await pruneOldRows()) };
}

/** Chạy một phút sau khi khởi động rồi mỗi ngày (không giữ tiến trình sống). */
export function startMaintenance() {
  const run = () => runMaintenance().catch((e) => console.error('Dọn dẹp định kỳ lỗi:', e instanceof Error ? e.message : e));
  setTimeout(run, 60_000).unref();
  setInterval(run, DAY_MS).unref();
}
