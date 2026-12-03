/* Biểu đồ Gantt của một PO: mỗi dòng vật tư một hàng. Thanh mảnh trên cùng là chu kỳ sản xuất (phát hợp đồng → dự kiến hoàn thành);
   dòng đã có tiến độ làm mẫu có thêm một hàng: khối màu mỗi giai đoạn là dự kiến, vạch nét đứt bên dưới là thực tế (nhập tay); chấm đỏ là bình luận. */
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { errorText, get, put, fmtDate, STATUS_LABEL } from '../../api';
import { pickName, useI18n } from '../../i18n';
import { Icon } from '../../icons';
import { MentionText, type Mentionable } from '../../mentions';
import { useServerEvents } from '../../serverEvents';
import { ErrorMsg, Modal, ModalFooter, commentClass, panelClass, segmentClass, segmentGroupClass, statusClass, useConfirm } from '../../ui';
import { actualSpanOf, barOf, dateParts, dayOfTime, rangeOf, spanOf, weekday, type GanttView } from './timeline';
import type { LineStages, PoComment, PoLine, StageKey, StageRow } from '../../types';

/** Bề rộng cột thông tin (px): 40% cửa sổ, trong khoảng 200–300, để điện thoại còn chỗ cho trục thời gian. */
const leftWidth = () => Math.round(Math.min(300, Math.max(200, window.innerWidth * 0.4)));
const ROW = 126; // chiều cao một hàng (px)
/** Bề rộng một cột ngày ở 100%. Chế độ tuần cũng chia theo ngày, chỉ hẹp hơn và ghi nhãn ở ngày thứ Hai. */
const BASE_WIDTH: Record<GanttView, number> = { day: 60, week: 24 };
const ZOOMS = [50, 75, 100, 125, 150, 200];
const MAX_DOTS = 3;
const STAGES: StageKey[] = ['mold_shipping', 'trial_planning', 'trial_run', 'insert_making', 'production_check', 'shipment'];
type Show = 'plan' | 'actual' | 'both';
/** Màu giai đoạn: một dải teal theo màu thương hiệu, nhạt → đậm theo thứ tự thực hiện, để thấy ngay giai đoạn trước/sau.
    Không dùng đỏ (trễ hạn), cam (sắp đến hạn), xanh lá (đã giao) để khỏi lẫn nghĩa. Chữ: ink trên ba bậc nhạt, trắng trên ba bậc đậm
    (tương phản ≥ 4.5:1). Dự kiến: nền đặc; thực tế: nền gần trắng, viền đứt cùng màu bậc. */
const RAMP: Record<StageKey, { fill: string; edge: string; text: string }> = {
  mold_shipping: { fill: 'bg-[#bfeae2]', edge: 'border-[#7fcfc2]', text: 'text-ink' },
  trial_planning: { fill: 'bg-[#8bd8cb]', edge: 'border-[#4fbcab]', text: 'text-ink' },
  trial_run: { fill: 'bg-[#4fbcab]', edge: 'border-[#2a9d8e]', text: 'text-ink' },
  insert_making: { fill: 'bg-[#0a7c72]', edge: 'border-[#07625a]', text: 'text-white' },
  production_check: { fill: 'bg-[#07625a]', edge: 'border-[#064e48]', text: 'text-white' },
  shipment: { fill: 'bg-[#0b3f3b]', edge: 'border-[#062a27]', text: 'text-white' },
};
const DASHED_COLOR = Object.fromEntries(Object.entries(RAMP).map(([k, c]) => [k, `bg-page text-ink ${c.edge}`])) as Record<
  StageKey,
  string
>;
const SOLID_COLOR = Object.fromEntries(Object.entries(RAMP).map(([k, c]) => [k, `${c.fill} ${c.edge} ${c.text}`])) as Record<
  StageKey,
  string
>;
const STAGE_LABEL = {
  mold_shipping: 'gantt.stage.mold_shipping',
  trial_planning: 'gantt.stage.trial_planning',
  trial_run: 'gantt.stage.trial_run',
  insert_making: 'gantt.stage.insert_making',
  production_check: 'gantt.stage.production_check',
  shipment: 'gantt.stage.shipment',
} as const;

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

