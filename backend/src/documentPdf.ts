/* Dựng PDF phiếu nhập/xuất kho (mục F) và nơi lưu ảnh dùng trên phiếu.
   Mẫu phiếu song ngữ Trung/Việt theo mẫu khách hàng duyệt: phiếu xuất tông chàm, phiếu nhập tông xanh lục.
   Mọi thứ đặt theo tọa độ tuyệt đối trên trang A4 (595 × 842pt), lề trang bằng 0 để pdfkit không tự sang trang. */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { config, Prisma } from './core.js';

const require = createRequire(import.meta.url);
// Một phông có đủ tiếng Việt và chữ Hán (tên vật tư thường ghi song ngữ)
const FONT_ROOT = path.dirname(require.resolve('@expo-google-fonts/noto-sans-sc/package.json'));
const font = (dir: string, name: string) => path.join(FONT_ROOT, dir, `NotoSansSC_${name}.ttf`);
const FONT = font('400Regular', '400Regular');
const FONT_BOLD = font('700Bold', '700Bold');
const FONT_BLACK = font('900Black', '900Black');
const FONT_LIGHT = font('300Light', '300Light');
/** Số phiếu, ngày, mã: phông chữ đều có sẵn của PDF (chỉ dùng khi chuỗi toàn ký tự ASCII). */
const MONO = 'Courier';
const MONO_BOLD = 'Courier-Bold';

/* Ảnh của dòng phiếu: chỉ ảnh tải lên qua API chứng từ, lưu trong thư mục tải lên. */
export const IMAGE_DIR = path.join(config.uploadDir, 'documents', 'images');
export const IMAGE_URL_PREFIX = '/api/documents/images/';
export const IMAGE_NAME_RE = /^[0-9a-f-]{36}\.jpg$/;

/** Đường dẫn tệp của một ảnh dòng phiếu; địa chỉ lạ (ví dụ liên kết ngoài) thì bỏ qua, máy chủ không tải về. */
function imageFile(url: string | null): string | null {
  if (!url?.startsWith(IMAGE_URL_PREFIX)) return null;
  const name = url.slice(IMAGE_URL_PREFIX.length);
  const file = path.join(IMAGE_DIR, name);
  return IMAGE_NAME_RE.test(name) && fs.existsSync(file) ? file : null;
}

/** Ảnh dấu công ty (nếu có): đặt tệp company-stamp.png hoặc .jpg vào thư mục tải lên. */
const stampFile = () =>
  ['company-stamp.png', 'company-stamp.jpg'].map((n) => path.join(config.uploadDir, n)).find((f) => fs.existsSync(f));

export interface PdfDocData {
  /** null: bản xem trước, chưa có số phiếu. */
  doc_no: string | null;
  doc_type: 'inbound' | 'outbound';
  doc_date: string;
  partner_name: string | null;
  operator_name: string;
  notes: string | null;
  lines: {
    line_no: number; product_name: string; material_code: string | null; qty_per_box: Prisma.Decimal | number; boxes: number; image_url: string | null;
  }[];
}

// --- Bố cục --------------------------------------------------------------------------
const PAGE_W = 595.28;
const L = 32;
const R = PAGE_W - 32;
const W = R - L;
/** Đáy vùng dùng được của mỗi trang (bên dưới là dòng công ty và số trang). */
const FOOT = 784;
const ROW_MIN = 53;
const THUMB = 34;
const HEAD_H = 34;

/** Cột bảng: vị trí trái, độ rộng, căn lề. */
const COLS = {
  no: { x: L + 8, w: 40, align: 'center', title: '序号', vi: 'STT' },
  photo: { x: L + 56, w: 44, align: 'center', title: '照片', vi: 'Ảnh' },
  name: { x: L + 112, w: 170, align: 'left', title: '品名与规格说明', vi: 'Tên và quy cách' },
  code: { x: L + 290, w: 70, align: 'left', title: '物料编码', vi: 'Mã vật tư' },
  perBox: { x: L + 362, w: 44, align: 'center', title: '单箱量', vi: 'SL/thùng' },
  boxes: { x: L + 408, w: 36, align: 'center', title: '箱数', vi: 'Số thùng' },
  total: { x: L + 446, w: W - 446 - 12, align: 'right', title: '合计总数', vi: 'Tổng số' },
} as const;

