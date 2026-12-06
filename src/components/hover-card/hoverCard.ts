import { DEFAULT_HOVER_MOTION_CONFIG, type HoverMotionConfig, type HoverMotionSize } from "./hoverMotion";

export type HoverCardSize = HoverMotionSize;

export interface HoverCardGrowthCheckpoint extends HoverCardSize {
  /** Normalized playhead time in (0, 1) where the card reaches the middle checkpoint. */
  at: number;
}

export interface HoverCardGrowth {
  start: HoverCardSize;
  checkpoint: HoverCardGrowthCheckpoint;
  end: HoverCardSize;
  /** Built-in GSAP ease string for start -> checkpoint. */
  easeIn: string;
  /** Built-in GSAP ease string for checkpoint -> end. */
  easeOut: string;
}

export interface HoverCardReveal {
  /** Normalized playhead time in [0, 1) when description reveal starts. */
  start: number;
  /** Normalized playhead time in (0, 1] when description reveal finishes. */
  end: number;
  /** Built-in GSAP ease string for description reveal. */
  ease: string;
  /** Vertical slide-in offset in pixels at reveal start. */
  offsetY: number;
}

export interface HoverCardContainerStyle {
  /** Inner card padding in pixels. */
  padding: number;
  /** Gap in pixels between image and description once revealed. */
  gap: number;
  /** Card corner radius in pixels. */
  borderRadius: number;
}

export interface HoverCardContent {
  imageSrc: string;
  imageAlt: string;
  description: string;
}

export interface HoverCardDocument {
  content: HoverCardContent;
  style: HoverCardContainerStyle;
  /** Total timeline duration in milliseconds. */
  durationMs: number;
  growth: HoverCardGrowth;
  reveal: HoverCardReveal;
}

export interface HoverCardEaseOption {
  value: string;
  label: string;
}

export const HOVER_CARD_LIMITS = {
  durationMs: { min: 150, max: 5000, step: 10 },
  width: { min: 120, max: 720, step: 2 },
  height: { min: 120, max: 720, step: 2 },
  checkpointAt: { min: 0.05, max: 0.95, step: 0.01 },
  revealStart: { min: 0, max: 0.95, step: 0.01 },
  revealEnd: { min: 0.05, max: 1, step: 0.01 },
  revealMinSpan: 0.05,
  padding: { min: 0, max: 48, step: 1 },
  gap: { min: 0, max: 40, step: 1 },
  borderRadius: { min: 0, max: 48, step: 1 },
  offsetY: { min: 0, max: 48, step: 1 },
} as const;

export const HOVER_CARD_EASE_OPTIONS: readonly HoverCardEaseOption[] = [
  { value: "none", label: "Linear (none)" },
  { value: "power1.out", label: "Power1 Out" },
  { value: "power2.out", label: "Power2 Out" },
  { value: "power2.inOut", label: "Power2 InOut" },
  { value: "power3.out", label: "Power3 Out" },
  { value: "power3.inOut", label: "Power3 InOut" },
  { value: "power4.out", label: "Power4 Out" },
  { value: "expo.out", label: "Expo Out" },
  { value: "circ.out", label: "Circ Out" },
  { value: "back.out(1.4)", label: "Back Out" },
] as const;

const DEFAULT_ARTWORK_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480">',
  "<defs>",
  '<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">',
  '<stop offset="0%" stop-color="#18181b"/>',
  '<stop offset="55%" stop-color="#312e81"/>',
  '<stop offset="100%" stop-color="#ec4899"/>',
  "</linearGradient>",
  '<radialGradient id="glow" cx="70%" cy="28%" r="55%">',
  '<stop offset="0%" stop-color="#f9a8d4" stop-opacity="0.72"/>',
  '<stop offset="100%" stop-color="#f9a8d4" stop-opacity="0"/>',
  "</radialGradient>",
  "</defs>",
  '<rect width="640" height="480" fill="url(#bg)"/>',
  '<rect width="640" height="480" fill="url(#glow)"/>',
  '<circle cx="452" cy="146" r="88" fill="#ffffff" fill-opacity="0.14"/>',
  '<path d="M0 356 C140 278 240 410 388 314 C484 252 562 270 640 232 L640 480 L0 480 Z" fill="#09090b" fill-opacity="0.48"/>',
  '<path d="M0 398 C164 344 278 446 438 366 C522 324 584 338 640 318 L640 480 L0 480 Z" fill="#09090b" fill-opacity="0.7"/>',
  "</svg>",
].join("");

