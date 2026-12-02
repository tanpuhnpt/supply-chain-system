/* Trang PO: thông tin chung của PO và các phần nhỏ của một dòng (bước thanh toán, thông tin phụ). */
import { useState, type ReactNode } from 'react';
import { fmtDay } from '../../api';
import type { Po, PoLine } from '../../types';
import { msg, useI18n } from '../../i18n';
import { Icon, type IconName } from '../../icons';
import { Modal, Person, iconButtonClass } from '../../ui';

/** Các bước thanh toán của một dòng, theo thứ tự. */
export const PAYMENT_FLAGS = [
  ['contract_done', msg('Hợp đồng'), 'document'],
  ['prepayment_done', msg('Trả trước'), 'money'],
  ['final_payment_done', msg('Tất toán'), 'seal'],
] as const;
export type PaymentFlag = (typeof PAYMENT_FLAGS)[number][0];

/** Thanh bước thanh toán trong bảng: ba nút tròn nối nhau, bước xong tô màu. Mỗi bước tick hoặc bỏ tick tự do,
    không cần theo thứ tự. Đoạn nối tô khi cả hai bước hai bên đều xong. Đủ ba bước thì cả thanh chuyển xanh lá. */
export function PaymentSteps({ line, onToggle }: { line: PoLine; onToggle: (k: PaymentFlag) => void }) {
  const { tx } = useI18n();
  const done = PAYMENT_FLAGS.map(([k]) => !!line[k]);
  const count = done.filter(Boolean).length;
  const all = count === PAYMENT_FLAGS.length;
  const fill = all ? 'bg-emerald-600' : 'bg-brand';
  const last = PAYMENT_FLAGS.findLast(([k]) => line[k]);
  return (
    <div className="flex flex-col items-start gap-1 phone:items-end">
      <div role="group" aria-label={tx('Thanh toán của dòng {line}', { line: line.line_code })} className="flex items-center">
        {PAYMENT_FLAGS.map(([k, label, icon], i) => {
          const title = done[i]
            ? tx('Bỏ đánh dấu bước {step}', { step: tx(label) })
            : tx('Đánh dấu bước {step} đã xong', { step: tx(label) });
          return (
            <span key={k} className="flex items-center">
              {i > 0 && (
                <span
                  aria-hidden="true"
                  className={'h-0.5 w-3 transition-colors duration-200 touch:w-4 ' + (done[i - 1] && done[i] ? fill : 'bg-line-strong')}
                />
              )}
              <button
                type="button"
                aria-label={tx(label)}
                aria-pressed={done[i]}
                title={title}
                onClick={() => onToggle(k)}
                className={
                  'size-7 min-h-0 rounded-full border-2 p-0 shadow-none touch:size-10 ' +
                  (done[i]
                    ? `border-transparent text-white ${fill}`
                    : 'border-line-strong bg-white text-mute hover:border-brand hover:bg-brand-soft hover:text-brand-strong')
                }
              >
                <Icon name={icon} size={14} strokeWidth={done[i] ? 2.2 : 1.8} />
              </button>
            </span>
          );
        })}
      </div>
      <span
        aria-hidden="true"
        className={'text-[11px] leading-none whitespace-nowrap ' + (all ? 'font-medium text-ok' : count ? 'text-body' : 'text-mute')}
      >
        {all ? tx('Hoàn tất') : last ? `${count}/3 · ${tx(last[1])}` : tx('Chưa bắt đầu')}
      </span>
    </div>
  );
}

/** Một thông tin phụ gọn: biểu tượng thay cho nhãn (nhãn vẫn có cho trình đọc màn hình và khi rê chuột). */
export const Meta = ({
  icon,
  label,
  children,
  className = '',
}: {
  icon: IconName;
  label: string;
  children: ReactNode;
  className?: string;
}) => (
  <span className={'inline-flex items-center gap-1 ' + className} title={label}>
    <Icon name={icon} size={13} className="opacity-75" />
    <span className="sr-only">{label}:</span>
    {children}
  </span>
);

export const Info = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex min-w-0 items-center gap-1.5">
    <dt className="shrink-0">{label}:</dt>
    <dd className="min-w-0 font-medium wrap-break-word text-ink">{children}</dd>
  </div>
);

/** Thông tin chung của PO, nằm ngay dưới tiêu đề; điện thoại chỉ hiện mã PO, phần còn lại thu vào nút (i).
    Giao việc chỉ làm ở trang danh sách PO. */
export function Overview({ po }: { po: Po }) {
  const { tx } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="hidden min-w-0 items-center gap-1 phone:flex">
        <h1 className="min-w-0 wrap-break-word text-ink">{po.po_number}</h1>
        <button
          type="button"
          className={iconButtonClass}
          aria-label={tx('Thông tin PO')}
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
        >
          <Icon name="info" size={20} />
        </button>
      </div>
      <OverviewList po={po} className="flex flex-wrap items-center gap-x-5 gap-y-1 phone:hidden" />
      {open && (
        <Modal title={tx('Thông tin PO')} onClose={() => setOpen(false)}>
          <OverviewList po={po} className="flex flex-col gap-2.5 text-sm text-mute" />
        </Modal>
      )}
    </>
  );
}

export function OverviewList({ po, className }: { po: Po; className: string }) {
  const { tx } = useI18n();
  return (
    <dl className={className}>
      <Info label={tx('Mã PO')}>{po.po_number}</Info>
      <Info label={tx('Khách hàng')}>{po.customer || '—'}</Info>
      <Info label={tx('Trạng thái')}>{po.status === 'open' ? tx('Đang mở') : tx('Đã đóng')}</Info>
      <Info label={tx('Người phụ trách')}>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {po.assignees.length ? po.assignees.map((a) => <Person key={a.id} name={a.full_name} />) : tx('Chưa giao')}
        </span>
      </Info>
      <Info label={tx('Ngày tạo')}>{fmtDay(po.created_at)}</Info>
      <Info label={tx('Cảnh báo trước hạn')}>{tx('{n} ngày', { n: po.due_warning_days })}</Info>
      {po.note && <Info label={tx('Ghi chú')}>{po.note}</Info>}
    </dl>
  );
}