/** Nhập tiến độ các giai đoạn làm mẫu của một dòng (chỉ dòng đang ở trạng thái Đang làm mẫu). */
type StageDates = Omit<StageRow, 'stage'>;
function StagesEditor({
  line,
  current,
  onClose,
  onSaved,
}: {
  line: PoLine;
  current: StageRow[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const [rows, setRows] = useState(
    () =>
      Object.fromEntries(
        STAGES.map((s) => {
          const r = current.find((c) => c.stage === s);
          return [
            s,
            {
              planned_start: r?.planned_start ?? null,
              planned_end: r?.planned_end ?? null,
              actual_start: r?.actual_start ?? null,
              actual_end: r?.actual_end ?? null,
            },
          ];
        }),
      ) as Record<StageKey, StageDates>,
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDialog, confirm] = useConfirm();
  const set = (s: StageKey, k: keyof StageDates, v: string) => setRows((r) => ({ ...r, [s]: { ...r[s], [k]: v || null } }));

  const send = async (stages: StageRow[]) => {
    setBusy(true);
    try {
      await put(`/lines/${line.id}/stages`, { stages });
      onSaved();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };
  const clearAll = async () => {
    const ok = await confirm({
      title: t('gantt.clearTitle'),
      message: t('gantt.clearMessage', { code: line.line_code }),
      okText: t('gantt.clearOk'),
      danger: true,
    });
    if (ok) await send([]);
  };
  /* Bắt đầu / xong hôm nay: chỉ điền vào form, bấm "Lưu" mới ghi (đóng hộp là bỏ). Ngày theo giờ Việt Nam. */
  const quick = (s: StageKey, action: 'start' | 'finish') =>
    set(s, action === 'start' ? 'actual_start' : 'actual_end', new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }));
  const input = (s: StageKey, k: keyof StageDates) => (
    <input
      type="date"
      className="w-full min-w-0 px-1.5"
      value={rows[s][k] ?? ''}
      aria-label={`${t(STAGE_LABEL[s])}: ${t(k.startsWith('planned') ? 'gantt.stagePlanned' : 'gantt.stageActual')} ${t(k.endsWith('start') ? 'gantt.stageFrom' : 'gantt.stageTo')}`}
      onChange={(e) => set(s, k, e.target.value)}
    />
  );
  /* Hai hàng của mỗi thẻ dùng chung ba cột: tên hàng, từ ngày, đến ngày. Điện thoại: tên hàng nằm riêng một dòng để ô ngày đủ rộng. */
  const dateGrid = 'grid grid-cols-[3.25rem_minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-1.5 gap-y-1.5 phone:grid-cols-2';

  return (
    <>
      <Modal
        title={t('gantt.stagesTitle', { code: line.line_code })}
        // Đang hỏi xác nhận thì Esc chỉ đóng hộp xác nhận
        onClose={() => !confirmDialog && onClose()}
        wide="xl"
      >
        {/* Thẻ mỗi giai đoạn: hai cột khi đủ rộng, một cột khi hẹp; không bao giờ cuộn ngang */}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,22rem),1fr))] gap-2.5">
          {STAGES.map((s, i) => {
            const name = t(STAGE_LABEL[s]);
            const action = !rows[s].actual_start ? 'start' : !rows[s].actual_end ? 'finish' : null;
            const actionText = action === 'start' ? t('gantt.startToday') : t('gantt.finishToday');
            return (
              <section key={s} data-stage={s} className="min-w-0 rounded-2xl border border-line p-2.5">
                <div className="mb-2 flex min-h-8 items-center gap-2">
                  {/* Số thứ tự cùng màu với đoạn của giai đoạn trên biểu đồ */}
                  <span
                    className={'flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ' + SOLID_COLOR[s]}
                    aria-hidden="true"
                  >
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1 text-sm font-semibold">{name}</span>
                  {action && (
                    <button
                      className="min-h-8 shrink-0 px-2.5 py-1 text-xs whitespace-nowrap"
                      disabled={busy}
                      aria-label={`${name}: ${actionText}`}
                      onClick={() => quick(s, action)}
                    >
                      {actionText}
                    </button>
                  )}
                </div>
                <div className={dateGrid}>
                  <span className="phone:hidden" />
                  <span className="text-xs text-mute">{t('gantt.stageFrom')}</span>
                  <span className="text-xs text-mute">{t('gantt.stageTo')}</span>
                  <span className="text-xs font-semibold text-mute phone:col-span-2">{t('gantt.stagePlanned')}</span>
                  {input(s, 'planned_start')}
                  {input(s, 'planned_end')}
                  <span className="text-xs font-semibold text-mute phone:col-span-2">{t('gantt.stageActual')}</span>
                  {input(s, 'actual_start')}
                  {input(s, 'actual_end')}
                </div>
              </section>
            );
          })}
        </div>
        <ErrorMsg error={error} />
        <ModalFooter>
          <button disabled={busy} onClick={() => void clearAll()}>
            {t('gantt.stagesClear')}
          </button>
          <button disabled={busy} onClick={() => void send(STAGES.map((s) => ({ stage: s, ...rows[s] })))}>
            {t('gantt.stagesSave')}
          </button>
        </ModalFooter>
      </Modal>
      {confirmDialog}
    </>
  );
}