export const DEFAULT_HOVER_CARD_IMAGE_SRC = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(DEFAULT_ARTWORK_SVG)}`;

export const DEFAULT_HOVER_CARD_DOCUMENT: HoverCardDocument = {
  content: {
    imageSrc: DEFAULT_HOVER_CARD_IMAGE_SRC,
    imageAlt: "Abstract twilight gradient landscape",
    description:
      "A two-stage hover card that expands through an editable midpoint before revealing its description on an independent timeline.",
  },
  style: {
    padding: 12,
    gap: DEFAULT_HOVER_MOTION_CONFIG.gap,
    borderRadius: 18,
  },
  durationMs: DEFAULT_HOVER_MOTION_CONFIG.durationMs,
  growth: {
    start: { ...DEFAULT_HOVER_MOTION_CONFIG.growth.start },
    checkpoint: { ...DEFAULT_HOVER_MOTION_CONFIG.growth.checkpoint },
    end: { ...DEFAULT_HOVER_MOTION_CONFIG.growth.end },
    easeIn: DEFAULT_HOVER_MOTION_CONFIG.growth.easeIn,
    easeOut: DEFAULT_HOVER_MOTION_CONFIG.growth.easeOut,
  },
  reveal: {
    ...DEFAULT_HOVER_MOTION_CONFIG.reveal,
  },
};

const SAFE_IMAGE_URL_PREFIXES = ["https://", "http://", "/", "./", "../", "data:image/"] as const;

export function clampNumber(value: number, min: number, max: number, fallback = min): number {
  if (!Number.isFinite(value)) return Math.min(max, Math.max(min, fallback));
  return Math.min(max, Math.max(min, value));
}

export function sanitizeImageUrl(url: string, fallback = DEFAULT_HOVER_CARD_IMAGE_SRC): string {
  const trimmed = url.trim();
  if (!trimmed) return fallback;
  const lower = trimmed.toLowerCase();
  const isAllowed = SAFE_IMAGE_URL_PREFIXES.some((prefix) => lower.startsWith(prefix));
  if (!isAllowed) return fallback;
  return trimmed;
}

export function normalizeHoverCardSize(
  size: Partial<HoverCardSize> | undefined,
  fallback: HoverCardSize,
): HoverCardSize {
  return {
    width: Math.round(
      clampNumber(
        size?.width ?? fallback.width,
        HOVER_CARD_LIMITS.width.min,
        HOVER_CARD_LIMITS.width.max,
        fallback.width,
      ),
    ),
    height: Math.round(
      clampNumber(
        size?.height ?? fallback.height,
        HOVER_CARD_LIMITS.height.min,
        HOVER_CARD_LIMITS.height.max,
        fallback.height,
      ),
    ),
  };
}

export interface HoverCardTimingInput {
  durationMs?: number;
  checkpointAt?: number;
  revealStart?: number;
  revealEnd?: number;
}

export interface NormalizedHoverCardTiming {
  durationMs: number;
  checkpointAt: number;
  revealStart: number;
  revealEnd: number;
}

export function normalizeHoverCardTiming(input: HoverCardTimingInput): NormalizedHoverCardTiming {
  const durationMs = Math.round(
    clampNumber(
      input.durationMs ?? DEFAULT_HOVER_CARD_DOCUMENT.durationMs,
      HOVER_CARD_LIMITS.durationMs.min,
      HOVER_CARD_LIMITS.durationMs.max,
      DEFAULT_HOVER_CARD_DOCUMENT.durationMs,
    ),
  );

  const checkpointAt = +clampNumber(
    input.checkpointAt ?? DEFAULT_HOVER_CARD_DOCUMENT.growth.checkpoint.at,
    HOVER_CARD_LIMITS.checkpointAt.min,
    HOVER_CARD_LIMITS.checkpointAt.max,
    DEFAULT_HOVER_CARD_DOCUMENT.growth.checkpoint.at,
  ).toFixed(3);

  const revealStart = +clampNumber(
    input.revealStart ?? DEFAULT_HOVER_CARD_DOCUMENT.reveal.start,
    HOVER_CARD_LIMITS.revealStart.min,
    HOVER_CARD_LIMITS.revealStart.max,
    DEFAULT_HOVER_CARD_DOCUMENT.reveal.start,
  ).toFixed(3);

  const minRevealEnd = Math.min(1, +(revealStart + HOVER_CARD_LIMITS.revealMinSpan).toFixed(3));
  const revealEnd = +clampNumber(
    input.revealEnd ?? DEFAULT_HOVER_CARD_DOCUMENT.reveal.end,
    minRevealEnd,
    HOVER_CARD_LIMITS.revealEnd.max,
    Math.max(minRevealEnd, DEFAULT_HOVER_CARD_DOCUMENT.reveal.end),
  ).toFixed(3);

  return {
    durationMs,
    checkpointAt,
    revealStart,
    revealEnd,
  };
}

export function normalizeHoverCardStyle(
  style: Partial<HoverCardContainerStyle> | undefined,
): HoverCardContainerStyle {
  return {
    padding: Math.round(
      clampNumber(
        style?.padding ?? DEFAULT_HOVER_CARD_DOCUMENT.style.padding,
        HOVER_CARD_LIMITS.padding.min,
        HOVER_CARD_LIMITS.padding.max,
        DEFAULT_HOVER_CARD_DOCUMENT.style.padding,
      ),
    ),
    gap: Math.round(
      clampNumber(
        style?.gap ?? DEFAULT_HOVER_CARD_DOCUMENT.style.gap,
        HOVER_CARD_LIMITS.gap.min,
        HOVER_CARD_LIMITS.gap.max,
        DEFAULT_HOVER_CARD_DOCUMENT.style.gap,
      ),
    ),
    borderRadius: Math.round(
      clampNumber(
        style?.borderRadius ?? DEFAULT_HOVER_CARD_DOCUMENT.style.borderRadius,
        HOVER_CARD_LIMITS.borderRadius.min,
        HOVER_CARD_LIMITS.borderRadius.max,
        DEFAULT_HOVER_CARD_DOCUMENT.style.borderRadius,
      ),
    ),
  };
}

function normalizeEaseString(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim() ?? "";
  return trimmed.length > 0 ? trimmed : fallback;
}

export function normalizeHoverCardDocument(
  doc: Partial<HoverCardDocument> | HoverCardDocument,
): HoverCardDocument {
  const timing = normalizeHoverCardTiming({
    durationMs: doc.durationMs,
    checkpointAt: doc.growth?.checkpoint?.at,
    revealStart: doc.reveal?.start,
    revealEnd: doc.reveal?.end,
  });

  const style = normalizeHoverCardStyle(doc.style);
  const start = normalizeHoverCardSize(doc.growth?.start, DEFAULT_HOVER_CARD_DOCUMENT.growth.start);
  const checkpointSize = normalizeHoverCardSize(
    doc.growth?.checkpoint,
    DEFAULT_HOVER_CARD_DOCUMENT.growth.checkpoint,
  );
  const end = normalizeHoverCardSize(doc.growth?.end, DEFAULT_HOVER_CARD_DOCUMENT.growth.end);

  return {
    content: {
      imageSrc: sanitizeImageUrl(
        doc.content?.imageSrc ?? DEFAULT_HOVER_CARD_DOCUMENT.content.imageSrc,
        DEFAULT_HOVER_CARD_IMAGE_SRC,
      ),
      imageAlt: doc.content?.imageAlt ?? DEFAULT_HOVER_CARD_DOCUMENT.content.imageAlt,
      description: doc.content?.description ?? DEFAULT_HOVER_CARD_DOCUMENT.content.description,
    },
    style,
    durationMs: timing.durationMs,
    growth: {
      start,
      checkpoint: {
        ...checkpointSize,
        at: timing.checkpointAt,
      },
      end,
      easeIn: normalizeEaseString(doc.growth?.easeIn, DEFAULT_HOVER_CARD_DOCUMENT.growth.easeIn),
      easeOut: normalizeEaseString(doc.growth?.easeOut, DEFAULT_HOVER_CARD_DOCUMENT.growth.easeOut),
    },
    reveal: {
      start: timing.revealStart,
      end: timing.revealEnd,
      ease: normalizeEaseString(doc.reveal?.ease, DEFAULT_HOVER_CARD_DOCUMENT.reveal.ease),
      offsetY: Math.round(
        clampNumber(
          doc.reveal?.offsetY ?? DEFAULT_HOVER_CARD_DOCUMENT.reveal.offsetY,
          HOVER_CARD_LIMITS.offsetY.min,
          HOVER_CARD_LIMITS.offsetY.max,
          DEFAULT_HOVER_CARD_DOCUMENT.reveal.offsetY,
        ),
      ),
    },
  };
}

export function toHoverMotionConfig(doc: HoverCardDocument): HoverMotionConfig {
  const normalized = normalizeHoverCardDocument(doc);
  return {
    durationMs: normalized.durationMs,
    gap: normalized.style.gap,
    growth: {
      start: { ...normalized.growth.start },
      checkpoint: { ...normalized.growth.checkpoint },
      end: { ...normalized.growth.end },
      easeIn: normalized.growth.easeIn,
      easeOut: normalized.growth.easeOut,
    },
    reveal: { ...normalized.reveal },
  };
}
