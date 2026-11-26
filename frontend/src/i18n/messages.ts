/* Kho chuỗi giao diện. Cách thêm chuỗi cho một module mới (ví dụ "po"):
   1. Tạo locales/vi/po.ts (khoá bắt đầu bằng "po.") và locales/zh/po.ts (kiểu Record<keyof typeof viPo, string>).
   2. Gộp vào `vi` / `zh` bên dưới. Thiếu khoá ở bản tiếng Trung sẽ báo lỗi khi biên dịch. */
import { viCommon } from './locales/vi/common';
import { viBom } from './locales/vi/bom';
import { viGantt } from './locales/vi/gantt';
import { zhCommon } from './locales/zh/common';
import { zhBom } from './locales/zh/bom';
import { zhGantt } from './locales/zh/gantt';

export const LANGS = ['vi', 'zh'] as const;
export type Lang = (typeof LANGS)[number];
export const DEFAULT_LANG: Lang = 'vi';

/** Tên mỗi ngôn ngữ, viết bằng chính ngôn ngữ đó (dùng cho nút chuyển ngôn ngữ). */
export const LANG_NAMES: Record<Lang, string> = { vi: 'VI', zh: '中文' };

const vi = { ...viCommon, ...viBom, ...viGantt };
export type MessageKey = keyof typeof vi;
const zh: Record<MessageKey, string> = { ...zhCommon, ...zhBom, ...zhGantt };

export const messages: Record<Lang, Record<MessageKey, string>> = { vi, zh };

export type Params = Record<string, string | number>;
export type Translate = (key: MessageKey, params?: Params) => string;

export const isLang = (v: unknown): v is Lang => LANGS.includes(v as Lang);

/** Lấy chuỗi theo ngôn ngữ, thay {tham_số}; thiếu bản dịch thì dùng tiếng Việt. */
export function translate(lang: Lang, key: MessageKey, params?: Params): string {
  const text = messages[lang][key] ?? messages[DEFAULT_LANG][key];
  if (text == null) return key;
  return params ? text.replace(/\{(\w+)\}/g, (m, k: string) => (params[k] != null ? String(params[k]) : m)) : text;
}
