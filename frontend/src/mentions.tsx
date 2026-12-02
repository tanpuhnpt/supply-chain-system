/* Nhắc tên "@tên_đăng_nhập": ô nhập có gợi ý và cách hiển thị. Cách nhận diện phải khớp backend/src/mentions.ts. */
import { useRef, useState, type KeyboardEvent } from 'react';
import { useI18n } from './i18n';

/** Người mua hàng được phân công PO. */
export interface Mentionable {
  id: number;
  username: string;
  full_name: string;
}

/** Chữ Latin, số, gạch dưới đứng sát tên thì không tính (email, tên dài hơn). Chữ Hán viết liền vẫn được. */
const WORD = /[\p{Script=Latin}\p{N}_]/u;
/** Chuỗi đang gõ ngay trước con trỏ: "@abc". */
const TYPING = /(?<![\p{Script=Latin}\p{N}_])@([^\s@]{0,40})$/u;

/** So khớp không phân biệt hoa thường và dấu tiếng Việt. */
const plain = (v: string) => v.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();

/** Nội dung bình luận, tô nổi những tên được nhắc. */
export function MentionText({ text, people }: { text: string; people: Mentionable[] }) {
  const byLength = [...people].sort((a, b) => b.username.length - a.username.length);
  const parts = [];
  let done = 0;
  for (let at = text.indexOf('@'); at >= 0; at = text.indexOf('@', at + 1)) {
    if (at < done || WORD.test(text.charAt(at - 1))) continue;
    const user = byLength.find((u) => {
      const end = at + 1 + u.username.length;
      return text.slice(at + 1, end).toLowerCase() === u.username.toLowerCase() && !WORD.test(text.charAt(end));
    });
    if (!user) continue;
    const end = at + 1 + user.username.length;
    parts.push(
      text.slice(done, at),
      <strong key={at} className="text-brand" title={user.full_name}>
        {text.slice(at, end)}
      </strong>,
    );
    done = end;
  }
  parts.push(text.slice(done));
  return <>{parts}</>;
}

/** Ô nhập nhiều dòng; gõ "@" để chọn người cần nhắc (↑ ↓ chọn, Enter/Tab chèn, Esc đóng).
 *  Khi không có danh sách gợi ý: Enter gửi (`onSubmit`), Shift+Enter xuống dòng. */
export function MentionInput({
  value,
  onChange,
  onSubmit,
  people,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  people: Mentionable[];
  placeholder?: string;
}) {
  const { tx } = useI18n();
  const ref = useRef<HTMLTextAreaElement>(null);
  const [caret, setCaret] = useState(0);
  const [active, setActive] = useState(0);
  const [closed, setClosed] = useState(false);

  const typing = TYPING.exec(value.slice(0, caret));
  const query = typing ? plain(typing[1]) : '';
  const options =
    typing && !closed ? people.filter((p) => plain(p.username).includes(query) || plain(p.full_name).includes(query)).slice(0, 8) : [];
  const current = Math.min(active, options.length - 1);
  const nobody = !!typing && !closed && !people.length; // báo rõ thay vì không hiện gì

  const pick = (p: Mentionable) => {
    if (!typing) return;
    const inserted = '@' + p.username + ' ';
    const next = value.slice(0, typing.index) + inserted + value.slice(caret);
    const position = typing.index + inserted.length;
    onChange(next);
    setCaret(position);
    // Đặt lại con trỏ sau khi React cập nhật nội dung ô nhập
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.setSelectionRange(position, position);
    });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return; // đang gõ bằng bộ gõ (tiếng Trung…): Enter là chọn chữ
    if (e.key === 'Escape' && (options.length || nobody)) setClosed(true);
    else if (!options.length) {
      // không có gợi ý (kể cả khi chỉ có dòng thông báo)
      if (e.key !== 'Enter' || e.shiftKey) return;
      onSubmit();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      setActive((current + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
    } else if (e.key === 'Enter' || e.key === 'Tab') pick(options[current]);
    else return;
    e.preventDefault();
  };

  return (
    <div className="relative">
      <textarea
        ref={ref}
        rows={3}
        className="w-full"
        value={value}
        placeholder={placeholder}
        onChange={(e) => {
          onChange(e.target.value);
          setCaret(e.target.selectionStart);
          setActive(0);
          setClosed(false);
        }}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
        onKeyDown={onKeyDown}
        onBlur={() => setClosed(true)}
        onFocus={() => setClosed(false)}
      />
      {options.length > 0 && (
        <ul
          role="listbox"
          className="absolute bottom-full left-0 z-20 mb-1 max-h-56 w-72 max-w-full overflow-auto rounded-2xl border border-line bg-white p-1.5 shadow-pop"
        >
          {options.map((p, i) => (
            <li
              key={p.id}
              role="option"
              aria-selected={i === current}
              className={'cursor-pointer rounded-xl px-2.5 py-1.5 ' + (i === current ? 'bg-soft' : '')}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(p);
              }}
            >
              {p.full_name} <span className="text-mute text-xs">@{p.username}</span>
            </li>
          ))}
        </ul>
      )}
      {nobody && (
        <div
          role="status"
          className="absolute bottom-full left-0 z-20 mb-1 w-72 max-w-full rounded-2xl border border-line bg-white px-3 py-2 text-xs text-mute shadow-pop"
        >
          {tx('Không có người dùng nào khác được phân công PO này')}
        </div>
      )}
    </div>
  );
}
