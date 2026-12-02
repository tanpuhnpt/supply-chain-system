import type { ReactNode, SVGProps } from 'react';
const Svg = ({ children, ...props }: SVGProps<SVGSVGElement> & { children: ReactNode }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" {...props}>
    {children}
  </svg>
);

export const ZoomOutIcon = () => (
  <Svg>
    <circle cx="11" cy="11" r="7" />
    <path d="M8 11h6M20 20l-3.5-3.5" />
  </Svg>
);
export const ZoomInIcon = () => (
  <Svg>
    <circle cx="11" cy="11" r="7" />
    <path d="M11 8v6M8 11h6M20 20l-3.5-3.5" />
  </Svg>
);
export const FitIcon = () => (
  <Svg>
    <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
  </Svg>
);
export const RenumberIcon = () => (
  <Svg>
    <path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6" />
  </Svg>
);
export const GridIcon = () => (
  <Svg>
    <path d="M3 3h18v18H3zM9 3v18M15 3v18M3 9h18M3 15h18" />
  </Svg>
);
export const CameraIcon = () => (
  <Svg>
    <path d="M3 7h3l2-2h8l2 2h3v12H3z" />
    <circle cx="12" cy="13" r="3.5" />
  </Svg>
);
export const UploadIcon = () => (
  <Svg>
    <path d="M12 16V4M7 9l5-5 5 5M4 20h16" />
  </Svg>
);
export const DrawingIcon = () => (
  <Svg>
    <path d="M3 5h18v14H3zM3 16l5-5 5 5 3-3 5 5" />
    <circle cx="15.5" cy="9.5" r="1.5" />
  </Svg>
);
export const ListIcon = () => (
  <Svg strokeLinecap="round">
    <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />
  </Svg>
);
export const RotateIcon = () => (
  <Svg strokeLinejoin="round">
    <path d="M4 10h16v10H4zM8 6a7 7 0 0 1 10 0M18 2v4h-4" />
  </Svg>
);
export const CopyIcon = () => (
  <Svg>
    <rect x="9" y="9" width="12" height="12" rx="2" />
    <path d="M5 15V5a2 2 0 0 1 2-2h10" />
  </Svg>
);
export const LayerTopIcon = () => (
  <Svg>
    <path d="M5 4h14M12 20V9M7 13l5-5 5 5" />
  </Svg>
);
export const LayerUpIcon = () => (
  <Svg>
    <path d="M12 19V6M6 11l6-6 6 6" />
  </Svg>
);
export const LayerDownIcon = () => (
  <Svg>
    <path d="M12 5v13M6 13l6 6 6-6" />
  </Svg>
);
export const LayerBottomIcon = () => (
  <Svg>
    <path d="M5 20h14M12 4v11M7 11l5 5 5-5" />
  </Svg>
);
export const TrashIcon = (props: SVGProps<SVGSVGElement>) => (
  <Svg {...props}>
    <path d="M4 7h16M9 7V5h6v2M7 7l1 13h8l1-13" />
  </Svg>
);
export const CloseIcon = () => (
  <Svg width="18" height="18">
    <path d="M6 6l12 12M18 6L6 18" />
  </Svg>
);
export const GripIcon = () => (
  <Svg width="14" height="14" strokeWidth="3" strokeLinecap="round">
    <path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" />
  </Svg>
);
export const CaretIcon = () => (
  <Svg className="caret" strokeWidth="2.5">
    <path d="M6 9l6 6 6-6" />
  </Svg>
);
export const SettingsIcon = () => (
  <Svg width="18" height="18">
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1V21a2 2 0 1 1-4 0v-.1A1.6 1.6 0 0 0 7.5 19.4l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.6 1.6 0 0 0 3 15a2 2 0 1 1 0-4 1.6 1.6 0 0 0 1.6-2.7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.6 1.6 0 0 0 11 3a2 2 0 1 1 4 0 1.6 1.6 0 0 0 2.6 1.6l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.6 1.6 0 0 0 21 11a2 2 0 1 1 0 4z" />
  </Svg>
);
