/* Dữ liệu giả số lượng lớn, giống một hệ thống đã chạy khoảng sáu tháng: PO kèm BOM và bản vẽ, dòng vật tư,
   giao dịch kho, kiểm kê, chứng từ PDF, bình luận, thông báo. Được gọi từ `npm run seed` (db/seed.ts).
   Chỉ chạy trên CSDL chưa có PO và giao dịch kho. Không tạo tài khoản: dùng người đang có, theo vai trò.
   Số liệu khớp quy tắc của ứng dụng: tồn không âm ở mọi thời điểm, trạng thái dòng theo số đã nhận,
   mã dòng sinh từ BOM bằng `planLines`, câu thông báo đúng mẫu của các lời gọi notify(). */
import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { deflateSync } from 'node:zlib'
import { config, prisma } from '../src/core.js'
import { planLines } from '../src/bomLines.js'
import { renderPdf } from '../src/documentPdf.js'
import { mentionedIds } from '../src/mentions.js'
import type { DocType, LineStatus, Prisma, TxnType } from '../src/generated/prisma/client.js'
import { LOCATIONS } from './seed.js'

// --- Ngẫu nhiên lặp lại được, thời gian ----------------------------------------------
let state = 20261201
const random = () => {
  state = (state + 0x6d2b79f5) | 0
  let t = Math.imul(state ^ (state >>> 15), 1 | state)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const int = (a: number, b: number) => a + Math.floor(random() * (b - a + 1))
const chance = (p: number) => random() < p
const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]
const sample = <T>(list: readonly T[], n: number) => {
  const copy = [...list]
  return Array.from({ length: Math.min(n, copy.length) }, () => copy.splice(Math.floor(random() * copy.length), 1)[0])
}

