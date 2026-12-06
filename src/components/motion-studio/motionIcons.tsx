export function SelectIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M3.5 2.5L12.5 8.5L8.2 9.4L6.1 13.5L3.5 2.5Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function PenIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M8 2.25L12.5 8.25L10.25 13.25H5.75L3.5 8.25L8 2.25Z"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinejoin="round"
      />
      <circle cx="8" cy="8.25" r="1.25" fill="currentColor" />
      <path d="M8 2.25V7" stroke="currentColor" strokeWidth="1.35" />
    </svg>
  );
}

export function RectIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2.5" y="3.5" width="11" height="9" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

export function EllipseIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <ellipse cx="8" cy="8" rx="5.5" ry="4.75" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

export function TextIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M3.25 4V3H12.75V4M8 3V13M6 13H10" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

export function ImageIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2.25" y="3" width="11.5" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.35" />
      <circle cx="5.75" cy="6.25" r="1.1" fill="currentColor" />
      <path d="M3 11.25L6.5 8L9 10.25L10.75 8.75L13 11.25" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function CompIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2.25" y="2.75" width="8.5" height="7.5" rx="1.25" stroke="currentColor" strokeWidth="1.35" />
      <path d="M5.25 12.75H12.5A1.25 1.25 0 0 0 13.75 11.5V6.25" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
    </svg>
  );
}

export function PlayIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M4.5 3L13 8L4.5 13V3Z" fill="currentColor" />
    </svg>
  );
}

export function PauseIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="3.75" y="3" width="3" height="10" rx="0.75" fill="currentColor" />
      <rect x="9.25" y="3" width="3" height="10" rx="0.75" fill="currentColor" />
    </svg>
  );
}

export function LoopIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M11.5 3.25L13.5 5.25L11.5 7.25M3 8V6.75A1.5 1.5 0 0 1 4.5 5.25H13.25M4.5 12.75L2.5 10.75L4.5 8.75M13 8V9.25A1.5 1.5 0 0 1 11.5 10.75H2.75"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function KeyframeDiamond({ filled }: { filled: boolean }) {
  return (
    <svg width="12" height="12" viewBox="0 0 14 14" fill="none" aria-hidden="true">
      <path
        d="M7 1.75L12.25 7L7 12.25L1.75 7L7 1.75Z"
        fill={filled ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ChevronIcon({ expanded }: { expanded: boolean }) {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={expanded ? "rotate-90" : ""}
    >
      <path d="M6 4L10 8L6 12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function UndoIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M5.5 4L2.5 7L5.5 10M3 7H9.5A3.5 3.5 0 1 1 9.5 14H7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function RedoIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M10.5 4L13.5 7L10.5 10M13 7H6.5A3.5 3.5 0 1 0 6.5 14H9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ArrowUpIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 12.5V3.5M4.5 7L8 3.5L11.5 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ArrowDownIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 3.5V12.5M4.5 9L8 12.5L11.5 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function HandIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M5.5 8.5V4.25a.75.75 0 0 1 1.5 0V7m0-3.25V3a.75.75 0 0 1 1.5 0v4m0-3.25a.75.75 0 0 1 1.5 0v3.5m0-2a.75.75 0 0 1 1.5 0v4.25a4 4 0 0 1-4 4H7a3.75 3.75 0 0 1-3.35-2.07L2.5 9.25a.85.85 0 0 1 1.44-.9L5.5 10"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function GripIcon() {
  return (
    <svg width="11" height="12" viewBox="0 0 12 14" fill="none" aria-hidden="true">
      <circle cx="4" cy="3.5" r="1" fill="currentColor" />
      <circle cx="8" cy="3.5" r="1" fill="currentColor" />
      <circle cx="4" cy="7" r="1" fill="currentColor" />
      <circle cx="8" cy="7" r="1" fill="currentColor" />
      <circle cx="4" cy="10.5" r="1" fill="currentColor" />
      <circle cx="8" cy="10.5" r="1" fill="currentColor" />
    </svg>
  );
}

export function MagnetIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M4 3V8A4 4 0 0 0 12 8V3M4 5.5H6.5M9.5 5.5H12"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
