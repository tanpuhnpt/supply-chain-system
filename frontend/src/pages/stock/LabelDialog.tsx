/* In thẻ kho (STOCK CARD) kèm mã QR để dán thùng. Thẻ do trình duyệt dựng và in (hiển thị được cả chữ Việt
   và chữ Hán); mã QR chứa đúng mã vật tư. A5, A6, A7 in dọc; khổ tiêu chuẩn in ngang. */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import { post, errorText } from '../../api';
import type { MaterialDetail } from '../../types';
import { Icon } from '../../icons';
import { useI18n } from '../../i18n';
import { ErrorMsg, Field, Modal, ModalFooter, Tabs } from '../../ui';

type PaperSize = 'A5' | 'A6' | 'A7' | 'STD';
/** Rộng × cao (mm). */
const PAPER: Record<PaperSize, [number, number]> = { A5: [148, 210], A6: [105, 148], A7: [74, 105], STD: [100, 70] };
const SIZES: PaperSize[] = ['A5', 'A6', 'A7', 'STD'];

/** Một chỗ để vật tư (vị trí kho + vị trí cụ thể) và số tồn tại đó. */
type Place = MaterialDetail['balances'][number];

/* Số đo trên thẻ tính bằng "đơn vị": bề ngang khổ giấy chia thành `width` đơn vị, nên A5, A6, A7 dùng chung
   một bố cục và chỉ khác độ phóng. `header`…`balance` là chiều cao từng ô; `inset`, `top` là lề trên của ô
   mã và vị trí; `loc`, `number` là cỡ chữ; `qr` là cạnh mã QR. */
const PORTRAIT = {
  width: 620,
  margin: 24,
  header: 70,
  description: 76,
  codeLoc: 130,
  inset: 15,
  top: 14,
  loc: 38,
  balance: 164,
  number: 90,
  qr: 205,
};
const LANDSCAPE: typeof PORTRAIT = {
  width: 760,
  margin: 22,
  header: 56,
  description: 60,
  codeLoc: 92,
  inset: 8,
  top: 2,
  loc: 30,
  balance: 124,
  number: 70,
  qr: 120,
};
const FONT = 'Arial, "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif';

/** Đổi "đơn vị" trên thẻ ra mm của khổ giấy đang chọn. */
type Unit = (n: number) => string;

/** Chữ tự thu nhỏ cho vừa khung cao `height`: giảm cỡ từ `size`, vẫn tràn mới cho ngắt giữa chữ. */
function Fit({
  u,
  size,
  line = 1.3,
  height = size * line + 1,
  wrap,
  weight = 700,
  children,
}: {
  u: Unit;
  size: number;
  line?: number;
  height?: number;
  wrap?: boolean;
  weight?: number;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = text.current;
    const frame = box.current;
    if (!el || !frame) return;
    // So chiều cao khối chữ (số dòng × giãn dòng) với khung; scrollHeight tính cả phần nét phông nhô ra ngoài dòng
    const overflows = () => el.scrollWidth > el.clientWidth + 1 || el.offsetHeight > frame.clientHeight + 1;
    const shrink = (from: number, min: number) => {
      let s = from;
      el.style.fontSize = u(s);
      while (s > min && overflows()) {
        s -= size * 0.04;
        el.style.fontSize = u(s);
      }
      return s;
    };
    el.style.whiteSpace = wrap ? 'normal' : 'nowrap';
    el.style.overflowWrap = 'normal';
    const reached = shrink(size, size * 0.5);
    if (!overflows()) return;
    el.style.whiteSpace = 'normal';
    el.style.overflowWrap = 'anywhere';
    shrink(reached, size * 0.25);
  });
  return (
    <div ref={box} className="w-full shrink-0 overflow-hidden" style={{ maxHeight: u(height) }}>
      <div ref={text} style={{ lineHeight: line, fontWeight: weight }}>
        {children}
      </div>
    </div>
  );
}

const Caption = ({ u, children }: { u: Unit; children: ReactNode }) => (
  <div className="shrink-0 whitespace-nowrap" style={{ fontSize: u(11), lineHeight: 1.35, fontWeight: 700, color: '#555' }}>
    {children}
  </div>
);

