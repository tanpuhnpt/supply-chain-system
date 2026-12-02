/* Menu người dùng trên thanh đầu trang: thông tin, đổi mật khẩu, đăng xuất. */
import { useState, type FormEvent } from 'react';
import { post, ROLE_LABEL } from './api';
import { LanguageSwitcher, msg, useI18n, type UiText } from './i18n';
import { Icon } from './icons';
import { Avatar, ErrorMsg, Field, Modal, ModalFooter, OkMsg, useAction, useDismiss } from './ui';
import type { User } from './types';

const itemClass = 'flex w-full justify-start gap-2.5 rounded-xl bg-transparent px-2.5 py-1.5 text-left font-normal text-ink hover:bg-soft';

function ChangePasswordModal({ onClose }: { onClose: () => void }) {
  const { tx } = useI18n();
  const [f, setF] = useState({ old_password: '', new_password: '', again: '' });
  const [done, setDone] = useState(false);
  const { error, busy, run } = useAction();
  const mismatch = !!f.again && f.again !== f.new_password;
  const ready = !!f.old_password && f.new_password.length >= 6 && f.again === f.new_password;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    void run(async () => {
      await post('/auth/change-password', { old_password: f.old_password, new_password: f.new_password });
      setDone(true);
    });
  };

  const input = (key: keyof typeof f, label: UiText, autoComplete: string, autoFocus = false) => (
    <Field label={tx(label)}>
      <input
        type="password"
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        value={f[key]}
        onChange={(e) => setF({ ...f, [key]: e.target.value })}
      />
    </Field>
  );

  return (
    <Modal title={tx('Đổi mật khẩu')} onClose={onClose}>
      {done ? (
        <OkMsg>{tx('Đã đổi mật khẩu. Các thiết bị khác đã bị đăng xuất.')}</OkMsg>
      ) : (
        <form onSubmit={submit}>
          {input('old_password', msg('Mật khẩu hiện tại'), 'current-password', true)}
          {input('new_password', msg('Mật khẩu mới (tối thiểu 6 ký tự)'), 'new-password')}
          {input('again', msg('Nhập lại mật khẩu mới'), 'new-password')}
          <ErrorMsg error={mismatch ? tx('Mật khẩu nhập lại không khớp') : error} />
          <ModalFooter>
            <button type="submit" disabled={busy || !ready}>
              {tx('Lưu')}
            </button>
          </ModalFooter>
        </form>
      )}
    </Modal>
  );
}

export default function UserMenu({ user, onLogout }: { user: User; onLogout: () => void }) {
  const { t, tx } = useI18n();
  const [open, setOpen] = useState(false);
  const [changing, setChanging] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));

  return (
    <div className="relative" ref={ref}>
      <button
        className="min-w-0 gap-2 bg-transparent px-1.5 text-ink hover:bg-soft"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={tx('Tài khoản {name}', { name: user.username })}
        onClick={() => setOpen(!open)}
      >
        <Avatar name={user.full_name} />
        <span className="max-w-40 truncate max-lg:hidden">{user.username}</span>
        <Icon name="down" size={14} className="text-mute" />
      </button>
      {open && (
        <div className="absolute top-12 right-0 z-40 w-64 rounded-2xl border border-line bg-white p-1.5 text-ink shadow-pop">
          <div className="mb-1 border-b border-line px-2.5 pt-1.5 pb-2.5">
            <div className="font-semibold wrap-break-word">{user.full_name}</div>
            <div className="text-xs text-mute">{tx(ROLE_LABEL[user.role])}</div>
          </div>
          {/* Điện thoại: chọn ngôn ngữ ở đây vì thanh đầu trang không đủ chỗ */}
          <div className="mb-1 hidden items-center justify-between gap-2 border-b border-line px-2.5 pb-2 text-[13px] phone:flex">
            <span>{t('common.language')}</span>
            <LanguageSwitcher />
          </div>
          <button
            className={itemClass}
            onClick={() => {
              setOpen(false);
              setChanging(true);
            }}
          >
            <Icon name="key" />
            {tx('Đổi mật khẩu')}
          </button>
          <button className={itemClass} onClick={onLogout}>
            <Icon name="logout" />
            {tx('Đăng xuất')}
          </button>
        </div>
      )}
      {changing && <ChangePasswordModal onClose={() => setChanging(false)} />}
    </div>
  );
}
