/** Small inline icons (stroke = currentColor). */
const base = {
  width: 16,
  height: 16,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

export const Logo = ({ size = 24 }: { size?: number }) => (
  <img src="/logo.svg" width={size} height={size} alt="" />
);
export const CheckIcon = () => (
  <svg {...base} aria-hidden="true">
    <path d="M20 6 9 17l-5-5" />
  </svg>
);
export const AlertIcon = () => (
  <svg {...base} aria-hidden="true">
    <circle cx="12" cy="12" r="10" />
    <path d="M12 8v4M12 16h.01" />
  </svg>
);
export const BellIcon = () => (
  <svg {...base} width={20} height={20} aria-hidden="true">
    <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0" />
  </svg>
);
export const SearchIcon = () => (
  <svg {...base} width={20} height={20} aria-hidden="true">
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-4-4" />
  </svg>
);
export const PauseIcon = () => (
  <svg {...base} aria-hidden="true">
    <path d="M10 15V9M14 15V9" />
    <circle cx="12" cy="12" r="10" />
  </svg>
);
export const RefreshIcon = ({ spinning = false }: { spinning?: boolean }) => (
  <svg {...base} className={spinning ? "spin" : undefined} aria-hidden="true">
    <path d="M21 12a9 9 0 1 1-2.64-6.36" />
    <path d="M21 3v6h-6" />
  </svg>
);
export const PlusIcon = () => (
  <svg {...base} aria-hidden="true">
    <path d="M12 5v14M5 12h14" />
  </svg>
);
export const DownloadIcon = () => (
  <svg {...base} aria-hidden="true">
    <path d="M12 3v12M7 10l5 5 5-5M4 21h16" />
  </svg>
);
export const BackIcon = () => (
  <svg {...base} aria-hidden="true">
    <path d="m15 18-6-6 6-6" />
  </svg>
);
export const PlugIcon = () => (
  <svg {...base} aria-hidden="true">
    <path d="M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0zM12 18v4" />
  </svg>
);
