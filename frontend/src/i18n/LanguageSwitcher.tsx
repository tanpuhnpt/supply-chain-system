import { useI18n } from './I18nProvider';
import { LANGS, LANG_NAMES } from './messages';
import { segmentClass, segmentGroupClass } from '../ui';

/** Nút chuyển ngôn ngữ dùng chung (đặt ở thanh đầu trang). */
export function LanguageSwitcher() {
  const { lang, setLang, t } = useI18n();
  return (
    <div className={segmentGroupClass} role="group" aria-label={t('common.language')} title={t('common.language')}>
      {LANGS.map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={lang === l}
          onClick={() => setLang(l)}
          className={segmentClass(lang === l) + ' px-2.5! text-xs! touch:min-h-11 touch:min-w-11 touch:px-2!'}
        >
          {LANG_NAMES[l]}
        </button>
      ))}
    </div>
  );
}
