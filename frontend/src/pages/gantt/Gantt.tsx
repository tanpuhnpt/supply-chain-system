/* Biểu đồ Gantt của một PO: mỗi dòng vật tư một hàng, thanh là thời gian sản xuất, chấm đỏ là bình luận. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { errorText, get, fmtDate, STATUS_LABEL } from '../../api';
import { pickName, useI18n } from '../../i18n';
import { Icon } from '../../icons';
import { MentionText, type Mentionable } from '../../mentions';
import { ErrorMsg, Modal, ModalFooter, commentClass, panelClass, segmentClass, segmentGroupClass, statusClass } from '../../ui';
import { barOf, dateParts, dayOfTime, rangeOf, weekday, type GanttView } from './timeline';
import type { PoComment, PoLine } from '../../types';

/** Bề rộng cột thông tin (px): 40% cửa sổ, trong khoảng 200–300, để điện thoại còn chỗ cho trục thời gian. */
const leftWidth = () => Math.round(Math.min(300, Math.max(200, window.innerWidth * 0.4)));
const ROW = 126; // chiều cao một hàng (px)
/** Bề rộng một cột ngày ở 100%. Chế độ tuần cũng chia theo ngày, chỉ hẹp hơn và ghi nhãn ở ngày thứ Hai. */
const BASE_WIDTH: Record<GanttView, number> = { day: 60, week: 24 };
const ZOOMS = [50, 75, 100, 125, 150, 200];
const MAX_DOTS = 3;

const STEPS = [
  ['contract_done', 'gantt.contract'],
  ['prepayment_done', 'gantt.prepayment'],
  ['final_payment_done', 'gantt.finalPayment'],
] as const;

