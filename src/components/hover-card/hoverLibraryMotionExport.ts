import {
  HOVER_LIBRARY_ANIMEJS_FACTORY,
  HOVER_LIBRARY_ANIMEJS_HEADER,
  HOVER_LIBRARY_MOTION_FACTORY,
  HOVER_LIBRARY_MOTION_HEADER,
  HOVER_LIBRARY_SHARED_TYPES_AND_HELPERS,
} from "./hoverLibraryMotionRuntimeTemplates";

export type HoverLibraryMotionTarget = "animejs" | "motion";

export interface HoverLibraryMotionFrame {
  /** Normalized playhead time in [0, 1]. */
  at: number;
  /** Card width in pixels. */
  width: number;
  /** Card height in pixels. */
  height: number;
  /** Description opacity in [0, 1]. */
  opacity: number;
  /** Description vertical translate offset in pixels. */
  offsetY: number;
  /** Fraction of the description's current natural wrapped height in [0, 1]. */
  heightFraction: number;
  /** Top margin gap in pixels between image and description. */
  gap: number;
}

export interface HoverLibraryMotionTimelineInput {
  /** Total timeline duration in milliseconds. */
  durationMs: number;
  /** Sorted normalized timeline frames; each supplied frame is preserved exactly and interpolated linearly between samples. */
  frames: readonly HoverLibraryMotionFrame[];
  /** Optional normalized playhead time in [0, 1] when description reveal begins. */
  revealStart?: number;
}

export interface NormalizedHoverLibraryMotionInput {
  durationMs: number;
  frames: HoverLibraryMotionFrame[];
  revealStart?: number;
}

export interface HoverLibraryMotionExportMeta {
  library: HoverLibraryMotionTarget;
  label: string;
  filename: string;
  language: "ts";
  packageName: string;
  importPath: string;
  supportedVersion: string;
  description: string;
}

export interface HoverLibraryMotionExportFile extends HoverLibraryMotionExportMeta {
  content: string;
}

export const HOVER_LIBRARY_MOTION_META: Readonly<
  Record<HoverLibraryMotionTarget, HoverLibraryMotionExportMeta>
> = {
  animejs: {
    library: "animejs",
    label: "hoverCardMotion.ts (Anime.js)",
    filename: "hoverCardMotion.ts",
    language: "ts",
    packageName: "animejs",
    importPath: "animejs",
    supportedVersion: "^4.0.0 || ^5.0.0",
    description:
      "Standalone Anime.js v4+ motion module driving a timeline-owned progress value in milliseconds over exact sampled frames.",
  },
  motion: {
    library: "motion",
    label: "hoverCardMotion.ts (Motion)",
    filename: "hoverCardMotion.ts",
    language: "ts",
    packageName: "motion",
    importPath: "motion/react",
    supportedVersion: "^12.0.0 || ^15.0.0",
    description:
      "Standalone Motion for React motion module driving a motionValue via animate() in seconds over exact sampled frames.",
  },
} as const;

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function normalizeNumber(value: number, fallback = 0): number {
  if (!Number.isFinite(value)) return fallback;
  return Object.is(value, -0) ? 0 : value;
}

function formatNumber(value: number): string {
  const safe = normalizeNumber(value, 0);
  return String(safe);
}

export function normalizeHoverLibraryMotionInput(
  input: HoverLibraryMotionTimelineInput,
): NormalizedHoverLibraryMotionInput {
  if (!Array.isArray(input.frames) || input.frames.length === 0) {
    throw new Error("HoverLibraryMotionTimelineInput.frames must contain at least one frame.");
  }

  const durationMs = Math.max(
    1,
    Math.round(normalizeNumber(input.durationMs, 650)),
  );

  const mapped: HoverLibraryMotionFrame[] = input.frames.map((frame) => ({
    at: normalizeNumber(clamp(frame.at, 0, 1, 0), 0),
    width: Math.max(0, normalizeNumber(frame.width, 0)),
    height: Math.max(0, normalizeNumber(frame.height, 0)),
    opacity: normalizeNumber(clamp(frame.opacity, 0, 1, 0), 0),
    offsetY: normalizeNumber(frame.offsetY, 0),
    heightFraction: normalizeNumber(clamp(frame.heightFraction, 0, 1, 0), 0),
    gap: Math.max(0, normalizeNumber(frame.gap, 0)),
  }));

  let isSorted = true;
  for (let i = 1; i < mapped.length; i += 1) {
    if (mapped[i].at < mapped[i - 1].at) {
      isSorted = false;
      break;
    }
  }
  if (!isSorted) {
    mapped.sort((a, b) => a.at - b.at);
  }

  const deduped: HoverLibraryMotionFrame[] = [];
  for (const frame of mapped) {
    const prev = deduped[deduped.length - 1];
    if (prev && prev.at === frame.at) {
      deduped[deduped.length - 1] = frame;
    } else {
      deduped.push(frame);
    }
  }

  const revealStart =
    input.revealStart !== undefined && Number.isFinite(input.revealStart)
      ? normalizeNumber(clamp(input.revealStart, 0, 1, 0), 0)
      : undefined;

  return {
    durationMs,
    frames: deduped,
    ...(revealStart !== undefined ? { revealStart } : {}),
  };
}

function formatFrameLine(frame: HoverLibraryMotionFrame): string {
  return `    { at: ${formatNumber(frame.at)}, width: ${formatNumber(frame.width)}, height: ${formatNumber(frame.height)}, opacity: ${formatNumber(frame.opacity)}, offsetY: ${formatNumber(frame.offsetY)}, heightFraction: ${formatNumber(frame.heightFraction)}, gap: ${formatNumber(frame.gap)} },`;
}

function formatDefaultConfigBlock(normalized: NormalizedHoverLibraryMotionInput): string {
  const lines = [
    "export const DEFAULT_HOVER_MOTION_CONFIG: HoverMotionConfig = {",
    `  durationMs: ${formatNumber(normalized.durationMs)},`,
  ];

  if (normalized.revealStart !== undefined) {
    lines.push(`  revealStart: ${formatNumber(normalized.revealStart)},`);
  }

  lines.push("  frames: [");
  for (const frame of normalized.frames) {
    lines.push(formatFrameLine(frame));
  }
  lines.push("  ],");
  lines.push("};");

  return lines.join("\n");
}

export function generateHoverLibraryMotionSource(
  library: HoverLibraryMotionTarget,
  input: HoverLibraryMotionTimelineInput,
): string {
  const normalized = normalizeHoverLibraryMotionInput(input);
  const header =
    library === "animejs" ? HOVER_LIBRARY_ANIMEJS_HEADER : HOVER_LIBRARY_MOTION_HEADER;
  const factory =
    library === "animejs" ? HOVER_LIBRARY_ANIMEJS_FACTORY : HOVER_LIBRARY_MOTION_FACTORY;
  const configBlock = formatDefaultConfigBlock(normalized);

  return [
    header,
    "",
    HOVER_LIBRARY_SHARED_TYPES_AND_HELPERS,
    "",
    configBlock,
    "",
    factory,
    "",
  ].join("\n");
}

export function exportHoverLibraryMotionFile(
  library: HoverLibraryMotionTarget,
  input: HoverLibraryMotionTimelineInput,
): HoverLibraryMotionExportFile {
  const meta = HOVER_LIBRARY_MOTION_META[library];
  return {
    ...meta,
    content: generateHoverLibraryMotionSource(library, input),
  };
}
