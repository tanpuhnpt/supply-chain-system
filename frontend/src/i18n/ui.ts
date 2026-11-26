/* Chuỗi giao diện của các màn ngoài BOM và Gantt (BOM, Gantt dùng khóa trong locales/{vi,zh}/bom.ts, gantt.ts).
   Viết thẳng câu tiếng Việt trong code và bọc bằng tx('…') (trong component, lấy từ useI18n) hoặc msg('…') (khai báo
   ngoài component, dịch lúc hiển thị bằng tx). Bản tiếng Trung nằm ở locales/zh/ui.ts, khóa chính là câu tiếng Việt:
   câu chưa có bản dịch là lỗi kiểu khi biên dịch. Tham số viết {ten} trong câu và truyền qua `params`. */
import { zhUi } from './locales/zh/ui';
import type { Lang } from './messages';

export type UiText = keyof typeof zhUi;
export type UiParams = Record<string, string | number>;
export type Tx = (text: UiText, params?: UiParams) => string;

const fill = (text: string, params?: UiParams) =>
  params ? text.replace(/\{(\w+)\}/g, (m, k: string) => (params[k] != null ? String(params[k]) : m)) : text;

export const translateUi = (lang: Lang, text: UiText, params?: UiParams): string => fill(lang === 'zh' ? zhUi[text] : text, params);

/** Đánh dấu một chuỗi giao diện khai báo ngoài component; hiển thị bằng tx(chuỗi). */
export const msg = <T extends UiText>(text: T): T => text;

/** Ngôn ngữ đang dùng, cho mã chạy ngoài React (thông báo lỗi trong api.ts…). I18nProvider đặt <html lang>. */
const currentLang = (): Lang => (document.documentElement.lang.startsWith('zh') ? 'zh' : 'vi');
export const txNow: Tx = (text, params) => translateUi(currentLang(), text, params);
