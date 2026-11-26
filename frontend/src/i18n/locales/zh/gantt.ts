import type { viGantt } from '../vi/gantt';

export const zhGantt: Record<keyof typeof viGantt, string> = {
  'gantt.dayView': '日视图',
  'gantt.weekView': '周视图',
  'gantt.keyFocus': '重点关注',
  'gantt.zoomIn': '放大',
  'gantt.zoomOut': '缩小',
  'gantt.details': '物料信息',
  'gantt.month': '{y}年{m}月',
  'gantt.contract': '合同',
  'gantt.prepayment': '预付款',
  'gantt.finalPayment': '尾款',
  'gantt.comments': '查看评论',
  'gantt.days': '{n} 天',
  'gantt.barTitle': '合同下发 {from} · 预计完成 {to} · {n} 天',
  'gantt.dayDots': '{date} 有 {n} 条评论',
  'gantt.dayTitle': '{date} 的评论 — {code}',
  'gantt.replyTo': '回复 {name}',
  'gantt.openAll': '查看全部评论',
  'gantt.empty': '没有任何物料行',
};
