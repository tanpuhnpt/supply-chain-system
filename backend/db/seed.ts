import bcrypt from 'bcryptjs'
import fs from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { config, prisma } from '../src/core.js'
import type { Prisma } from '../src/generated/prisma/client.js'

// Danh mục của các dòng mẫu (khóa và tên khớp danh mục mặc định của màn hình BOM).
const DEMO_CATEGORIES = {
  c3: { vi: 'Phụ kiện trong nước', zh: '本地配件' },
  c4: { vi: 'Phụ kiện nhập khẩu', zh: '海外配件' },
  c6: { vi: 'Bao bì ngoài', zh: '外包装' },
}

/** Ba kho dùng cho dữ liệu mẫu. */
export const LOCATIONS = [
  { code: 'Supplier', note: 'Hàng đang gửi tại nhà cung cấp, chờ chuyển về' },
  { code: 'Warehouse', note: 'Kho chính tại xưởng: nguyên liệu, phụ kiện, bao bì' },
  { code: 'Office', note: 'Tủ mẫu và vật tư văn phòng' },
]

/** Tạo dữ liệu nền (admin, cấu hình); `demo` thêm người dùng và ba kho; `samples` thêm PO, vật tư mẫu nhỏ (test dùng). Schema do `prisma migrate deploy` tạo. */
export async function seed({ demo = false, samples = demo }: { demo?: boolean; samples?: boolean } = {}) {
  const hash = (p: string) => bcrypt.hash(p, 10)
  const user = async (username: string, full_name: string, role: Prisma.UserCreateInput['role'], password: string) => {
    const u = await prisma.user.upsert({
      where: { username },
      update: {},
      create: { username, full_name, role, password_hash: await hash(password) },
    })
    return Number(u.id)
  }

  await user(
    process.env.ADMIN_USERNAME || 'admin',
    process.env.ADMIN_FULL_NAME || 'Quan tri vien',
    'admin',
    process.env.ADMIN_PASSWORD || '12345678',
  )

  if (!demo) return
  const b1 = await user('buyer1', 'Nguyễn Mua Một', 'purchaser', 'buyer123')
  await user('buyer2', 'Trần Mua Hai', 'purchaser', 'buyer123')
  await user('kho1', 'Lê Nhân Viên Kho', 'warehouse', 'kho123')

  for (const l of LOCATIONS) {
    await prisma.location.upsert({ where: { code: l.code }, update: { note: l.note }, create: l })
  }
  if (!samples) return

  const mat = async (code: string, name: string, unit: string) => {
    const m = await prisma.material.upsert({
      where: { code },
      update: { name },
      create: { code, name, unit },
    })
    return Number(m.id)
  }
  const m1 = await mat('TH395-1-RED-B5', 'Vỏ nhựa đỏ B5', 'cái')
  const m2 = await mat('TH395-2-BOX', 'Thùng carton', 'cái')
  const m3 = await mat('TH395-3-SCREW', 'Ốc vít M3', 'cái')

  const po = async (num: string, customer: string, assignee: number | null) => {
    const p = await prisma.purchaseOrder.upsert({
      where: { po_number: num },
      update: { customer },
      create: { po_number: num, customer },
    })
    if (assignee) {
      await prisma.poAssignment.upsert({
        where: { po_id_user_id: { po_id: p.id, user_id: assignee } },
        update: {},
        create: { po_id: p.id, user_id: assignee },
      })
    }
    return Number(p.id)
  }
  const p1 = await po('PO-0806', 'Khách A', b1) // giao cho buyer1
  await po('PO-0901', 'Khách B', null) // chưa giao

  const line = async (
    poId: number,
    no: number,
    code: string,
    mid: number,
    cat: keyof typeof DEMO_CATEGORIES,
    qty: number,
    price: number,
    date: string,
    days: number,
  ) => {
    const exists = await prisma.poLine.findFirst({
      where: { po_id: poId, OR: [{ line_code: code }, { line_no: no }] },
    })
    if (exists) return
    await prisma.poLine.create({
      data: {
        po_id: poId,
        line_no: no,
        line_code: code,
        material_id: mid,
        supplier_name: 'Công ty Nhựa An Phát',
        category_key: cat,
        category_names: DEMO_CATEGORIES[cat],
        purchase_qty: qty,
        contract_qty: qty,
        unit_price: price,
        contract_date: new Date(date),
        lead_time_days: days,
      },
    })
  }
  await line(p1, 1, 'PO-0806-5-16-X04', m1, 'c3', 100, 1.5, '2025-12-22', 7)
  await line(p1, 2, 'PO-0806-5-16-X05', m2, 'c6', 50, 0.8, '2025-12-22', 7)
  await line(p1, 3, 'PO-0806-5-16-X06', m3, 'c4', 1000, 0.02, '2026-12-01', 30)
}

/** Xóa mọi dữ liệu nghiệp vụ và ảnh tải lên; giữ người dùng, phiên đăng nhập, cấu hình và lịch sử migration. */
async function reset() {
  const keep = ['users', 'session', 'settings', '_prisma_migrations']
  const rows = await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`
  const tables = rows.map((r) => r.tablename).filter((t) => !keep.includes(t))
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t}"`).join(', ')} RESTART IDENTITY`)
  await fs.rm(config.uploadDir, { recursive: true, force: true })
  await fs.mkdir(config.uploadDir, { recursive: true })
}

/** `npm run seed`: tài khoản (admin, buyer1, buyer2, kho1), ba kho và dữ liệu giả cỡ nhỏ. `-- --reset` xóa dữ liệu cũ trước. */
async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Không chạy seed dữ liệu giả trên production')
  if (process.argv.includes('--reset')) await reset()
  await seed({ demo: true, samples: false })
  const { seedBulk } = await import('./seed-bulk.js')
  console.table(await seedBulk())
  // Báo luôn các giai đoạn làm mẫu đã trễ, như máy chủ sẽ làm lúc khởi động
  const { checkLateStages } = await import('../src/stageAlerts.js')
  console.log(`Giai đoạn làm mẫu trễ đã báo: ${await checkLateStages()}`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main()
    .then(() => prisma.$disconnect())
    .catch((e) => {
      console.error(e)
      process.exit(1)
    })
}
