/* Bộ biểu tượng nét của giao diện chung (khu vẽ BOM có bộ riêng ở pages/bom/icons.tsx). */
import type { ReactNode, SVGProps } from 'react';

const PATHS = {
  purchase: (
    <>
      <path d="M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
      <rect x="8" y="3" width="8" height="4" rx="1" />
      <path d="M8 12h8M8 16h5" />
    </>
  ),
  stock: (
    <>
      <path d="M21 8 12 3 3 8v8l9 5 9-5Z" />
      <path d="m3.5 8.3 8.5 4.8 8.5-4.8M12 13.1V21" />
    </>
  ),
  document: (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z" />
      <path d="M14 3v5h5M9 13h6M9 17h6" />
    </>
  ),
  admin: (
    <>
      <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="10" cy="17" r="2" />
    </>
  ),
  bell: (
    <>
      <path d="M6 10a6 6 0 0 1 12 0c0 4.5 1.5 6 2 6.5H4c.5-.5 2-2 2-6.5Z" />
      <path d="M10 20a2.2 2.2 0 0 0 4 0" />
    </>
  ),
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5M12 8h.01" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-4.2-4.2" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  scan: <path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M7 12h10" />,
  back: <path d="M19 12H5m6-6-6 6 6 6" />,
  down: <path d="m6 9 6 6 6-6" />,
  next: <path d="m9 6 6 6-6 6" />,
  chat: (
    <path d="M5 5h14a1.5 1.5 0 0 1 1.500 1.5v9A1.5 1.5 0 0 1 19 17H10l-5 4v-4a1.500 1.500 0 0 1-1.500-1.500v-9A1.500 1.500 0 0 1 5 5Z" />
  ),
  star: <path d="m12 3.500 2.600 5.300 5.900.900-4.250 4.100 1 5.800L12 16.900l-5.250 2.700 1-5.800L3.500 9.700l5.900-.900Z" />,
  alert: (
    <>
      <path d="M10.300 4.300 2.800 17.500A2 2 0 0 0 4.500 20.500h15a2 2 0 0 0 1.700-3L13.700 4.300a2 2 0 0 0-3.400 0Z" />
      <path d="M12 9.500v4M12 17h.010" />
    </>
  ),
  check: <path d="m5 12.500 4.500 4.500L19 7.500" />,
  edit: (
    <>
      <path d="M4 20h4L19 9a2.100 2.100 0 0 0-3-3L5 17Z" />
      <path d="m14 8 3 3" />
    </>
  ),
  eye: (
    <>
      <path d="M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12Z" />
      <circle cx="12" cy="12" r="2.800" />
    </>
  ),
  eyeOff: (
    <>
      <path d="M9.9 5.7a10 10 0 0 1 2.1-.2c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-2.3 3.1M6.3 7.2A16 16 0 0 0 2.5 12s3.500 6.500 9.500 6.500a9.500 9.500 0 0 0 4.200-1" />
      <path d="M10 10a2.800 2.800 0 0 0 4 4M4 4l16 16" />
    </>
  ),
  upload: <path d="M12 15V4M7.500 8.500 12 4l4.500 4.500M5 20h14" />,
  download: <path d="M12 4v11m-4.500-4.500L12 15l4.500-4.500M5 20h14" />,
  imageUpload: (
    <>
      <path d="M12 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-6" />
      <path d="m4 17 4.500-4.500L14 18m-2-2 2.500-2.500L19 18" />
      <path d="M18 9V3m-2.500 2.500L18 3l2.500 2.500" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8" r="3.500" />
      <path d="M3 20c.500-3.500 3-5.500 6-5.500s5.500 2 6 5.500M16 4.800a3.500 3.500 0 0 1 0 6.400M18 14.800c1.700.800 2.700 2.600 3 5.200" />
    </>
  ),
  money: (
    <>
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <circle cx="12" cy="12" r="2.600" />
      <path d="M6.500 12h.010M17.500 12h.010" />
    </>
  ),
  truck: (
    <>
      <path d="M3 6.500h11v10H3ZM14 10h4l3 3.200v3.300h-7" />
      <circle cx="7.500" cy="17.500" r="1.800" />
      <circle cx="17" cy="17.500" r="1.800" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.500" />
      <path d="M12 7.500V12l3 2" />
    </>
  ),
  layers: <path d="m12 4 9 4.500-9 4.500-9-4.500ZM3 12.500 12 17l9-4.500M3 16.500 12 21l9-4.500" />,
  swap: <path d="M7 4 3.500 7.500 7 11M3.500 7.500H17M17 13l3.500 3.500L17 20m3.500-3.500H7" />,
  printer: (
    <>
      <path d="M7 9V4h10v5M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2" />
      <path d="M7 14h10v6H7Z" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10.500" width="14" height="9.500" rx="2" />
      <path d="M8 10.500V8a4 4 0 0 1 8 0v2.500" />
    </>
  ),
  key: (
    <>
      <circle cx="8" cy="15" r="4" />
      <path d="m11 12 8.500-8.500M16 7l3 3" />
    </>
  ),
  logout: <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l-4-4 4-4M6 12h10" />,
  unlock: (
    <>
      <rect x="5" y="10.500" width="14" height="9.500" rx="2" />
      <path d="M8 10.500V8a4 4 0 0 1 7.700-1.500" />
    </>
  ),
  list: <path d="M9 6h11M9 12h11M9 18h11M4.500 6h.010M4.500 12h.010M4.500 18h.010" />,
  gantt: <path d="M4 4v16h16M8 8h6M10 12h7M7 16h5" />,
  sheet: (
    <>
      <rect x="3.500" y="4.500" width="17" height="15" rx="2" />
      <path d="M3.500 9.500h17M3.500 14.500h17M9.500 4.500v15" />
    </>
  ),
  cart: (
    <>
      <path d="M3 4h2.500l2.200 10.500h10L20 7.500H6.300" />
      <circle cx="9" cy="19" r="1.400" />
      <circle cx="17" cy="19" r="1.400" />
    </>
  ),
  calendar: (
    <>
      <rect x="4" y="5.500" width="16" height="14.500" rx="2" />
      <path d="M4 10h16M8.500 3.500v4M15.500 3.500v4" />
    </>
  ),
  seal: (
    <>
      <circle cx="12" cy="12" r="8.500" />
      <path d="m8.500 12.200 2.400 2.400 4.600-5" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

/** Biểu tượng chỉ để trang trí: nút chỉ có biểu tượng phải tự đặt `aria-label`. */
export function Icon({ name, size = 16, filled, ...p }: { name: IconName; size?: number; filled?: boolean } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...p}
      className={'shrink-0 ' + (p.className ?? '')}
    >
      {PATHS[name]}
    </svg>
  );
}
