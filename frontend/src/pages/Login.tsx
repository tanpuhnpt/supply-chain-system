import { useState } from 'react';
import { post } from '../api';
import type { FormEvent } from 'react';
import type { User } from '../types';
import { LanguageSwitcher, msg, useI18n, type UiText } from '../i18n';
import { Icon, type IconName } from '../icons';
import { ErrorMsg, Field, iconButtonClass, panelClass, useAction } from '../ui';

const MODULES: { icon: IconName; name: UiText; detail: UiText; color: string }[] = [
  { icon: 'purchase', name: msg('Mua hàng'), detail: msg('PO, BOM, tiến độ giao và thanh toán'), color: 'bg-teal-100 text-teal-800' },
  { icon: 'stock', name: msg('Kho'), detail: msg('Nhập, xuất, kiểm kê và nhãn QR'), color: 'bg-sky-100 text-sky-800' },
  { icon: 'document', name: msg('Chứng từ'), detail: msg('Phiếu nhập, phiếu xuất dạng PDF'), color: 'bg-orange-100 text-orange-800' },
];

export default function Login({ onLogin }: { onLogin: (user: User) => void }) {
  const { tx } = useI18n();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const { error, busy, run } = useAction();

  const toggleLabel = showPassword ? tx('Ẩn mật khẩu') : tx('Hiện mật khẩu');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      const r = await post<{ user: User }>('/auth/login', { username, password });
      onLogin(r.user);
    });
  };

  return (
    <div className="mx-auto grid min-h-dvh max-w-6xl grid-cols-[minmax(0,1fr)_minmax(0,26rem)] content-center items-center gap-[clamp(2rem,5vw,4rem)] px-4 py-10 phone:grid-cols-1 phone:gap-8">
      <div>
        <div className="flex items-center gap-3">
          <span className="inline-flex size-14 shrink-0 items-center justify-center rounded-3xl bg-linear-to-br from-teal-700 to-sky-700 text-2xl font-bold text-white shadow-card">
            T
          </span>
          <span className="leading-tight">
            <span className="block text-2xl font-bold tracking-[3px]">TRIHO</span>
            <span className="block text-mute">Supply Chain</span>
          </span>
          {/* Chọn ngôn ngữ ngay từ màn đăng nhập */}
          <span className="ml-auto hidden phone:inline">
            <LanguageSwitcher />
          </span>
        </div>
        <p className="mt-6 max-w-lg text-[clamp(1.75rem,3.5vw,2.25rem)] leading-tight font-bold tracking-tight phone:hidden">
          {tx('Mua hàng, kho và chứng từ ở cùng một nơi')}
        </p>
        <ul className="mt-8 flex max-w-lg flex-col gap-3 phone:hidden">
          {MODULES.map((m) => (
            <li key={m.name} className={panelClass + ' flex items-center gap-4 p-4'}>
              <span className={'inline-flex size-12 shrink-0 items-center justify-center rounded-2xl ' + m.color}>
                <Icon name={m.icon} size={22} />
              </span>
              <span>
                <span className="block font-semibold">{tx(m.name)}</span>
                <span className="block text-[13px] text-mute">{tx(m.detail)}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
      <main>
        <form className={panelClass + ' mx-auto w-full max-w-104 p-7 phone:p-5'} onSubmit={submit}>
          <div className="flex items-start justify-between gap-3">
            <h1>{tx('Đăng nhập')}</h1>
            <span className="phone:hidden">
              <LanguageSwitcher />
            </span>
          </div>
          <p className="mt-1 mb-3 text-[13px] text-mute">{tx('Dùng tài khoản do quản trị viên cấp.')}</p>
          <Field label={tx('Tài khoản')}>
            <input
              name="username"
              autoComplete="username"
              className="min-h-12"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoFocus
            />
          </Field>
          {/* Nút xem mật khẩu nằm ngoài <label> của ô nhập, đặt đè lên đầu phải của ô */}
          <div className="relative">
            <Field label={tx('Mật khẩu')}>
              {/* Lúc đang hiện, điện thoại không được tự viết hoa hay sửa chính tả. Ẩn nút xem sẵn có của Edge. */}
              <input
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="min-h-12 pr-13 [&::-ms-reveal]:hidden"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
            <span className="absolute right-1 bottom-0 flex h-12 items-center">
              <button
                type="button"
                className={iconButtonClass}
                aria-label={toggleLabel}
                title={toggleLabel}
                onClick={() => setShowPassword((v) => !v)}
              >
                <Icon name={showPassword ? 'eyeOff' : 'eye'} size={18} />
              </button>
            </span>
          </div>
          <ErrorMsg error={error} />
          <button type="submit" className="mt-3 min-h-12 w-full" disabled={busy || !username.trim() || !password}>
            {tx('Đăng nhập')}
          </button>
        </form>
      </main>
    </div>
  );
}