/** Lọc Key Focus nằm ở thanh lọc của trang, dùng chung cho cả hai cách xem. */
export default function Gantt({
  poId,
  lines,
  onOpenComments,
  onEditLine,
}: {
  poId: number;
  lines: PoLine[];
  /** Mở khung bình luận đầy đủ của dòng; `focusId`: bình luận cần cuộn tới. */
  onOpenComments: (line: PoLine, focusId: number | null) => void;
  /** Bấm vật tư ở cột trái: mở khung sửa dòng. */
  onEditLine: (line: PoLine) => void;
}) {
  const { lang, t, tx } = useI18n();
  const [view, setView] = useState<GanttView>('day');
  const [zoom, setZoom] = useState(100);
  const [comments, setComments] = useState<PoComment[]>([]);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState<{ line: PoLine; day: number } | null>(null);
  const [show, setShow] = useState<Show>('both');
  const [stagesOf, setStagesOf] = useState<Map<number, StageRow[]>>(new Map());
  const [editing, setEditing] = useState<PoLine | null>(null);
  const [reload, setReload] = useState(0);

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

  // Tiến độ giai đoạn làm mẫu; tải lại khi dòng đổi hoặc sau khi lưu
  useEffect(() => {
    let alive = true;
    get<LineStages[]>(`/pos/${poId}/timeline`)
      .then((r) => {
        if (alive) {
          setStagesOf(new Map(r.map((x) => [x.po_line_id, x.stages])));
          setError('');
        }
      })
      .catch((e) => {
        if (alive) setError(errorText(e));
      });
    return () => {
      alive = false;
    };
  }, [poId, lines, reload]);

  // Người khác sửa tiến độ làm mẫu của PO này, hoặc vừa nối lại: tải lại
  useServerEvents((e) => {
    if (e.type === 'sync' || (e.type === 'stages' && e.po === poId)) setReload((n) => n + 1);
  });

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
    ...lines.flatMap((l) =>
      (stagesOf.get(l.id) ?? [])
        .flatMap((r) => [
          ...(show !== 'actual' ? Object.values(spanOf(r.planned_start, r.planned_end) ?? {}) : []),
          ...(show !== 'plan' ? Object.values(actualSpanOf(r.actual_start, r.actual_end, today) ?? {}) : []),
        ])
        .filter((v): v is number => typeof v === 'number'),
    ),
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
  /* Hôm nay dùng xanh dương: khác màu thương hiệu, cuối tuần và các màu trạng thái (đỏ, cam, xanh lá). */
  const columnClass = (day: number) => (day === today ? 'bg-blue-100 ' : isWeekend(day) ? 'bg-soft ' : '');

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
          <div className="flex flex-wrap items-center gap-2">
            <div className={segmentGroupClass} role="group" aria-label={t('gantt.show')}>
              {(
                [
                  ['both', 'gantt.showBoth'],
                  ['plan', 'gantt.showPlan'],
                  ['actual', 'gantt.showActual'],
                ] as const
              ).map(([k, label]) => (
                <button key={k} className={segmentClass(show === k)} aria-pressed={show === k} onClick={() => setShow(k)}>
                  {t(label)}
                </button>
              ))}
            </div>
            {show === 'both' && (
              <span className="flex items-center gap-3 text-xs text-mute" aria-hidden="true">
                <span className="flex items-center gap-1">
                  <span className="inline-block h-3 w-5 rounded-sm border border-[#07625a] bg-[#0a7c72]" />
                  {t('gantt.planLane')}
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block w-5 border-t-[3px] border-dashed border-[#0b3f3b]" />
                  {t('gantt.actualLane')}
                </span>
              </span>
            )}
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
                          (view === 'week' && (labelled || day === today) ? 'relative z-[1] ' : '') +
                          columnClass(day) +
                          (day === today ? 'font-bold' : isWeekend(day) ? 'text-mute' : 'text-slate-700')
                        }
                        style={{ width: dayWidth }}
                      >
                        {(labelled || day === today) && (
                          <span
                            data-today={day === today || undefined}
                            className={
                              (view === 'week' ? 'absolute left-1/2 -translate-x-1/2 ' : '') +
                              (day === today ? 'z-[1] rounded-full bg-blue-600 px-1.5 py-0.5 text-white' : '')
                            }
                          >
                            {/* Chế độ tuần, cột hẹp: hôm nay không phải thứ Hai thì chỉ ghi số ngày */}
                            {labelled ? dayText(day) : dateParts(day).d}
                          </span>
                        )}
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
                  <div
                    key={day}
                    className={
                      'shrink-0 border-r border-line/60 ' +
                      columnClass(day) +
                      // Vạch dọc giữa cột hôm nay, nằm dưới các thanh và chấm bình luận
                      (day === today
                        ? 'relative after:absolute after:inset-y-0 after:left-1/2 after:-ml-px after:w-0.5 after:bg-blue-600'
                        : '')
                    }
                    style={{ width: dayWidth }}
                  />
                ))}
              </div>

              {lines.map((line) => {
                const bar = barOf(line);
                const category = pickName(lang, line.category_names);
                return (
                  <div key={line.id} data-line={line.id} className="relative flex border-b border-line" style={{ height: ROW }}>
                    <div
                      className="sticky left-0 z-10 shrink-0 cursor-pointer border-r border-line bg-white px-3 py-2 hover:bg-soft"
                      style={{ width: LEFT }}
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        if (!(e.target as HTMLElement).closest('button')) onEditLine(line);
                      }}
                      onKeyDown={(e) => {
                        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          onEditLine(line);
                        }
                      }}
                    >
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
                          {line.status === 'prototyping' && (
                            <button
                              className="min-h-6 gap-1 bg-soft px-1.5 py-px text-xs font-semibold text-body hover:bg-line touch:min-h-9"
                              title={t('gantt.editStages')}
                              aria-label={t('gantt.editStages')}
                              onClick={() => setEditing(line)}
                            >
                              <Icon name="calendar" size={13} />
                            </button>
                          )}
                        </div>
                      </div>
                      <Steps line={line} />
                    </div>

                    <div className="relative" style={{ width }}>
                      {bar && (
                        <div
                          data-bar
                          className={
                            'absolute top-1.5 h-2 rounded-full ' +
                            (line.is_overdue ? 'bg-danger' : line.is_due_soon ? 'bg-amber-700' : 'bg-brand')
                          }
                          style={{ left: x(bar.start), width: (bar.end - bar.start + 1) * dayWidth }}
                          title={t('gantt.barTitle', {
                            from: line.contract_date!.split('-').reverse().join('/'),
                            to: fullDate(bar.end),
                            n: bar.days,
                          })}
                        />
                      )}
                      {/* Cả hai: một hàng, khối đặc là dự kiến, vạch nét đứt ngay dưới là thực tế (phần quá dự kiến màu đỏ).
                          Chỉ xem một loại: mỗi giai đoạn là một khối có tên (dự kiến đặc, thực tế nét đứt). */}
                      {(stagesOf.get(line.id) ?? []).map((r) => {
                        const name = t(STAGE_LABEL[r.stage]);
                        const plan = spanOf(r.planned_start, r.planned_end);
                        const a = actualSpanOf(r.actual_start, r.actual_end, today);
                        const span = (from: number, to: number) => ({ left: x(from), width: (to - from + 1) * dayWidth });
                        const late = a && plan ? Math.max(0, a.end - plan.end) : 0;
                        const actualTitle = a
                          ? [
                              t('gantt.segActual', {
                                stage: name,
                                from: fullDate(a.start),
                                to: a.running ? t('gantt.segRunning') : fullDate(a.end),
                              }),
                              late > 0 ? t('gantt.segLate', { n: late }) : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')
                          : '';
                        const block =
                          'absolute flex h-6 items-center overflow-hidden rounded-md px-1.5 text-[11px] font-semibold whitespace-nowrap ';
                        return (
                          <Fragment key={r.stage}>
                            {show !== 'actual' && plan && (
                              <div
                                data-seg="plan"
                                data-stage={r.stage}
                                title={t('gantt.segPlan', { stage: name, from: fullDate(plan.start), to: fullDate(plan.end) })}
                                className={block + 'border ' + SOLID_COLOR[r.stage]}
                                style={{ ...span(plan.start, plan.end), top: show === 'both' ? 24 : 32 }}
                              >
                                {(plan.end - plan.start + 1) * dayWidth >= 90 && name}
                              </div>
                            )}
                            {show === 'actual' && a && (
                              <div
                                data-seg="actual"
                                data-stage={r.stage}
                                data-late={late > 0}
                                title={actualTitle}
                                className={
                                  block +
                                  'border-[1.5px] border-dashed ' +
                                  DASHED_COLOR[r.stage] +
                                  (late > 0 ? ' ring-2 ring-danger ring-offset-1' : '')
                                }
                                style={{ ...span(a.start, a.end), top: 32 }}
                              >
                                {(a.end - a.start + 1) * dayWidth >= 90 && name}
                              </div>
                            )}
                            {show === 'both' && a && (
                              <div
                                data-seg="actual"
                                data-stage={r.stage}
                                data-late={late > 0}
                                title={actualTitle}
                                // Cao hơn nét vẽ để dễ rê chuột; hai vạch đứng ở hai đầu tách các giai đoạn liền nhau
                                className="absolute h-3"
                                style={{ ...span(a.start, a.end), top: 52 }}
                              >
                                <span className="absolute inset-y-0 left-0 w-0.5 bg-[#0b3f3b]" />
                                {!a.running && (
                                  <span className={'absolute inset-y-0 right-0 w-0.5 ' + (late > 0 ? 'bg-danger' : 'bg-[#0b3f3b]')} />
                                )}
                                {/* Đoạn trong hạn dự kiến, rồi đoạn quá hạn */}
                                {(!plan || a.start <= plan.end) && (
                                  <span
                                    className="absolute top-1/2 -mt-px border-t-[3px] border-dashed border-[#0b3f3b]"
                                    style={{ left: 0, width: ((plan ? Math.min(a.end, plan.end) : a.end) - a.start + 1) * dayWidth }}
                                  />
                                )}
                                {plan && late > 0 && (
                                  <span
                                    data-late-part
                                    className="absolute top-1/2 right-0 -mt-px border-t-[3px] border-dashed border-danger"
                                    style={{ width: (a.end - Math.max(a.start, plan.end + 1) + 1) * dayWidth }}
                                  />
                                )}
                              </div>
                            )}
                          </Fragment>
                        );
                      })}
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

      {editing && (
        <StagesEditor
          line={editing}
          current={stagesOf.get(editing.id) ?? []}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setReload((n) => n + 1);
          }}
        />
      )}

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