/** Bảng màu theo loại phiếu. */
const THEMES = {
  outbound: { accent: '#4f46e5', deep: '#312e81', line: '#e0e7ff', card: '#f8f9ff', fill: '#eef2ff', blob: '#e0e7ff' },
  inbound: { accent: '#059669', deep: '#064e3b', line: '#d1fae5', card: '#f6fdf9', fill: '#ecfdf5', blob: '#d1fae5' },
};
const GRAY = { ink: '#0f172a', body: '#334155', mute: '#64748b', soft: '#94a3b8', faint: '#cbd5e1', hair: '#e8ecf2', box: '#e9ebee', boxIn: '#f8f9fb' };

const isAscii = (s: string) => /^[\x20-\x7e]*$/.test(s);
/** Số lượng có dấu phân nhóm nghìn: 12,500. */
const fmtQty = (d: Prisma.Decimal) => {
  const [int, frac] = d.toFixed().split('.');
  return int.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (frac ? `.${frac}` : '');
};

export function renderPdf(doc: PdfDocData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({ size: 'A4', margin: 0, bufferPages: true });
    const chunks: Buffer[] = [];
    pdf.on('data', (c: Buffer) => chunks.push(c));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);
    draw(pdf, doc);
    pdf.end();
  });
}

type Pdf = PDFKit.PDFDocument;

/** Một dòng chữ không xuống dòng tại (x, y), `y` là đỉnh dòng chữ. */
function line(pdf: Pdf, text: string, x: number, y: number, o: { font: string; size: number; color: string; width?: number; align?: 'left' | 'center' | 'right'; spacing?: number }) {
  pdf.font(o.font).fontSize(o.size).fillColor(o.color)
    .text(text, x, y, { width: o.width, align: o.align ?? 'left', characterSpacing: o.spacing ?? 0, lineBreak: false });
}

/** Chữ nghiêng giả (phông Noto không có bản nghiêng): nghiêng từng dòng quanh chân dòng chữ của nó. */
function italic(pdf: Pdf, text: string, x: number, y: number, o: { font: string; size: number; color: string; spacing?: number }) {
  const base = y + o.size; // gần chân chữ
  pdf.save();
  pdf.transform(1, 0, -0.2, 1, 0.2 * base, 0);
  line(pdf, text, x, y, o);
  pdf.restore();
}

/** Chia đoạn chữ thành các dòng vừa `width` (giữ xuống dòng có sẵn; chữ Hán không có dấu cách thì ngắt theo ký tự). */
function wrap(pdf: Pdf, text: string, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    let cur = '';
    for (const token of para.match(/\S+\s*|\s+/g) ?? ['']) {
      if (pdf.widthOfString(cur + token) <= width) { cur += token; continue; }
      if (cur.trim()) out.push(cur.trimEnd());
      cur = '';
      // Từ dài hơn cả dòng: ngắt theo ký tự
      for (const ch of token) {
        if (pdf.widthOfString(cur + ch) > width && cur) { out.push(cur); cur = ''; }
        cur += ch;
      }
    }
    out.push(cur.trimEnd());
  }
  return out;
}

