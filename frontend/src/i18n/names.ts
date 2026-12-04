/* Tên song ngữ của DỮ LIỆU (nhóm vật tư, cột thông tin…): người dùng nhập cả hai thứ tiếng, khác với chuỗi giao diện. */
import { DEFAULT_LANG, type Lang } from './messages';

export interface LocalizedName {
  vi: string;
  zh: string;
}

/** Chọn tên theo ngôn ngữ hiện tại; thiếu thì lấy tên còn lại. */
export function pickName(lang: Lang, names: LocalizedName | null | undefined): string {
  if (!names) return '';
  return names[lang] || names[DEFAULT_LANG] || names.zh || '';
}

/** "Tiếng Việt<sep>中文"; thiếu một bản hoặc hai bản giống nhau thì chỉ ghi một lần. */
export function bothNames(names: LocalizedName | null | undefined, sep: string): string {
  if (!names) return '';
  const vi = String(names.vi || '').trim();
  const zh = String(names.zh || '').trim();
  if (!vi || !zh || vi === zh) return vi || zh;
  return vi + sep + zh;
}