function StockCard({ material, place, qr, size }: { material: MaterialDetail; place?: Place; qr: string; size: PaperSize }) {
  const [width, height] = PAPER[size];
  const d = width > height ? LANDSCAPE : PORTRAIT;
  const u: Unit = (n) => `${(n * width) / d.width}mm`;
  const rule = (n: number) => `${u(n)} solid #000`;
  const side = `0 ${u(24)}`;
  /** Một ô ngang của thẻ, cao `h`, có đường kẻ dày `below` ở đáy. */
  const row = (h: number, below: number): CSSProperties => ({ height: u(h), borderBottom: rule(below), flexShrink: 0, overflow: 'hidden' });
  const column: CSSProperties = { paddingTop: u(d.top), borderRight: rule(2) };
  return (
    <div
      className="overflow-hidden bg-white text-black"
      // Thấp hơn khổ giấy 1 mm để làm tròn không đẩy sang trang thứ hai
      style={{ width: `${width}mm`, height: `${height - 1}mm`, padding: u(d.margin), fontFamily: FONT }}
    >
      <div className="flex h-full flex-col overflow-hidden" style={{ border: rule(4) }}>
        <div className="flex items-center" style={{ ...row(d.header, 4), padding: side, gap: u(16) }}>
          <div className="min-w-0 flex-1">
            <Fit u={u} size={28} weight={900}>
              库存物料卡 STOCK CARD
            </Fit>
          </div>
          <div style={{ fontSize: u(12), fontWeight: 700 }}>{new Date().toLocaleDateString('sv-SE')}</div>
        </div>

        <div className="flex flex-col justify-center" style={{ ...row(d.description, 2), padding: side }}>
          <Caption u={u}>MATERIAL DESCRIPTION / 物料描述</Caption>
          <Fit u={u} size={23} height={d.description - 22} wrap>
            {material.name}
          </Fit>
        </div>

        <div className="flex" style={{ ...row(d.codeLoc, 2), padding: `${u(d.inset)} ${u(24)}` }}>
          <div className="flex min-w-0 flex-1 flex-col" style={{ ...column, padding: `${u(d.top)} ${u(14)} 0 ${u(24)}` }}>
            <Caption u={u}>MATERIAL CODE / 物料编码</Caption>
            <Fit u={u} size={21} height={52} weight={900}>
              {material.code}
            </Fit>
          </div>
          <div
            className="flex min-w-0 flex-1 flex-col items-center text-center"
            style={{ ...column, paddingLeft: u(12), paddingRight: u(12) }}
          >
            <Caption u={u}>LOC / 存放货位</Caption>
            <Fit u={u} size={d.loc} weight={900}>
              {place?.location_code ?? '—'}
            </Fit>
            {place?.position && (
              <Fit u={u} size={15}>
                {place.position}
              </Fit>
            )}
          </div>
        </div>

        <div className="flex flex-col items-center justify-center text-center" style={{ ...row(d.balance, 4), padding: side }}>
          <Caption u={u}>INVENTORY BALANCE / 库存在册</Caption>
          <Fit u={u} size={d.number} line={1.15} weight={900}>
            {place?.qty ?? 0}
          </Fit>
          <Fit u={u} size={18}>
            单位 UNIT: {material.unit || '—'}
          </Fit>
        </div>

        <div className="flex shrink-0 items-center justify-between" style={{ marginTop: u(2), padding: side }}>
          <div style={{ fontSize: u(16), fontWeight: 900 }}>QR WAREHOUSE PRO</div>
          {qr && <img src={qr} alt={material.code} style={{ width: u(d.qr), height: u(d.qr), border: rule(1.5) }} />}
        </div>
      </div>
    </div>
  );
}

export default function LabelDialog({ material, onClose }: { material: MaterialDetail; onClose: () => void }) {
  const { tx } = useI18n();
  const [size, setSize] = useState<PaperSize>('STD');
  const [at, setAt] = useState(0); // chỗ được in trên thẻ (vị trí trong material.balances)
  const [qr, setQr] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    void QRCode.toDataURL(material.code, { width: 800, margin: 1 })
      .then(setQr)
      .catch((e) => setError(errorText(e)));
  }, [material.code]);

  const print = () => {
    // Ghi nhật ký in nhãn; lỗi ghi nhật ký không chặn việc in
    void post('/stock/labels', { material_id: material.id, paper_size: size }).catch((e) => setError(errorText(e)));
    window.print();
  };
  const [width, height] = PAPER[size];
  const card = <StockCard material={material} place={material.balances[at]} qr={qr} size={size} />;

  return (
    <Modal title={tx('In nhãn QR — {code}', { code: material.code })} onClose={onClose} wide>
      <Tabs tabs={SIZES.map((s) => [s, s === 'STD' ? tx('Tiêu chuẩn (100×70 mm)') : s] as const)} value={size} onChange={setSize} />
      {material.balances.length > 1 && (
        <Field label={tx('Vị trí in trên thẻ')}>
          <select value={at} onChange={(e) => setAt(Number(e.target.value))}>
            {material.balances.map((b, i) => (
              <option key={i} value={i}>
                {b.location_code}
                {b.position && ` · ${b.position}`} ({tx('tồn {n}', { n: b.qty })})
              </option>
            ))}
          </select>
        </Field>
      )}
      <div className="my-3 flex justify-center overflow-auto rounded-xl bg-soft p-3">
        {/* Xem trước thu nhỏ */}
        <div className="border border-line" style={{ zoom: Math.min(1, 120 / Math.max(width, height)) }}>
          {card}
        </div>
      </div>
      <ErrorMsg error={error} />
      <ModalFooter>
        <button disabled={!qr} onClick={print}>
          <Icon name="printer" />
          {tx('In nhãn')}
        </button>
      </ModalFooter>
      {/* Bản in thật: nằm ngoài ứng dụng, chỉ hiện trên giấy (xem styles.css) */}
      {createPortal(
        <div className="print-label" aria-hidden="true">
          <style>{`@page { size: ${width}mm ${height}mm; margin: 0 }`}</style>
          {card}
        </div>,
        document.body,
      )}
    </Modal>
  );
}