function draw(pdf: Pdf, doc: PdfDocData) {
  const isIn = doc.doc_type === 'inbound';
  const t = THEMES[doc.doc_type];
  const preview = doc.doc_no === null;
  const partnerLabel = isIn ? '供货单位 / NHÀ CUNG CẤP' : '收货客户 / KHÁCH HÀNG';
  const partnerSign = isIn ? '供货单位确认签署 / NHÀ CUNG CẤP XÁC NHẬN' : '客户确认签署 / KHÁCH HÀNG XÁC NHẬN';

  // --- Đầu phiếu ---
  line(pdf, 'TRIHO 库存管理系统 · HỆ THỐNG QUẢN LÝ KHO TRIHO', L, 81, { font: FONT_BOLD, size: 7, color: t.accent, spacing: 1.6 });
  const title = isIn ? 'TRIHO + 物料入库单' : 'TRIHO - 物料出库单';
  pdf.font(FONT_BLACK).fontSize(23);
  const titleW = pdf.widthOfString(title);
  line(pdf, title, L, 96, { font: FONT_BLACK, size: 23, color: t.deep });
  italic(pdf, isIn ? 'PHIẾU NHẬP KHO' : 'PHIẾU XUẤT KHO', L + titleW + 10, 106, { font: FONT_LIGHT, size: 12.5, color: GRAY.faint });

  // Viên số phiếu; bản xem trước thì ghi rõ chưa lưu, nền xám
  const no = preview ? '预览 · BẢN XEM TRƯỚC · CHƯA LƯU' : `单号 / SỐ: ${doc.doc_no}`;
  pdf.font(FONT_BOLD).fontSize(7.5);
  const pillW = pdf.widthOfString(no, { characterSpacing: 0.8 }) + 28;
  pdf.roundedRect(R - pillW, 77, pillW, 18, 5).fill(preview ? GRAY.soft : t.accent);
  line(pdf, no, R - pillW, 81.5, { font: FONT_BOLD, size: 7.5, color: '#ffffff', width: pillW, align: 'center', spacing: 0.8 });

  pdf.font(MONO_BOLD).fontSize(9);
  const dateW = pdf.widthOfString(doc.doc_date);
  line(pdf, doc.doc_date, R - dateW, 108.5, { font: MONO_BOLD, size: 9, color: GRAY.ink });
  pdf.font(FONT_BOLD).fontSize(8);
  const dateLabel = '单据日期 / Ngày: ';
  line(pdf, dateLabel, R - dateW - pdf.widthOfString(dateLabel), 106, { font: FONT_BOLD, size: 8, color: GRAY.mute });

  pdf.rect(L, 130, W, 2.5).fill(t.accent);

  // --- Hai thẻ: người thao tác, đối tác ---
  const cardW = (W - 27) / 2;
  const card = (x: number, label: string, value: string | null) => {
    pdf.roundedRect(x, 155, cardW, 67, 9).lineWidth(1).fillAndStroke(t.card, t.line);
    line(pdf, label, x + 14, 173, { font: FONT_BOLD, size: 6.5, color: t.accent, spacing: 0.6 });
    pdf.font(FONT_BOLD).fontSize(11).fillColor(GRAY.ink)
      .text(value?.trim() || '未填写 / Chưa điền', x + 14, 187, { width: cardW - 28, height: 28, ellipsis: true });
  };
  card(L, '经办人员 / NGƯỜI THAO TÁC', doc.operator_name);
  card(L + cardW + 27, partnerLabel, doc.partner_name);

  // --- Bảng dòng ---
  /** Viền bảng của trang hiện tại vẽ sau cùng, khi biết bảng dài tới đâu. */
  let tableTop = 249;
  const tableHeader = (y: number) => {
    tableTop = y;
    pdf.roundedRect(L, y, W, HEAD_H, 9).fill(t.accent);
    pdf.rect(L, y + HEAD_H - 9, W, 9).fill(t.accent); // vuông hai góc dưới
    for (const c of Object.values(COLS)) {
      line(pdf, c.title, c.x, y + 6, { font: FONT_BOLD, size: 7, color: '#ffffff', width: c.w, align: c.align, spacing: 1 });
      line(pdf, c.vi, c.x, y + 17.5, { font: FONT, size: 6, color: '#ffffff', width: c.w, align: c.align, spacing: 0.2 });
    }
    return y + HEAD_H;
  };
  const tableFrame = (bottom: number) => {
    pdf.roundedRect(L, tableTop, W, bottom - tableTop, 9).lineWidth(1).stroke(t.line);
  };

  let y = tableHeader(249);
  let grand = new Prisma.Decimal(0);
  doc.lines.forEach((l, i) => {
    const total = new Prisma.Decimal(l.qty_per_box).times(l.boxes); // Decimal: 0.1 × 3 = 0.3, không ra đuôi lẻ
    grand = grand.plus(total);
    const name = l.product_name.trim() || '---';
    const code = l.material_code?.trim() || '---';
    const codeFont = isAscii(code) ? MONO : FONT;
    pdf.font(FONT_BOLD).fontSize(9.5);
    const nameH = pdf.heightOfString(name, { width: COLS.name.w, lineGap: 1 });
    pdf.font(codeFont).fontSize(7.5);
    const codeH = pdf.heightOfString(code, { width: COLS.code.w });
    const h = Math.max(ROW_MIN, nameH + 22, codeH + 22);

    // Hết chỗ thì sang trang mới và lặp lại tiêu đề bảng (hàng đầu trang luôn được vẽ để không lặp vô hạn)
    if (y + h > FOOT && y > tableTop + HEAD_H) {
      tableFrame(y);
      pdf.addPage();
      line(pdf, title, L, 34, { font: FONT_BOLD, size: 9, color: t.deep });
      line(pdf, preview ? '预览 · BẢN XEM TRƯỚC' : `单号 / SỐ: ${doc.doc_no}`, L, 34, { font: FONT_BOLD, size: 8, color: t.accent, width: W, align: 'right', spacing: 0.6 });
      y = tableHeader(56);
    }

    if (i > 0) pdf.moveTo(L + 12, y).lineTo(R - 12, y).lineWidth(0.6).stroke(GRAY.hair);
    const mid = y + h / 2;
    line(pdf, String(l.line_no).padStart(2, '0'), COLS.no.x, mid - 4, { font: MONO, size: 7.5, color: GRAY.faint, width: COLS.no.w, align: 'center' });

    // Ảnh bo góc; không có ảnh (hoặc tệp hỏng) thì ô trống có biểu tượng ảnh
    const px = COLS.photo.x + (COLS.photo.w - THUMB) / 2;
    const py = mid - THUMB / 2;
    const image = imageFile(l.image_url);
    let shown = false;
    if (image) {
      pdf.save();
      pdf.roundedRect(px, py, THUMB, THUMB, 7).clip();
      try { pdf.image(image, px, py, { cover: [THUMB, THUMB], align: 'center', valign: 'center' }); shown = true; } catch { /* bỏ qua */ }
      pdf.restore();
    }
    if (shown) pdf.roundedRect(px, py, THUMB, THUMB, 7).lineWidth(0.8).stroke(GRAY.hair);
    else {
      pdf.roundedRect(px, py, THUMB, THUMB, 7).lineWidth(0.8).fillAndStroke(GRAY.boxIn, GRAY.hair);
      const ix = px + THUMB / 2 - 5.5;
      const iy = py + THUMB / 2 - 4.5;
      pdf.lineWidth(0.8).strokeColor(GRAY.faint);
      pdf.roundedRect(ix, iy, 11, 9, 1.5).stroke();
      pdf.circle(ix + 3.3, iy + 3, 1).stroke();
      pdf.moveTo(ix + 1, iy + 8).lineTo(ix + 4.5, iy + 5).lineTo(ix + 6.5, iy + 6.6).lineTo(ix + 8.5, iy + 4.4).lineTo(ix + 10.5, iy + 6.5).stroke();
    }

    pdf.font(FONT_BOLD).fontSize(9.5).fillColor(GRAY.ink).text(name, COLS.name.x, mid - nameH / 2, { width: COLS.name.w, lineGap: 1 });
    pdf.font(codeFont).fontSize(7.5).fillColor(GRAY.soft).text(code, COLS.code.x, mid - codeH / 2, { width: COLS.code.w });
    line(pdf, fmtQty(new Prisma.Decimal(l.qty_per_box)), COLS.perBox.x, mid - 5, { font: MONO_BOLD, size: 8.5, color: GRAY.ink, width: COLS.perBox.w, align: 'center' });
    line(pdf, String(l.boxes), COLS.boxes.x, mid - 5, { font: MONO_BOLD, size: 8.5, color: GRAY.ink, width: COLS.boxes.w, align: 'center' });
    line(pdf, fmtQty(total), COLS.total.x, mid - 7.5, { font: FONT_BOLD, size: 10, color: t.accent, width: COLS.total.w, align: 'right' });
    y += h;
  });
  tableFrame(y + 8);

  // --- Cuối phiếu: ghi chú, tổng số lượng, chữ ký ---
  const notes = doc.notes?.trim() ?? '';
  const noteW = 313 - 2 * 10 - 2 * 14;
  pdf.font(FONT).fontSize(8.5);
  const noteLines = notes ? wrap(pdf, notes, noteW - 4) : [];
  const NOTE_LH = 13;
  const boxH = Math.max(91, noteLines.length * NOTE_LH + 2 * 10 + 2 * 12);
  const blockH = Math.max(46 + boxH, 200);
  let top = Math.min(578, FOOT - blockH);
  if (y + 24 > top) { pdf.addPage(); top = Math.min(578, FOOT - blockH); }

  pdf.moveTo(L, top).lineTo(R, top).lineWidth(0.8).stroke(GRAY.hair);

  line(pdf, '备注信息 / GHI CHÚ', L, top + 32, { font: FONT_BOLD, size: 7, color: t.accent, spacing: 0.6 });
  const bx = L;
  const by = top + 46;
  pdf.roundedRect(bx, by, 313, boxH, 9).fill(GRAY.box);
  pdf.rect(bx + 10, by + 10, 313 - 20, boxH - 20).fill(GRAY.boxIn);
  if (noteLines.length) {
    noteLines.forEach((s, i) => italic(pdf, s, bx + 24, by + 22 + i * NOTE_LH, { font: FONT, size: 8.5, color: GRAY.body }));
  } else {
    italic(pdf, '无 / Không có', bx + 24, by + 22, { font: FONT, size: 8.5, color: GRAY.faint });
  }

  // Thẻ tổng số lượng, góc trên phải có một vòng tròn trang trí
  const cx = R - 186;
  const cy = top + 28;
  pdf.save();
  pdf.roundedRect(cx, cy, 186, 77, 14).clip();
  pdf.rect(cx, cy, 186, 77).fill(t.fill);
  pdf.circle(R - 4, cy + 4, 24).fill(t.blob);
  pdf.restore();
  pdf.roundedRect(cx, cy, 186, 77, 14).lineWidth(2.2).stroke(t.accent);
  line(pdf, '物料总计数量 / TỔNG SỐ LƯỢNG', cx, cy + 20, { font: FONT_BOLD, size: 7, color: t.deep, width: 186, align: 'center', spacing: 1.2 });
  line(pdf, fmtQty(grand), cx, cy + 36, { font: FONT_BOLD, size: 20, color: t.deep, width: 186, align: 'center' });

  const sign = (yy: number, label: string) => {
    pdf.moveTo(cx + 4, yy).lineTo(R - 4, yy).lineWidth(0.8).stroke(GRAY.hair);
    line(pdf, label, cx + 6, yy + 10, { font: FONT_BOLD, size: 6.5, color: GRAY.faint, spacing: 0.6 });
  };
  sign(top + 138, '经办人签署 / NGƯỜI THAO TÁC KÝ');
  sign(top + 180, partnerSign);
  const stamp = stampFile();
  if (stamp) {
    try { pdf.image(stamp, R - 78, top + 104, { fit: [68, 68], align: 'center', valign: 'center' }); } catch { /* bỏ qua */ }
  }

  // --- Chân mỗi trang: tên công ty, số trang ---
  const { start, count } = pdf.bufferedPageRange();
  for (let p = start; p < start + count; p++) {
    pdf.switchToPage(p);
    line(pdf, 'TRIHO 有限公司 · CÔNG TY TNHH TRIHO', L, 796, { font: FONT_BOLD, size: 6, color: GRAY.faint, spacing: 1.8 });
    line(pdf, '正式仓库单据 · CHỨNG TỪ KHO CHÍNH THỨC', L, 796, { font: FONT_BOLD, size: 6, color: GRAY.faint, width: W, align: 'right', spacing: 1.8 });
    line(pdf, `第 ${p - start + 1} / ${count} 页 · Trang ${p - start + 1} / ${count}`, 0, 814, { font: FONT, size: 8, color: GRAY.soft, width: PAGE_W, align: 'center' });
  }
}