/** Tiến độ thanh toán (chỉ hiển thị; đánh dấu ở chế độ Danh sách). */
function Steps({ line }: { line: PoLine }) {
  const { t } = useI18n();
  return (
    <div className="mt-1.5 grid grid-cols-3">
      {STEPS.map(([flag, label], i) => (
        <div key={flag} className="relative flex flex-col items-center gap-0.5">
          {i < STEPS.length - 1 && (
            <span
              className={'absolute top-[7px] left-[calc(50%+8px)] h-0.5 w-[calc(100%-16px)] ' + (line[flag] ? 'bg-emerald-600' : 'bg-line')}
            />
          )}
          <span
            data-done={line[flag]}
            className={
              'flex size-4 items-center justify-center rounded-full border-2 text-[10px] leading-none ' +
              (line[flag] ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-line-strong bg-white')
            }
          >
            {line[flag] && '✓'}
          </span>
          <span className={'text-[11px] ' + (line[flag] ? 'text-emerald-700' : 'text-mute')}>{t(label)}</span>
        </div>
      ))}
    </div>
  );
}

/** Bình luận của một dòng trong ngày đã chọn. */
function DayComments({
  line,
  title,
  comments,
  all,
  onClose,
  onOpenAll,
}: {
  line: PoLine;
  title: string;
  comments: PoComment[];
  all: PoComment[];
  onClose: () => void;
  onOpenAll: () => void;
}) {
  const { t } = useI18n();
  const [people, setPeople] = useState<Mentionable[]>([]);
  useEffect(() => {
    void get<Mentionable[]>(`/lines/${line.id}/mentionable`)
      .then(setPeople)
      .catch(() => {});
  }, [line.id]);
  return (
    <Modal title={title} onClose={onClose} wide>
      <div className="mb-2 max-h-90 overflow-auto">
        {comments.map((c) => {
          const parent = c.parent_id === null ? null : all.find((x) => x.id === c.parent_id);
          return (
            <div key={c.id} data-day-comment className={commentClass(c.parent_id !== null)}>
              <div className="text-xs">
                <strong>{c.full_name}</strong> <span className="text-mute">{fmtDate(c.created_at)}</span>
                {parent && <span className="text-mute"> · {t('gantt.replyTo', { name: parent.full_name })}</span>}
              </div>
              <div className="whitespace-pre-wrap">
                <MentionText text={c.body} people={people} />
              </div>
            </div>
          );
        })}
      </div>
      <ModalFooter>
        <button onClick={onOpenAll}>{t('gantt.openAll')}</button>
      </ModalFooter>
    </Modal>
  );
}

/** Lọc Key Focus nằm ở thanh lọc của trang, dùng chung cho cả hai cách xem. */
export default function Gantt({
  poId,
  lines,
  onOpenComments,
}: {
  poId: number;
  lines: PoLine[];
  /** Mở khung bình luận đầy đủ của dòng; `focusId`: bình luận cần cuộn tới. */
  onOpenComments: (line: PoLine, focusId: number | null) => void;
}) {
  const { lang, t, tx } = useI18n();
  const [view, setView] = useState<GanttView>('day');
  const [zoom, setZoom] = useState(100);
  const [comments, setComments] = useState<PoComment[]>([]);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState<{ line: PoLine; day: number } | null>(null);

  // `lines` được tải lại sau khi gửi bình luận nên bình luận cũng được tải lại theo
  useEffect(() => {
    let alive = true;
    get<PoComment[]>(`/pos/${poId}/comments`)
      .then((c) => {
        if (alive) {
          setComments(c);
          setError('');
        }
      })
      .catch((e) => {
        if (alive) setError(errorText(e));
      });
    return () => {
      alive = false;
    };
  }, [poId, lines]);

  const [LEFT, setLeft] = useState(leftWidth);
  useEffect(() => {
    const onResize = () => setLeft(leftWidth());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const today = dayOfTime(new Date());
  const shownIds = new Set(lines.map((l) => l.id));
  const dated = comments.filter((c) => shownIds.has(c.po_line_id)).map((c) => ({ ...c, day: dayOfTime(c.created_at) }));
  const marks = [
    ...dated.map((c) => c.day),
    ...lines.flatMap((l) => {
      const b = barOf(l);
      return b ? [b.start, b.end] : [];
    }),
  ];
  const { start, end } = rangeOf(marks, today, view);

  const dayWidth = (BASE_WIDTH[view] * zoom) / 100;
  const columns = Array.from({ length: end - start + 1 }, (_, i) => start + i);
  const width = columns.length * dayWidth;
  const x = (day: number) => (day - start) * dayWidth;

  /* Giữ nguyên mốc thời gian ở mép trái khi đổi chế độ, thu phóng hoặc trục dài thêm; mới mở thì đứng gần hôm nay. */
  const scroller = useRef<HTMLDivElement>(null);
  const anchor = useRef(today - 3);
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = (anchor.current - start) * dayWidth;
  }, [start, dayWidth, lines.length > 0]);
  const onScroll = () => {
    if (scroller.current) anchor.current = start + scroller.current.scrollLeft / dayWidth;
  };

  const dayText = (day: number) => {
    const p = dateParts(day);
    return lang === 'zh' ? `${p.m}/${p.d}` : `${p.d}/${p.m}`;
  };
  const fullDate = (day: number) => `${dayText(day)}/${dateParts(day).y}`;
  const monthText = (day: number) => {
    const p = dateParts(day);
    return t('gantt.month', { m: p.m, y: p.y });
  };

  /* Gộp các cột liền nhau cùng tháng. */
  const months: { key: string; day: number; count: number }[] = [];
  for (const day of columns) {
    const key = `${dateParts(day).y}-${dateParts(day).m}`;
    const last = months[months.length - 1];
    if (last?.key === key) last.count++;
    else months.push({ key, day, count: 1 });
  }

  const isWeekend = (day: number) => weekday(day) >= 5;
  const columnClass = (day: number) => (day === today ? 'bg-brand-soft ' : isWeekend(day) ? 'bg-soft ' : '');

  /* Bình luận của một dòng theo từng ngày. */
  const onDay = (lineId: number, day: number) => dated.filter((c) => c.po_line_id === lineId && c.day === day);
  const daysOf = (lineId: number) => [...new Set(dated.filter((c) => c.po_line_id === lineId).map((c) => c.day))];

  const zoomStep = (step: number) => setZoom(ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, ZOOMS.indexOf(zoom) + step))]);
  const tool = 'min-h-8 rounded-none bg-transparent px-2.5 py-1 text-base leading-5 text-body hover:bg-soft';

  const pickedComments = picked ? onDay(picked.line.id, picked.day) : [];

  return (
    <>
      {/* isolate: thứ tự lớp của các phần cố định bên trong không đè lên modal và menu của trang */}
      <div className={panelClass + ' isolate overflow-hidden'}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-2 py-2">
          <div className={segmentGroupClass} role="group">
            <button className={segmentClass(view === 'day')} aria-pressed={view === 'day'} onClick={() => setView('day')}>
              {t('gantt.dayView')}
            </button>
            <button className={segmentClass(view === 'week')} aria-pressed={view === 'week'} onClick={() => setView('week')}>
              {t('gantt.weekView')}
            </button>
          </div>
          <div className="flex items-center divide-x divide-line overflow-hidden rounded-full border border-line">
            <button
              className={tool}
              title={t('gantt.zoomOut')}
              aria-label={t('gantt.zoomOut')}
              disabled={zoom === ZOOMS[0]}
              onClick={() => zoomStep(-1)}
            >
              −
            </button>
            <span data-zoom className="w-16 text-center font-mono text-xs">
              {zoom} %
            </span>
            <button
              className={tool}
              title={t('gantt.zoomIn')}
              aria-label={t('gantt.zoomIn')}
              disabled={zoom === ZOOMS[ZOOMS.length - 1]}
              onClick={() => zoomStep(1)}
            >
              +
            </button>
          </div>
        </div>
        <ErrorMsg error={error} />

        <div ref={scroller} onScroll={onScroll} data-gantt-scroll className="max-h-[70vh] overflow-auto">
          <div style={{ width: LEFT + width }}>
            {/* Đầu bảng: tháng và ngày/tuần, luôn nằm trên cùng */}
            <div className="sticky top-0 z-20 flex border-b border-line bg-page">
              <div
                className="sticky left-0 z-30 flex shrink-0 items-center border-r border-line bg-page px-3 text-xs font-semibold text-mute"
                style={{ width: LEFT }}
              >
                {t('gantt.details')}
              </div>
              <div style={{ width }}>
                <div className="flex h-8">
                  {months.map((m) => (
                    <div key={m.key} className="flex items-center border-r border-line" style={{ width: m.count * dayWidth }}>
                      <span className="sticky px-2 text-xs font-semibold whitespace-nowrap" style={{ left: LEFT }}>
                        {monthText(m.day)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="flex h-8">
                  {columns.map((day) => {
                    const labelled = view === 'day' || weekday(day) === 0;
                    return (
                      <div
                        key={day}
                        data-column={day}
                        // Chế độ tuần: chỉ ô thứ Hai có nhãn, nhãn được tràn sang hai ô bên cạnh
                        className={
                          'flex shrink-0 items-center justify-center border-r border-line text-[11px] whitespace-nowrap ' +
                          (view === 'week' && labelled ? 'relative z-[1] ' : '') +
                          columnClass(day) +
                          (day === today ? 'font-bold text-brand-strong' : isWeekend(day) ? 'text-mute' : 'text-slate-700')
                        }
                        style={{ width: dayWidth }}
                      >
                        {labelled && <span className={view === 'week' ? 'absolute left-1/2 -translate-x-1/2' : ''}>{dayText(day)}</span>}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="relative">
              {/* Lưới nền dùng chung cho mọi hàng */}
              <div className="absolute inset-y-0 flex" style={{ left: LEFT, width }} aria-hidden="true">
                {columns.map((day) => (
                  <div key={day} className={'shrink-0 border-r border-line/60 ' + columnClass(day)} style={{ width: dayWidth }} />
                ))}
              </div>

              {lines.map((line) => {
                const bar = barOf(line);
                const category = pickName(lang, line.category_names);
                return (
                  <div key={line.id} data-line={line.id} className="relative flex border-b border-line" style={{ height: ROW }}>
                    <div className="sticky left-0 z-10 shrink-0 border-r border-line bg-white px-3 py-2" style={{ width: LEFT }}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1 font-semibold" title={line.line_code}>
                            {line.is_key_focus && <Icon name="star" filled size={13} className="text-amber-500" />}
                            <span className="truncate">{line.line_code}</span>
                          </div>
                          <div className="truncate text-xs text-mute" title={line.material_name}>
                            {category ? `${category}: ` : ''}
                            {line.material_name}
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <span className={statusClass(line.status)}>{tx(STATUS_LABEL[line.status])}</span>
                          <button
                            className="min-h-6 gap-1 bg-brand-soft px-1.5 py-px text-xs font-semibold text-brand-strong hover:bg-brand-soft touch:min-h-9"
                            title={t('gantt.comments')}
                            aria-label={`${t('gantt.comments')}: ${line.comment_count}`}
                            onClick={() => onOpenComments(line, null)}
                          >
                            <Icon name="chat" size={13} />
                            {line.comment_count}
                          </button>
                        </div>
                      </div>
                      <Steps line={line} />
                    </div>

                    <div className="relative" style={{ width }}>
                      {bar && (
                        <div
                          data-bar
                          className={
                            'absolute top-6 flex h-9 items-center overflow-hidden rounded-full border px-3 text-xs font-bold whitespace-nowrap text-white ' +
                            (line.is_overdue
                              ? 'border-danger bg-danger'
                              : line.is_due_soon
                                ? 'border-amber-700 bg-amber-700'
                                : 'border-brand bg-brand')
                          }
                          style={{ left: x(bar.start), width: (bar.end - bar.start + 1) * dayWidth }}
                          title={t('gantt.barTitle', {
                            from: line.contract_date!.split('-').reverse().join('/'),
                            to: fullDate(bar.end),
                            n: bar.days,
                          })}
                        >
                          {(bar.end - bar.start + 1) * dayWidth >= 56 && t('gantt.days', { n: bar.days })}
                        </div>
                      )}
                      {daysOf(line.id)
                        .filter((day) => day >= start && day <= end)
                        .map((day) => {
                          const count = onDay(line.id, day).length;
                          const label = t('gantt.dayDots', { n: count, date: fullDate(day) });
                          return (
                            <button
                              key={day}
                              data-dots={day}
                              title={label}
                              aria-label={label}
                              onClick={() => setPicked({ line, day })}
                              className="absolute bottom-3 flex h-9 min-h-0 flex-col items-center justify-center gap-0.5 rounded bg-transparent p-0 hover:bg-red-100"
                              style={{ left: x(day), width: dayWidth }}
                            >
                              {Array.from({ length: Math.min(count, MAX_DOTS) }, (_, i) => (
                                <span key={i} className="size-1.5 rounded-full bg-red-500" />
                              ))}
                            </button>
                          );
                        })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          {lines.length === 0 && <p className="sticky left-0 p-5 text-center text-mute">{t('gantt.empty')}</p>}
        </div>
      </div>

      {picked && (
        <DayComments
          line={picked.line}
          title={t('gantt.dayTitle', { date: fullDate(picked.day), code: picked.line.line_code })}
          comments={pickedComments}
          all={comments}
          onClose={() => setPicked(null)}
          onOpenAll={() => {
            setPicked(null);
            onOpenComments(picked.line, pickedComments[0]?.id ?? null);
          }}
        />
      )}
    </>
  );
}