const NOW = new Date()
const DAY = 86_400_000
/** Thời điểm cách đây `n` ngày, trong giờ làm việc; không vượt quá hiện tại. */
const daysAgo = (n: number) => {
  const d = new Date(NOW.getTime() - n * DAY)
  d.setHours(int(8, 17), int(0, 59), int(0, 59), 0)
  return d > NOW ? new Date(NOW.getTime() - int(1, 90) * 60_000) : d
}
/** Sau mốc `from` khoảng [min, max] ngày, trong giờ làm việc; quá hiện tại thì rải vào khoảng từ `from` tới nay. */
const after = (from: Date, min: number, max: number) => {
  const d = new Date(from.getTime() + (min + random() * (max - min)) * DAY)
  d.setHours(int(8, 17), int(0, 59), int(0, 59), 0)
  if (d <= from) d.setTime(from.getTime() + int(5, 90) * 60_000)
  return d < NOW ? d : new Date(from.getTime() + random() * Math.max(0, NOW.getTime() - from.getTime()))
}
const two = (n: number) => String(n).padStart(2, '0')
const ymd = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`

// --- Danh sách mẫu -------------------------------------------------------------------
const SUPPLIERS = [
  'Công ty Nhựa An Phát',
  'Công ty TNHH Bao bì Tân Tiến',
  'Cơ khí chính xác Minh Quân',
  'Công ty CP Điện tử Sao Việt',
  'In ấn Hoàng Gia',
  'Công ty TNHH Cao su Đại Phát',
  'Kim khí Thành Đạt',
  '东莞宏达五金制品有限公司',
  '深圳市华盛电子有限公司',
  '广州新美包装材料有限公司',
  '佛山市顺德模具厂',
  '宁波恒力塑胶有限公司',
  'Công ty TNHH Dây điện Phú Thịnh',
  'Gỗ và Mây tre Hòa Bình',
]
const CUSTOMERS = [
  'Nordic Home AB',
  'GreenLeaf Living Inc.',
  'Công ty CP Nội thất Việt Á',
  '上海悦家贸易有限公司',
  'Maison Lumière SARL',
  'Sakura Trading Co.',
  'Công ty TNHH Gia dụng Phương Nam',
  '杭州优品电子商务有限公司',
  'BrightWay Retail Ltd.',
  'Hanse Import GmbH',
]
/** [chữ tiếng Việt, chữ Hán] */
const PRODUCTS: [string, string][] = [
  ['Đèn bàn LED', 'LED台灯'],
  ['Hộp đựng mỹ phẩm', '化妆品收纳盒'],
  ['Bình giữ nhiệt', '保温杯'],
  ['Quạt mini để bàn', '迷你台扇'],
  ['Giá treo tường', '壁挂架'],
  ['Máy khuếch tán tinh dầu', '香薰机'],
  ['Kệ gỗ ba tầng', '三层木架'],
  ['Cân nhà bếp', '厨房秤'],
  ['Hộp cơm điện', '电热饭盒'],
  ['Đồng hồ treo tường', '挂钟'],
  ['Ghế xếp dã ngoại', '户外折叠椅'],
  ['Loa bluetooth', '蓝牙音箱'],
]
interface Part {
  vi: string
  zh: string
  spec: string
  mat: string
  unit: string
  price: [number, number]
}
const part = (vi: string, zh: string, spec: string, mat: string, unit: string, min: number, max: number): Part => ({
  vi,
  zh,
  spec,
  mat,
  unit,
  price: [min, max],
})
/** Linh kiện theo khóa danh mục của BOM. */
const PARTS: Record<string, Part[]> = {
  c1: [
    part('Thân sản phẩm', '产品主体', '180×120×95 mm', 'ABS', 'cái', 2, 8),
    part('Cụm lắp ráp chính', '主组件', 'Theo bản vẽ A', 'ABS + PC', 'bộ', 3, 12),
  ],
  c2: [
    part('Khuôn ép thân', '主体注塑模', '2 lòng khuôn', 'Thép P20', 'bộ', 800, 3200),
    part('Khuôn ép nắp', '盖子注塑模', '4 lòng khuôn', 'Thép 718H', 'bộ', 600, 2400),
  ],
  c3: [
    part('Vít đầu tròn', '圆头螺丝', 'M3×8', 'Inox 304', 'cái', 0.01, 0.05),
    part('Vít tự khoan', '自攻螺丝', 'M4×12', 'Thép mạ kẽm', 'cái', 0.01, 0.06),
    part('Đệm cao su', '橡胶垫', 'Ø12×3 mm', 'NBR', 'cái', 0.02, 0.1),
    part('Lò xo nén', '压缩弹簧', 'Ø6×20 mm', 'Thép SUS', 'cái', 0.03, 0.12),
    part('Nắp trên', '上盖', '180×120×22 mm', 'ABS', 'cái', 0.4, 1.8),
    part('Đế dưới', '底座', '175×115×18 mm', 'PP', 'cái', 0.35, 1.5),
    part('Gioăng chống nước', '防水圈', 'Ø86×2.5 mm', 'Silicone', 'cái', 0.05, 0.25),
    part('Bản lề', '铰链', '40×30 mm', 'Hợp kim kẽm', 'cái', 0.15, 0.6),
    part('Chân đế chống trượt', '防滑脚垫', 'Ø18×4 mm', 'TPE', 'cái', 0.02, 0.09),
    part('Tay cầm', '提手', 'Dài 160 mm', 'PP + TPR', 'cái', 0.3, 1.1),
    part('Dây nguồn', '电源线', '1.5 m, 2 lõi', 'Đồng bọc PVC', 'sợi', 0.5, 1.4),
  ],
  c4: [
    part('Bo mạch điều khiển', 'PCB控制板', '62×38 mm', 'FR-4', 'cái', 1.2, 4.5),
    part('Chip LED', 'LED灯珠', 'SMD 2835, 3000K', 'Bán dẫn', 'cái', 0.02, 0.09),
    part('Pin sạc', '充电电池', '18650, 2600 mAh', 'Li-ion', 'cái', 1.5, 3.2),
    part('Mô tơ DC', '直流电机', '5V, 3000 vòng/phút', 'Thép + đồng', 'cái', 0.9, 2.8),
    part('Cổng sạc USB-C', 'Type-C接口', '16 chân', 'Hợp kim đồng', 'cái', 0.08, 0.3),
    part('Công tắc cảm ứng', '触摸开关', 'Ø14 mm', 'PC', 'cái', 0.2, 0.7),
    part('Nam châm', '磁铁', 'Ø10×2 mm', 'NdFeB N35', 'cái', 0.04, 0.15),
    part('Loa nhỏ', '小喇叭', 'Ø40 mm, 4Ω 3W', 'Giấy + sắt', 'cái', 0.6, 1.9),
  ],
  c5: [
    part('Túi PE', 'PE袋', '25×35 cm, dày 0.05 mm', 'PE', 'cái', 0.01, 0.04),
    part('Xốp định hình', '泡沫内衬', 'Theo khuôn', 'EPE', 'bộ', 0.1, 0.45),
    part('Giấy lụa gói', '拷贝纸', '50×70 cm', 'Giấy', 'tờ', 0.01, 0.03),
    part('Gói hút ẩm', '干燥剂', '5 g', 'Silica gel', 'gói', 0.01, 0.03),
  ],
  c6: [
    part('Hộp màu', '彩盒', '200×140×110 mm', 'Giấy ivory 350gsm', 'cái', 0.18, 0.7),
    part('Thùng carton', '外箱', '620×440×360 mm, 5 lớp', 'Carton sóng', 'cái', 0.6, 1.6),
    part('Băng keo in logo', '印字胶带', 'Rộng 48 mm', 'BOPP', 'cuộn', 0.5, 1.2),
    part('Dây đai thùng', '打包带', 'Rộng 12 mm', 'PP', 'cuộn', 4, 9),
  ],
  c9: [
    part('Sách hướng dẫn', '说明书', 'A5, 8 trang', 'Giấy couche 128gsm', 'cuốn', 0.04, 0.15),
    part('Tem mã vạch', '条码标签', '50×30 mm', 'Decal', 'tờ', 0.005, 0.02),
    part('Phiếu bảo hành', '保修卡', '90×60 mm', 'Giấy 250gsm', 'tờ', 0.01, 0.05),
  ],
}
/** Danh mục và màu mặc định của màn hình BOM (frontend/src/pages/bom/lib/config.ts). */
const CATEGORIES = [
  ['产品', 'Sản phẩm', '#2563eb'],
  ['模具', 'Khuôn', '#7c3aed'],
  ['本地配件', 'Phụ kiện trong nước', '#16a34a'],
  ['海外配件', 'Phụ kiện nhập khẩu', '#ea580c'],
  ['内包装', 'Bao bì trong', '#0891b2'],
  ['外包装', 'Bao bì ngoài', '#db2777'],
  ['运输', 'Vận chuyển', '#ca8a04'],
  ['图纸', 'Bản vẽ', '#475569'],
  ['印刷品', 'Bản in', '#dc2626'],
  ['作业指导书', 'Hướng dẫn công việc', '#0d9488'],
].map(([zh, vi, color], i) => ({ id: `c${i + 1}`, names: { vi, zh }, color, open: true }))

const POSITIONS: Record<string, string[]> = {
  Warehouse: ['Kệ A1', 'Kệ A2', 'Kệ B1', 'Kệ B3', 'Dãy C1', 'Dãy C2', 'Khu chờ kiểm', 'Pallet 04', 'Pallet 11'],
  Supplier: ['Khu chờ giao', 'Lô gia công 1', 'Lô gia công 2'],
  Office: ['Tủ mẫu 1', 'Tủ mẫu 2'],
}

// --- Ảnh bản vẽ (PNG tự dựng, không cần thư viện) ------------------------------------
const IMG_W = 1600
const IMG_H = 1000
const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const chunk = (type: string, data: Buffer) => {
  const body = Buffer.concat([Buffer.from(type), data])
  let c = 0xffffffff
  for (const b of body) c = CRC[(c ^ b) & 255] ^ (c >>> 8)
  const out = Buffer.alloc(body.length + 8)
  out.writeUInt32BE(data.length, 0)
  body.copy(out, 4)
  out.writeUInt32BE((c ^ 0xffffffff) >>> 0, body.length + 4)
  return out
}
/** Bản vẽ giả: khung, ô tên, và mỗi linh kiện một hình quanh điểm (x, y) kèm đường kích thước. */
function drawing(points: { x: number; y: number }[]) {
  const px = Buffer.alloc((IMG_W * 3 + 1) * IMG_H, 255)
  for (let y = 0; y < IMG_H; y++) px[y * (IMG_W * 3 + 1)] = 0 // byte lọc đầu mỗi dòng
  const dot = (x: number, y: number, [r, g, b]: number[]) => {
    if (x < 0 || y < 0 || x >= IMG_W || y >= IMG_H) return
    const i = y * (IMG_W * 3 + 1) + 1 + x * 3
    px[i] = r
    px[i + 1] = g
    px[i + 2] = b
  }
  const fill = (x: number, y: number, w: number, h: number, color: number[]) => {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) dot(x + i, y + j, color)
  }
  const box = (x: number, y: number, w: number, h: number, color: number[], t = 3) => {
    fill(x, y, w, t, color)
    fill(x, y + h - t, w, t, color)
    fill(x, y, t, h, color)
    fill(x + w - t, y, t, h, color)
  }
  const circle = (cx: number, cy: number, r: number, color: number[]) => {
    for (let y = -r; y <= r; y++)
      for (let x = -r; x <= r; x++) {
        const d = Math.hypot(x, y)
        if (d <= r && d >= r - 3) dot(cx + x, cy + y, color)
      }
  }
  const ink = [30, 58, 95]
  const thin = [150, 170, 190]
  const shade = [235, 242, 249]
  for (let x = 100; x < IMG_W; x += 100) fill(x, 20, 1, IMG_H - 40, [238, 241, 245])
  for (let y = 100; y < IMG_H; y += 100) fill(20, y, IMG_W - 40, 1, [238, 241, 245])
  box(20, 20, IMG_W - 40, IMG_H - 40, ink, 4)
  box(IMG_W - 420, IMG_H - 160, 400, 140, ink)
  for (let i = 1; i < 4; i++) fill(IMG_W - 420, IMG_H - 160 + i * 35, 400, 2, thin)
  points.forEach((p, i) => {
    const cx = Math.round(p.x * IMG_W)
    const cy = Math.round(p.y * IMG_H)
    const w = int(110, 180)
    const h = int(80, 130)
    if (i % 3 === 1) {
      circle(cx, cy, Math.round(h / 2), ink)
      circle(cx, cy, Math.round(h / 5), ink)
    } else {
      fill((cx - w / 2) | 0, (cy - h / 2) | 0, w, h, shade)
      box((cx - w / 2) | 0, (cy - h / 2) | 0, w, h, ink)
      if (i % 3 === 2) box((cx - w / 4) | 0, (cy - h / 4) | 0, (w / 2) | 0, (h / 2) | 0, thin, 2)
    }
    fill((cx - w / 2) | 0, (cy + h / 2 + 14) | 0, w, 2, thin)
    fill((cx - w / 2) | 0, (cy + h / 2 + 8) | 0, 2, 14, thin)
    fill((cx + w / 2 - 2) | 0, (cy + h / 2 + 8) | 0, 2, 14, thin)
  })
  const head = Buffer.alloc(13)
  head.writeUInt32BE(IMG_W, 0)
  head.writeUInt32BE(IMG_H, 4)
  head[8] = 8
  head[9] = 2
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(px)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}
/** Vị trí `n` linh kiện: lưới năm cột, chừa góc ô tên. */
const layout = (n: number) =>
  Array.from({ length: n }, (_, i) => {
    const cols = 5
    const rows = Math.ceil(n / cols)
    const x = (((i % cols) + 0.5) / cols) * 0.94 + 0.03
    const y = ((Math.floor(i / cols) + 0.5) / rows) * 0.76 + 0.04
    return { x: Number((x + (random() - 0.5) * 0.04).toFixed(4)), y: Number((y + (random() - 0.5) * 0.04).toFixed(4)) }
  })

// --- Chạy -----------------------------------------------------------------------------
type Stage = 'closed' | 'delivering' | 'producing' | 'sourcing' | 'new'
type Person = { id: number; full_name: string; username: string }
interface Line {
  id: number
  poId: number
  code: string
  materialId: number
  contract: number
  stage: LineStatus
  supplier: string | null
  customer: string
  created: Date
  buyer: Person
}
/** Việc làm thay đổi tồn kho, mô phỏng theo thứ tự thời gian. */
type Move =
  | {
      kind: 'in'
      at: Date
      material: number
      location: string
      position: string
      qty: number
      line: Line
      user: Person
      note: string | null
    }
  | { kind: 'out'; at: Date; material: number; share: number; user: Person; line: Line | null; customer: string; note: string | null }
  | { kind: 'count'; at: Date; material: number; location: string; position: string; drift: number; user: Person }
interface Moved {
  id: number
  type: TxnType
  at: Date
  material: number
  location: string
  position: string | null
  delta: number
  system: number | null
  counted: number | null
  user: Person
  partner: string | null
}

export async function seedBulk() {
  if (process.env.NODE_ENV === 'production') throw new Error('Không chạy seed dữ liệu giả trên production')
  if ((await prisma.purchaseOrder.count()) || (await prisma.stockTransaction.count())) {
    throw new Error('CSDL đã có PO hoặc giao dịch kho: seed dữ liệu giả chỉ chạy trên CSDL trống')
  }
  const users = await prisma.user.findMany({ where: { is_active: true }, orderBy: { id: 'asc' } })
  const people = (role: string) =>
    users.filter((u) => u.role === role).map((u) => ({ id: Number(u.id), full_name: u.full_name, username: u.username }))
  const admins = people('admin')
  const admin = admins[0]
  const buyers = people('purchaser').length ? people('purchaser') : admins
  const keepers = people('warehouse').length ? people('warehouse') : admins

  const locationId = new Map<string, number>()
  for (const l of LOCATIONS) {
    const row = await prisma.location.upsert({ where: { code: l.code }, update: { note: l.note }, create: l })
    locationId.set(l.code, Number(row.id))
  }

  const moves: Move[] = []
  const lines: Line[] = []
  const materials = new Map<number, { code: string; name: string; min: number | null }>()
  const notes: Prisma.NotificationCreateManyInput[] = []
  const recent = (at: Date, days: number) => NOW.getTime() - at.getTime() < days * DAY
  const notify = (to: number[], type: string, ref_entity: string, ref_id: number, body: string, at: Date) => {
    for (const user_id of new Set(to)) notes.push({ user_id, type, ref_entity, ref_id, body, created_at: at, is_read: !recent(at, 4) })
  }

  // --- PO, BOM, dòng vật tư ---
  // 14 PO: 4 đã đóng, 3 đang giao, 3 đang sản xuất, 2 đang tìm nguồn, 2 mới (PO cuối chưa có BOM)
  const PO_COUNT = 14
  for (let n = 0; n < PO_COUNT; n++) {
    const stage: Stage = n < 4 ? 'closed' : n < 7 ? 'delivering' : n < 10 ? 'producing' : n < 12 ? 'sourcing' : 'new'
    const age =
      stage === 'closed'
        ? 175 - n * 14
        : stage === 'delivering'
          ? 90 - (n - 4) * 12
          : stage === 'producing'
            ? 55 - (n - 7) * 9
            : stage === 'sourcing'
              ? 28 - (n - 10) * 9
              : int(1, 3)
    const created = daysAgo(Math.max(1, age))
    const poNumber = `RFQ-${1051 + n}`
    const [productVi, productZh] = PRODUCTS[n % PRODUCTS.length]
    const customer = pick(CUSTOMERS)
    const po = await prisma.purchaseOrder.create({
      data: {
        po_number: poNumber,
        customer,
        status: stage === 'closed' ? 'closed' : 'open',
        due_warning_days: pick([5, 7, 7, 7, 10, 14]),
        note: chance(0.45)
          ? pick([`${productVi} — đơn lặp lại`, `${productVi}, giao gấp`, `${productZh}：客户要求加强包装`, `${productVi} bản màu mới`])
          : productVi,
        created_by: admin.id,
        created_at: created,
      },
    })
    const poId = Number(po.id)
    // Vài PO chưa giao cho ai
    const assigned = stage === 'new' && n % 2 === 0 ? [] : sample(buyers, buyers.length > 1 && chance(0.25) ? 2 : 1)
    const assignedAt = after(created, 0, 1)
    for (const b of assigned) {
      await prisma.poAssignment.create({ data: { po_id: poId, user_id: b.id, assigned_by: admin.id, assigned_at: assignedAt } })
      if (recent(assignedAt, 30))
        notify([b.id], 'po_assigned', 'purchase_orders', poId, `Bạn được giao phụ trách PO ${poNumber}`, assignedAt)
    }
    if (n === PO_COUNT - 1) continue // PO vừa tạo, chưa có BOM

    // Bàn làm việc BOM: bản vẽ và marker, đánh số theo thứ tự danh mục
    const chosen = (
      [
        ['c1', 1, 1],
        ['c2', 0, 2],
        ['c3', 3, 8],
        ['c4', 1, 5],
        ['c5', 1, 3],
        ['c6', 1, 3],
        ['c9', 0, 2],
      ] as const
    ).flatMap(([cat, min, max]) => sample(PARTS[cat], int(min, max)).map((p) => ({ cat, p })))
    const points = layout(chosen.length)
    const file = `bom/${randomUUID()}.png`
    await fs.mkdir(path.join(config.uploadDir, 'bom'), { recursive: true })
    await fs.writeFile(path.join(config.uploadDir, file), drawing(points))
    const buyer = assigned[0] ?? admin
    const bomAt = after(assignedAt, 0.1, 2)
    const image = await prisma.bomImage.create({
      data: { po_id: poId, file_url: file, name: `${poNumber} — ${productVi}.png`, uploaded_by: buyer.id, created_at: bomAt },
    })
    const items = chosen.map(({ cat, p }, i) => ({
      id: `i${i + 1}_${poId}`,
      no: i + 1,
      catId: cat,
      imgId: 'img1',
      ...points[i],
      data: { name: `${p.vi}${cat === 'c1' ? ` ${productVi.toLowerCase()}` : ''} / ${p.zh}`, spec: p.spec, mat: p.mat },
    }))
    const bom = {
      po: poNumber,
      zoom: 0.55,
      pan: { x: 40, y: 40 },
      grid: true,
      cell: 100,
      current: 0,
      seq: items.length,
      cats: CATEGORIES,
      items,
      images: [{ id: 'img1', src: `/api/pos/${poId}/bom/images/${image.id}`, ox: 0, oy: 0, w: IMG_W, h: IMG_H, nw: IMG_W, nh: IMG_H }],
    }
    const generate = !(stage === 'new' && n % 2 === 0) // BOM đã lưu nhưng chưa sinh dòng
    const generatedAt = after(bomAt, 0.05, 1)
    await prisma.bomWorkspace.create({
      data: {
        po_id: poId,
        state: bom,
        updated_by: buyer.id,
        updated_at: generatedAt,
        generated_at: generate ? generatedAt : null,
        generated_by: generate ? buyer.id : null,
      },
    })
    if (!generate) continue
    const plan = planLines(bom, poNumber)
    if (plan.issues.length) throw new Error(`BOM mẫu của ${poNumber} sai: ${JSON.stringify(plan.issues)}`)

    for (const [i, planned] of plan.lines.entries()) {
      const p = chosen.find((_, k) => items[k].id === planned.itemId)!.p
      const material = await prisma.material.create({
        data: { code: planned.code, name: planned.name, spec: planned.spec, material: planned.material, unit: p.unit },
      })
      const materialId = Number(material.id)
      materials.set(materialId, { code: planned.code, name: planned.name, min: null })

      let status: LineStatus =
        stage === 'closed'
          ? 'delivered'
          : stage === 'delivering'
            ? pick(['delivered', 'delivered', 'delivered', 'half_delivery', 'half_delivery', 'in_production'] as const)
            : stage === 'producing'
              ? pick(['in_production', 'in_production', 'in_production', 'half_delivery', 'prototyping', 'delivered'] as const)
              : stage === 'sourcing'
                ? pick(['pending', 'inquiry', 'inquiry', 'prototyping', 'prototyping', 'in_production'] as const)
                : pick(['pending', 'pending', 'inquiry'] as const)
      const received = status === 'delivered' || status === 'half_delivery'
      const ordered = received || status === 'in_production'
      const isMold = planned.categoryKey === 'c2'
      const perSet = isMold ? 1 : planned.categoryKey === 'c3' || planned.categoryKey === 'c4' ? pick([1, 1, 2, 4, 8]) : 1
      const sets = pick([300, 500, 800, 1000, 1200, 2000, 3000])
      const contract = isMold ? int(1, 2) : sets * perSet
      if (status === 'half_delivery' && contract < 2) status = 'delivered' // một đơn vị thì không nhận một phần được
      const lead = isMold ? int(35, 50) : int(10, 40)
      // Ngày hẹn so với hôm nay: dòng đã xong thì trong quá khứ; dòng đang chờ trải từ quá hạn tới còn xa
      const poAge = Math.floor((NOW.getTime() - created.getTime()) / DAY)
      const dueIn =
        status === 'delivered' ? -Math.max(0, poAge - lead - int(0, 8)) : chance(0.18) ? -int(1, 14) : chance(0.3) ? int(0, 6) : int(8, 35)
      const contractAgo = Math.max(0, Math.min(Math.max(0, poAge - 2), lead - dueIn))
      const contractDate = ordered ? new Date(ymd(new Date(NOW.getTime() - contractAgo * DAY))) : null
      const quoted = status !== 'pending'
      const lineCreated = generatedAt
      const row = await prisma.poLine.create({
        data: {
          po_id: poId,
          line_no: i + 1,
          line_code: planned.code,
          material_id: materialId,
          bom_item_id: planned.itemId,
          category_key: planned.categoryKey,
          category_names: planned.categoryNames,
          status,
          supplier_name: quoted && !(status === 'inquiry' && chance(0.4)) ? pick(SUPPLIERS) : null,
          purchase_qty: ordered ? contract + (chance(0.25) ? Math.ceil(contract * 0.02) : 0) : quoted ? contract : 0,
          contract_qty: ordered ? contract : 0,
          unit_price: ordered || status === 'prototyping' ? Number((p.price[0] + random() * (p.price[1] - p.price[0])).toFixed(4)) : 0,
          contract_date: contractDate,
          lead_time_days: ordered ? lead : null,
          is_key_focus: chance(isMold ? 0.4 : 0.07),
          is_confirmed: ordered ? chance(0.85) : false,
          contract_done: ordered,
          prepayment_done: ordered && (received || chance(0.7)),
          final_payment_done: status === 'delivered' && (stage === 'closed' || chance(0.5)),
          drawing_no: chance(0.7) ? `DWG-${poNumber.slice(4)}-${two(i + 1)}` : null,
          qty_per_set: perSet,
          price_compare_url: quoted && chance(0.15) ? `https://example.com/bao-gia/${poNumber.toLowerCase()}-${i + 1}` : null,
          note: chance(0.14)
            ? pick([
                'Chờ khách duyệt mẫu màu',
                'Giao kèm chứng nhận chất lượng',
                '需提供RoHS报告',
                'Đóng gói 50 cái mỗi túi',
                '交期紧，请跟进',
                'Giá đã gồm vận chuyển',
              ])
            : null,
        },
      })
      const lineId = Number(row.id)
      const line: Line = {
        id: lineId,
        poId,
        code: planned.code,
        materialId,
        contract,
        stage: status,
        supplier: row.supplier_name,
        customer,
        created: lineCreated,
        buyer,
      }
      lines.push(line)

      // Lịch sử trạng thái và các lần nhận hàng
      const steps = ['pending', 'inquiry', 'prototyping', 'in_production'] as LineStatus[]
      const reached = received ? 3 : steps.indexOf(status)
      const orderedAt = contractDate ? new Date(Math.max(contractDate.getTime() + 9 * 3_600_000, lineCreated.getTime())) : lineCreated
      const history: Prisma.PoLineStatusHistoryCreateManyInput[] = []
      let at = lineCreated
      for (let k = 1; k <= reached; k++) {
        at = k === 3 ? (orderedAt > at ? orderedAt : after(at, 0.1, 1)) : after(at, 0.1, 2)
        history.push({ po_line_id: lineId, from_status: steps[k - 1], to_status: steps[k], user_id: buyer.id, at })
      }
      if (received) {
        const total = status === 'delivered' ? contract : Math.max(1, Math.floor(contract * (0.25 + random() * 0.55)))
        const parts = total > 1 ? int(1, status === 'delivered' ? 3 : 2) : 1
        const location = chance(0.84) ? 'Warehouse' : chance(0.7) ? 'Supplier' : 'Office'
        const position = pick(POSITIONS[location])
        const keeper = pick(keepers)
        let left = total
        let when = at
        for (let k = 0; k < parts; k++) {
          const qty = k === parts - 1 ? left : Math.max(1, Math.floor(left * (0.35 + random() * 0.3)))
          left -= qty
          when = after(when, 1, stage === 'closed' ? 8 : 5)
          moves.push({
            kind: 'in',
            at: when,
            material: materialId,
            location,
            position,
            qty,
            line,
            user: keeper,
            note: chance(0.2)
              ? pick(['Đủ chứng từ', 'Thiếu tem một thùng', '外箱有轻微破损', 'Đã kiểm đếm cùng nhà cung cấp', 'Giao đợt đầu'])
              : null,
          })
          // Xuất cho sản xuất, giao khách sau khi nhận
          if (chance(stage === 'closed' ? 0.9 : 0.4)) {
            moves.push({
              kind: 'out',
              at: after(when, 0.5, 12),
              material: materialId,
              share: stage === 'closed' ? 0.5 + random() * 0.5 : 0.2 + random() * 0.5,
              user: pick(keepers),
              line,
              customer,
              note: chance(0.2) ? `Xuất cho đơn ${poNumber}` : null,
            })
          }
          if (left <= 0) break
        }
        // Kiểm kê chỉ làm trên vật tư đã nhập kho theo PO, nên luôn sau lần nhận cuối
        for (let k = chance(0.28) ? int(1, 2) : 0; k > 0; k--) {
          moves.push({
            kind: 'count',
            at: after(when, 1, 40),
            material: materialId,
            location,
            position,
            drift: chance(0.4) ? 0 : int(-8, 4),
            user: admin,
          })
        }
      }
      await prisma.poLineStatusHistory.createMany({ data: history })
      // Tiến độ làm mẫu: dòng đang làm mẫu có 6 giai đoạn, kế hoạch liên tiếp từ lúc tạo dòng; thực tế làm xong tới giai đoạn thứ `done`
      if (status === 'prototyping') {
        const STAGE_KEYS = ['mold_shipping', 'trial_planning', 'trial_run', 'insert_making', 'production_check', 'shipment']
        const day = (d: Date) => new Date(ymd(d))
        const done = int(0, 5) // số giai đoạn đã xong
        let from = new Date(lineCreated.getTime() + int(1, 3) * DAY)
        const rows = STAGE_KEYS.map((stage, k) => {
          const len = int(3, 9)
          const planned_start = day(from)
          const planned_end = day(new Date(from.getTime() + (len - 1) * DAY))
          from = new Date(planned_end.getTime() + int(0, 2) * DAY + DAY)
          const slip = int(-1, 3) * DAY // thực tế lệch so với kế hoạch
          const actual_start = k <= done ? day(new Date(Math.min(planned_start.getTime() + slip, NOW.getTime()))) : null
          const finished = k < done && actual_start
          const actual_end = finished
            ? day(new Date(Math.min(Math.max(planned_end.getTime() + slip, actual_start.getTime()), NOW.getTime())))
            : null
          return { po_line_id: lineId, stage, planned_start, planned_end, actual_start, actual_end }
        })
        await prisma.poLineStage.createMany({ data: rows })
      }
    }
  }

  // --- Sổ kho: chạy theo thời gian để tồn không bao giờ âm ---
  const stock = new Map<string, { material: number; location: string; position: string | null; qty: number }>()
  const place = (material: number, location: string, position: string | null) => {
    const key = JSON.stringify([material, location, position])
    if (!stock.has(key)) stock.set(key, { material, location, position, qty: 0 })
    return stock.get(key)!
  }
  const done: Moved[] = []
  const lineReceived = new Map<number, number>()
  moves.sort((a, b) => a.at.getTime() - b.at.getTime())
  for (const m of moves) {
    const write = async (
      type: TxnType,
      location: string,
      position: string | null,
      delta: number,
      lineId: number | null,
      note: string | null,
    ) => {
      const row = await prisma.stockTransaction.create({
        data: {
          material_id: m.material,
          location_id: locationId.get(location)!,
          position,
          po_line_id: lineId,
          type,
          qty_delta: delta,
          note,
          user_id: m.user.id,
          created_at: m.at,
        },
      })
      return Number(row.id)
    }
    if (m.kind === 'in') {
      const id = await write('inbound', m.location, m.position, m.qty, m.line.id, m.note)
      place(m.material, m.location, m.position).qty += m.qty
      done.push({
        id,
        type: 'inbound',
        at: m.at,
        material: m.material,
        location: m.location,
        position: m.position,
        delta: m.qty,
        system: null,
        counted: null,
        user: m.user,
        partner: m.line.supplier,
      })
      const before = lineReceived.get(m.line.id) ?? 0
      const now = before + m.qty
      lineReceived.set(m.line.id, now)
      const to: LineStatus = now >= m.line.contract ? 'delivered' : 'half_delivery'
      const from: LineStatus = before > 0 ? 'half_delivery' : 'in_production'
      if (to !== from) {
        await prisma.poLineStatusHistory.create({
          data: { po_line_id: m.line.id, from_status: from, to_status: to, user_id: m.user.id, at: m.at },
        })
        if (to === 'delivered' && recent(m.at, 21))
          notify(
            [...admins.map((a) => a.id), m.line.buyer.id],
            'line_delivered',
            'po_lines',
            m.line.id,
            `Dòng ${m.line.code} đã nhận đủ hàng`,
            m.at,
          )
      }
    } else if (m.kind === 'out') {
      const from = [...stock.values()].filter((p) => p.material === m.material && p.qty > 0).sort((a, b) => b.qty - a.qty)[0]
      if (!from) continue
      const qty = Math.min(from.qty, Math.max(1, Math.floor(from.qty * m.share)))
      const id = await write('outbound', from.location, from.position, -qty, m.line?.id ?? null, m.note)
      from.qty -= qty
      done.push({
        id,
        type: 'outbound',
        at: m.at,
        material: m.material,
        location: from.location,
        position: from.position,
        delta: -qty,
        system: null,
        counted: null,
        user: m.user,
        partner: m.customer,
      })
    } else {
      const p = place(m.material, m.location, m.position)
      const system = p.qty
      const counted = Math.max(0, system + m.drift)
      const diff = counted - system
      const id = diff ? await write('adjustment', p.location, p.position, diff, null, 'Kiểm kê') : null
      p.qty = counted
      const sheet = await prisma.stocktake.create({
        data: {
          material_id: m.material,
          location_id: locationId.get(p.location)!,
          position: p.position,
          counted_qty: counted,
          system_qty: system,
          diff,
          transaction_id: id,
          user_id: m.user.id,
          created_at: m.at,
        },
      })
      done.push({
        id: id ?? -Number(sheet.id),
        type: 'adjustment',
        at: m.at,
        material: m.material,
        location: p.location,
        position: p.position,
        delta: diff,
        system,
        counted,
        user: m.user,
        partner: null,
      })
    }
  }

  // --- Ngưỡng tồn thấp: đặt cho một phần vật tư đang còn hàng, phần lớn đang đủ, một số đang thấp ---
  const totals = new Map<number, number>()
  for (const p of stock.values()) totals.set(p.material, (totals.get(p.material) ?? 0) + p.qty)
  for (const [index, [id, total]] of sample(
    [...totals].filter(([, total]) => total > 0),
    20,
  ).entries()) {
    const m = materials.get(id)!
    const low = index % 5 === 2
    const min = Math.max(1, Math.round(total * (low ? 1.15 + random() * 0.5 : 0.2 + random() * 0.35)))
    await prisma.material.update({ where: { id }, data: { min_qty: min } })
    if (low)
      notify(
        [...admins, ...people('warehouse')].map((u) => u.id),
        'low_stock',
        'materials',
        id,
        `Tồn thấp: ${m.code} còn ${total} (ngưỡng ${min})`,
        daysAgo(int(0, 9)),
      )
  }

  // --- Chứng từ: gom giao dịch theo ngày (và đối tác), dựng PDF như khi tạo trên ứng dụng ---
  const day = (m: Moved) => ymd(m.at)
  const group = (list: Moved[], key: (m: Moved) => string) => {
    const out = new Map<string, Moved[]>()
    for (const m of list) out.set(key(m), [...(out.get(key(m)) ?? []), m])
    return [...out.values()]
  }
  const drafts: { type: DocType; partner: string | null; rows: Moved[]; notes: string | null }[] = [
    ...sample(
      group(
        done.filter((m) => m.type === 'inbound' && m.partner),
        (m) => `${day(m)}|${m.partner}`,
      ),
      25,
    ).map((rows) => ({ type: 'inbound' as const, partner: rows[0].partner, rows, notes: chance(0.3) ? 'Đã kiểm đếm đủ số lượng.' : null })),
    ...sample(
      group(
        done.filter((m) => m.type === 'outbound'),
        (m) => `${day(m)}|${m.partner}`,
      ),
      22,
    ).map((rows) => ({
      type: 'outbound' as const,
      partner: rows[0].partner,
      rows,
      notes: chance(0.25) ? '请当面清点。Vui lòng kiểm đếm khi nhận.' : null,
    })),
    ...sample(
      group(
        done.filter((m) => m.type === 'adjustment'),
        (m) => ymd(new Date(m.at.getTime() - m.at.getDay() * DAY)),
      ).filter((g) => g.length > 1),
      5,
    ).map((rows) => ({ type: 'stocktake' as const, partner: null, rows: rows.slice(0, 25), notes: 'Kiểm kê định kỳ.' })),
    ...sample(
      group(done, day).filter((g) => new Set(g.map((m) => m.type)).size > 1),
      4,
    ).map((rows) => ({
      type: 'mixed' as const,
      partner: null,
      rows: rows.slice(0, 20),
      notes: chance(0.5) ? 'Tổng hợp biến động trong ngày.' : null,
    })),
  ]
  const issued = drafts
    .map((d) => ({ ...d, at: after(new Date(Math.max(...d.rows.map((m) => m.at.getTime()))), 0.01, 0.2) }))
    .sort((a, b) => a.at.getTime() - b.at.getTime())
  const sequence = new Map<string, number>()
  for (const d of issued) {
    const date = ymd(d.at)
    sequence.set(date, (sequence.get(date) ?? 0) + 1)
    const docNo = `TRIHO-${date.replaceAll('-', '')}-${String(sequence.get(date)).padStart(4, '0')}`
    const summary = d.type === 'stocktake' || d.type === 'mixed'
    const operator = d.rows[0].user
    const docLines = d.rows.map((m, i) => {
      const material = materials.get(m.material)!
      const total = Math.abs(m.delta)
      const boxes = summary ? 1 : pick([1, 2, 4, 5, 10].filter((b) => total % b === 0))
      return {
        line_no: i + 1,
        stock_transaction_id: m.id > 0 ? m.id : null,
        product_name: material.name,
        material_code: material.code,
        qty_per_box: total / boxes,
        boxes,
        image_url: null,
        ...(summary
          ? {
              line_type: m.type,
              occurred_at: m.at,
              location_code: m.location,
              position: m.position,
              qty_delta: m.delta,
              system_qty: m.system,
              counted_qty: m.counted,
            }
          : {}),
      }
    })
    const file = `documents/${docNo}-${randomUUID().slice(0, 8)}.pdf`
    const doc = await prisma.document.create({
      data: {
        doc_no: docNo,
        doc_type: d.type,
        doc_date: new Date(date),
        partner_name: d.partner,
        operator_id: operator.id,
        notes: d.notes,
        pdf_url: file,
        created_at: d.at,
        lines: { create: docLines },
      },
      include: { lines: { orderBy: { line_no: 'asc' } } },
    })
    await fs.mkdir(path.join(config.uploadDir, 'documents'), { recursive: true })
    await fs.writeFile(path.join(config.uploadDir, file), await renderPdf({ ...doc, doc_date: date, operator_name: operator.full_name }))
  }

  // --- Bình luận và trả lời (Admin và người mua hàng), kèm thông báo như ứng dụng ---
  const asks = (buyer: Person) => [
    'Nhà cung cấp báo trễ 3 ngày, đang thúc giao.',
    'Giá đã chốt, gửi hợp đồng trong hôm nay.',
    'Mẫu lần 2 đạt, cho sản xuất hàng loạt.',
    `@${buyer.username} kiểm tra lại số lượng hợp đồng giúp mình.`,
    '供应商说下周一发货。',
    '样品颜色偏深，需要重新打样。',
    'Đã nhận báo giá của hai bên, đề xuất chọn bên giao nhanh hơn.',
    'Cần đặt cọc 30% trước khi sản xuất.',
    '请确认包装方式。',
    'Khách yêu cầu thêm tem phụ tiếng Anh.',
  ]
  const answers = [
    'Đã nhận, mình xử lý.',
    'Mình vừa gọi nhà cung cấp, họ xác nhận đúng hẹn.',
    '好的，今天跟进。',
    'Ok, cập nhật ngày giao vào dòng rồi.',
    'Chờ khách phản hồi, mai báo lại.',
    '已经确认，没有问题。',
  ]
  let comments = 0
  for (const line of sample(
    lines.filter((l) => l.stage !== 'pending'),
    50,
  )) {
    let at = after(line.created, 0.2, 6)
    const say = async (author: Person, body: string, parent: { id: bigint; author: Person } | null) => {
      const c = await prisma.comment.create({
        data: { po_line_id: line.id, user_id: author.id, parent_id: parent?.id ?? null, body, created_at: at },
      })
      comments++
      if (!recent(at, 21)) return c
      const id = Number(c.id)
      const mentioned = mentionedIds(
        body,
        [line.buyer].filter((b) => !admins.some((a) => a.id === b.id)),
      ).filter((u) => u !== author.id)
      notify(mentioned, 'comment_mention', 'comments', id, `${author.full_name} nhắc đến bạn ở dòng ${line.code}`, at)
      const others = [...admins.map((a) => a.id), line.buyer.id].filter(
        (u) => u !== author.id && u !== parent?.author.id && !mentioned.includes(u),
      )
      notify(others, 'comment', 'comments', id, `${author.full_name} bình luận ở dòng ${line.code}`, at)
      if (parent && parent.author.id !== author.id && !mentioned.includes(parent.author.id)) {
        notify([parent.author.id], 'comment_reply', 'comments', id, `${author.full_name} trả lời bình luận của bạn ở dòng ${line.code}`, at)
      }
      return c
    }
    for (let t = chance(0.2) ? 2 : 1; t > 0; t--) {
      const author = chance(0.5) ? admin : line.buyer
      // Không ai tự nhắc tên mình
      const root = await say(author, pick(asks(line.buyer).filter((body) => author.id !== line.buyer.id || !body.startsWith('@'))), null)
      let last = author
      for (let r = pick([0, 0, 1, 1, 2, 3]); r > 0; r--) {
        at = after(at, 0.02, 1.5)
        last = last.id === admin.id ? line.buyer : admin
        await say(last, pick(answers), { id: root.id, author })
      }
      at = after(at, 0.5, 4)
    }
  }
  await prisma.notification.createMany({
    data: notes.sort((a, b) => new Date(a.created_at!).getTime() - new Date(b.created_at!).getTime()),
  })

  // --- Nhật ký in nhãn QR ---
  const labels = sample([...materials.keys()], 40).map((material_id) => ({
    material_id,
    paper_size: pick(['A5', 'A6', 'A7', 'STD']),
    user_id: pick([...keepers, admin]).id,
    printed_at: daysAgo(int(0, 150)),
  }))
  await prisma.labelPrintLog.createMany({ data: labels.sort((a, b) => a.printed_at.getTime() - b.printed_at.getTime()) })

  return {
    po: PO_COUNT,
    dòng: lines.length,
    'vật tư': materials.size,
    'giao dịch kho': done.filter((m) => m.id > 0).length,
    'lần kiểm kê': moves.filter((m) => m.kind === 'count').length,
    'chứng từ': issued.length,
    'bình luận': comments,
    'thông báo': notes.length,
    'nhãn đã in': labels.length,
  }
}
