/* Trang PO: khung bình luận (có trả lời) và hộp sửa dòng. */
import { useEffect, useState } from 'react';
import { get, post, patch, STATUS_LABEL, MANUAL_STATUSES, fmtDate } from '../../api';
import type { Comment, CommentThread, LineStatus, PoLine } from '../../types';
import { useAuth } from '../../auth';
import { useI18n } from '../../i18n';
import { MentionInput, MentionText, type Mentionable } from '../../mentions';
import { useServerEvents } from '../../serverEvents';
import { Avatar, ErrorMsg, Field, Modal, ModalFooter, Num, formGridClass, useAction, commentClass, textButtonClass } from '../../ui';
import { STATUSES } from './Summary';

// --- Bình luận có trả lời ---------------------------------------------------------
export function Comments({
  line,
  focusId,
  onClose,
  onChanged,
}: {
  line: PoLine;
  focusId: number | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { tx } = useI18n();
  const user = useAuth();
  const [tree, setTree] = useState<CommentThread[]>([]);
  const [people, setPeople] = useState<Mentionable[]>([]);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<{ id: number; name: string } | null>(null); // { id, name } — id luôn là bình luận gốc
  const { error, busy, run } = useAction();
  const load = () => get<CommentThread[]>(`/lines/${line.id}/comments`).then(setTree);
  useEffect(() => {
    void load();
  }, [line.id]);
  useServerEvents((e) => {
    if (e.type === 'sync' || (e.type === 'comments' && e.line === line.id)) void load().catch(() => {});
  });
  useEffect(() => {
    void get<Mentionable[]>(`/lines/${line.id}/mentionable`)
      .then(setPeople)
      .catch(() => {});
  }, [line.id]);

  /* Mở từ thông báo: cuộn tới đúng bình luận và tô nổi vài giây (chỉ một lần). */
  const [marked, setMarked] = useState(focusId);
  const loaded = tree.some((c) => c.id === focusId || c.replies.some((r) => r.id === focusId));
  useEffect(() => {
    if (!loaded) return;
    document.getElementById(`comment-${focusId}`)?.scrollIntoView({ block: 'center' });
    const timer = setTimeout(() => setMarked(null), 4000);
    return () => clearTimeout(timer);
  }, [loaded]);

  const canSend = !busy && !!text.trim();
  const send = () => {
    if (!canSend) return; // Enter không đi qua nút gửi nên phải tự chặn ô trống và gửi lặp
    void run(async () => {
      await post(`/lines/${line.id}/comments`, { body: text, parent_id: replyTo?.id ?? null });
      setText('');
      setReplyTo(null);
      await load();
      onChanged();
    });
  };

  const Item = ({ c, rootId, isReply }: { c: Comment; rootId: number; isReply?: boolean }) => (
    <div
      id={`comment-${c.id}`}
      className={
        commentClass(isReply) + ' flex items-start gap-2.5' + (c.id === marked ? ' bg-amber-100! ring-2 ring-amber-400 ring-inset' : '')
      }
    >
      <Avatar name={c.full_name} />
      <div className="min-w-0 flex-1">
        <div className="text-xs">
          <strong>{c.full_name}</strong> <span className="text-mute">{fmtDate(c.created_at)}</span>
        </div>
        <div className="wrap-break-word whitespace-pre-wrap">
          <MentionText text={c.body} people={people} />
        </div>
        <button className={textButtonClass + ' text-xs touch:min-h-11'} onClick={() => setReplyTo({ id: rootId, name: c.full_name })}>
          {tx('Trả lời')}
        </button>
      </div>
    </div>
  );

  return (
    <Modal title={tx('Bình luận — {line}', { line: line.line_code })} onClose={onClose} wide>
      <div className="mb-3 max-h-90 overflow-auto">
        {tree.length === 0 && <p className="py-4 text-center text-mute">{tx('Chưa có bình luận')}</p>}
        {tree.map((c) => (
          <div key={c.id}>
            <Item c={c} rootId={c.id} />
            {c.replies.map((r) => (
              <Item key={r.id} c={r} rootId={c.id} isReply />
            ))}
          </div>
        ))}
      </div>
      {replyTo && (
        <div className="mb-1 text-xs">
          {tx('Trả lời')} <strong>@{replyTo.name}</strong>{' '}
          <button className={textButtonClass + ' ml-1 text-xs'} onClick={() => setReplyTo(null)}>
            {tx('Hủy')}
          </button>
        </div>
      )}
      <MentionInput
        value={text}
        onChange={setText}
        onSubmit={send}
        people={people.filter((p) => p.id !== user.id)}
        placeholder={tx('Viết bình luận… (gõ @ để nhắc tên)')}
      />
      <ErrorMsg error={error} />
      <ModalFooter>
        <button disabled={!canSend} onClick={send}>
          {replyTo ? tx('Gửi trả lời') : tx('Gửi bình luận')}
        </button>
      </ModalFooter>
    </Modal>
  );
}

// --- Sửa dòng ------------------------------------------------------------------------
export interface LineDraft {
  material_name: string;
  material_spec: string | null;
  material_grade: string | null;
  supplier_name: string | null;
  purchase_qty: number;
  contract_qty: number;
  unit_price: number;
  contract_date: string | null;
  lead_time_days: number | null;
  status: LineStatus;
}

export function LineForm({ line, onClose, onDone }: { line: PoLine; onClose: () => void; onDone: () => void }) {
  const { tx } = useI18n();
  const [f, setF] = useState<LineDraft>(line);
  const { error, busy, run } = useAction();
  const set =
    <K extends keyof LineDraft>(k: K) =>
    (v: LineDraft[K]) =>
      setF({ ...f, [k]: v });
  const locked = ['half_delivery', 'delivered'].includes(line.status);
  const fromBom = !!line.bom_item_id; // dòng sinh từ BOM có vật tư riêng nên sửa được tên, quy cách, chất liệu

  const save = () =>
    run(async () => {
      const body: Record<string, unknown> = {
        purchase_qty: f.purchase_qty,
        contract_qty: f.contract_qty,
        unit_price: f.unit_price,
        contract_date: f.contract_date,
        lead_time_days: f.lead_time_days,
      };
      if (f.supplier_name !== line.supplier_name) body.supplier_name = f.supplier_name;
      if (fromBom) {
        for (const k of ['material_name', 'material_spec', 'material_grade'] as const) if (f[k] !== line[k]) body[k] = f[k];
      }
      if (!locked && f.status !== line.status) body.status = f.status;
      await patch(`/lines/${line.id}`, body);
      onDone();
    });

  return (
    <Modal title={tx('Sửa {line}', { line: line.line_code })} onClose={onClose} wide>
      <div className={formGridClass}>
        {fromBom && (
          <>
            <Field label={tx('Tên')}>
              <input value={f.material_name} onChange={(e) => set('material_name')(e.target.value)} />
            </Field>
            <Field label={tx('Quy cách')}>
              <input value={f.material_spec ?? ''} onChange={(e) => set('material_spec')(e.target.value)} />
            </Field>
            <Field label={tx('Chất liệu')}>
              <input value={f.material_grade ?? ''} onChange={(e) => set('material_grade')(e.target.value)} />
            </Field>
          </>
        )}
        <Field label={tx('Nhà cung cấp')}>
          <input value={f.supplier_name ?? ''} maxLength={200} onChange={(e) => set('supplier_name')(e.target.value)} />
        </Field>
        <Field label={tx('Số mua')}>
          <Num value={f.purchase_qty} onChange={(v) => set('purchase_qty')(v ?? 0)} />
        </Field>
        <Field label={tx('Số theo hợp đồng')}>
          <Num value={f.contract_qty} onChange={(v) => set('contract_qty')(v ?? 0)} />
        </Field>
        <Field label={tx('Đơn giá')}>
          <Num step="0.0001" value={f.unit_price} onChange={(v) => set('unit_price')(v ?? 0)} />
        </Field>
        <Field label={tx('Ngày phát hợp đồng')}>
          <input type="date" value={f.contract_date ?? ''} onChange={(e) => set('contract_date')(e.target.value || null)} />
        </Field>
        <Field label={tx('Chu kỳ sản xuất (ngày)')}>
          <Num value={f.lead_time_days} onChange={set('lead_time_days')} />
        </Field>
        <Field label={tx('Trạng thái')}>
          {/* Đủ 6 trạng thái; Giao một phần và Đã giao đủ chỉ hệ thống đặt theo số đã nhận nên không chọn tay được */}
          <select value={f.status} disabled={locked} onChange={(e) => set('status')(e.target.value as LineStatus)}>
            {STATUSES.map((s) => {
              const auto = !MANUAL_STATUSES.includes(s);
              return (
                <option key={s} value={s} disabled={auto}>
                  {tx(STATUS_LABEL[s])}
                  {auto && tx(' (tự động khi nhập kho)')}
                </option>
              );
            })}
          </select>
          {locked && <span>{tx('Dòng đã có hàng nhận, hệ thống tự đặt trạng thái theo số đã nhận')}</span>}
        </Field>
      </div>
      <ErrorMsg error={error} />
      <ModalFooter>
        <button disabled={busy || (fromBom && !f.material_name.trim())} onClick={save}>
          {tx('Lưu')}
        </button>
      </ModalFooter>
    </Modal>
  );
}
