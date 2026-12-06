import { cubic, normalize, type Curve } from "../easing";
import {
  DEFAULT_HOVER_MOTION_CONFIG,
  HOVER_MOTION_REVEAL_TRACK_IDS,
  evalHoverMotionCurve,
  sampleGrowthTrack,
  sampleScalarTrack,
  sanitizeHoverMotionConfig,
  sanitizeHoverMotionCurve,
  type HoverCurveAnchor,
  type HoverMotionConfig,
  type HoverMotionCurve,
  type HoverMotionGrowthKeyframe,
  type HoverMotionGrowthSlice,
  type HoverMotionRevealConfig,
  type HoverMotionRevealTrackId,
  type HoverMotionScalarKeyframe,
  type HoverMotionScalarSlice,
  type HoverMotionSize,
  type HoverMotionTrackId,
} from "./hoverMotion";

export type HoverCardSize = HoverMotionSize;
export type HoverCardTrackId = HoverMotionTrackId;
export type HoverCardRevealTrackId = HoverMotionRevealTrackId;

export interface HoverCardContainerStyle {
  /** Inner card padding in pixels. */
  padding: number;
  /** Default/target gap in pixels between image and description (mirrors final gap keyframe). */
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
  /** Ordered paired width/height keyframes on the global [0, 1] timeline. */
  growth: HoverMotionGrowthKeyframe[];
  /** Movable reveal window and four ordered scalar tracks relative to [start, end]. */
  reveal: HoverMotionRevealConfig;
}

/** Legacy v1 document shape preserved for seamless localStorage migration. */
export interface LegacyHoverCardDocument {
  content?: Partial<HoverCardContent>;
  style?: Partial<HoverCardContainerStyle>;
  durationMs?: number;
  growth?: {
    start?: Partial<HoverCardSize>;
    checkpoint?: Partial<HoverCardSize> & { at?: number };
    end?: Partial<HoverCardSize>;
    easeIn?: string;
    easeOut?: string;
  };
  reveal?: {
    start?: number;
    end?: number;
    ease?: string;
    offsetY?: number;
  };
}

export interface HoverCardEaseOption {
  value: string;
  label: string;
}

export interface HoverCardTrackMeta {
  id: HoverCardTrackId;
  label: string;
  shortLabel: string;
  unit: string;
  bounded01: boolean;
  min: number;
  max: number;
  step: number;
}

export const HOVER_CARD_LIMITS = {
  durationMs: { min: 150, max: 5000, step: 10 },
  width: { min: 120, max: 720, step: 2 },
  height: { min: 120, max: 720, step: 2 },
  revealStart: { min: 0, max: 0.95, step: 0.01 },
  revealEnd: { min: 0.05, max: 1, step: 0.01 },
  revealMinSpan: 0.05,
  minKeyframeGap: 0.01,
  keyframeMatchEpsilon: 0.008,
  padding: { min: 0, max: 48, step: 1 },
  gap: { min: 0, max: 48, step: 1 },
  borderRadius: { min: 0, max: 48, step: 1 },
  offsetY: { min: -64, max: 64, step: 1 },
  opacity: { min: 0, max: 1, step: 0.01 },
  revealHeight: { min: 0, max: 1, step: 0.01 },
} as const;

export const HOVER_CARD_TRACK_META: Record<HoverCardTrackId, HoverCardTrackMeta> = {
  growth: {
    id: "growth",
    label: "Growth",
    shortLabel: "Growth",
    unit: "px",
    bounded01: false,
    min: HOVER_CARD_LIMITS.width.min,
    max: HOVER_CARD_LIMITS.width.max,
    step: 2,
  },
  opacity: {
    id: "opacity",
    label: "Opacity",
    shortLabel: "Opacity",
    unit: "",
    bounded01: true,
    min: HOVER_CARD_LIMITS.opacity.min,
    max: HOVER_CARD_LIMITS.opacity.max,
    step: HOVER_CARD_LIMITS.opacity.step,
  },
  offsetY: {
    id: "offsetY",
    label: "Offset Y",
    shortLabel: "Offset Y",
    unit: "px",
    bounded01: false,
    min: HOVER_CARD_LIMITS.offsetY.min,
    max: HOVER_CARD_LIMITS.offsetY.max,
    step: HOVER_CARD_LIMITS.offsetY.step,
  },
  revealHeight: {
    id: "revealHeight",
    label: "Reveal Height",
    shortLabel: "Height",
    unit: "%",
    bounded01: true,
    min: HOVER_CARD_LIMITS.revealHeight.min,
    max: HOVER_CARD_LIMITS.revealHeight.max,
    step: HOVER_CARD_LIMITS.revealHeight.step,
  },
  gap: {
    id: "gap",
    label: "Gap",
    shortLabel: "Gap",
    unit: "px",
    bounded01: false,
    min: HOVER_CARD_LIMITS.gap.min,
    max: HOVER_CARD_LIMITS.gap.max,
    step: HOVER_CARD_LIMITS.gap.step,
  },
};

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
    gap: 14,
    borderRadius: 18,
  },
  durationMs: DEFAULT_HOVER_MOTION_CONFIG.durationMs,
  growth: structuredClone(DEFAULT_HOVER_MOTION_CONFIG.growth),
  reveal: structuredClone(DEFAULT_HOVER_MOTION_CONFIG.reveal),
};

const SAFE_IMAGE_URL_PREFIXES = ["https://", "http://", "/", "./", "../", "data:image/"] as const;

export function clampNumber(value: number, min: number, max: number, fallback = min): number {
  if (!Number.isFinite(value)) return Math.min(max, Math.max(min, fallback));
  return Math.min(max, Math.max(min, value));
}

function roundTo(value: number, decimals = 4): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function sanitizeImageUrl(url: string, fallback = DEFAULT_HOVER_CARD_IMAGE_SRC): string {
  const trimmed = url.trim();
  if (!trimmed) return fallback;
  const lower = trimmed.toLowerCase();
  const isAllowed = SAFE_IMAGE_URL_PREFIXES.some((prefix) => lower.startsWith(prefix));
  if (!isAllowed) return fallback;
  return trimmed;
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

/** Detects legacy v1 hover card documents (object-shaped growth with start/checkpoint/end). */
export function isLegacyHoverCardDocument(doc: unknown): doc is LegacyHoverCardDocument {
  if (typeof doc !== "object" || doc === null || Array.isArray(doc)) return false;
  const record = doc as Record<string, unknown>;
  const growth = record.growth;
  if (growth && typeof growth === "object" && !Array.isArray(growth)) {
    return "start" in growth || "checkpoint" in growth || "end" in growth;
  }
  const reveal = record.reveal;
  if (reveal && typeof reveal === "object" && !Array.isArray(reveal)) {
    return !("tracks" in reveal) && ("ease" in reveal || "offsetY" in reveal);
  }
  return false;
}

/** Migrates a legacy v1 HoverCardDocument into the canonical keyframe-track schema without changing motion. */
export function migrateLegacyHoverCardDocument(legacy: LegacyHoverCardDocument): HoverCardDocument {
  const style = normalizeHoverCardStyle(legacy.style);
  const startWidth = Math.round(
    clampNumber(legacy.growth?.start?.width ?? 220, HOVER_CARD_LIMITS.width.min, HOVER_CARD_LIMITS.width.max, 220),
  );
  const startHeight = Math.round(
    clampNumber(legacy.growth?.start?.height ?? 220, HOVER_CARD_LIMITS.height.min, HOVER_CARD_LIMITS.height.max, 220),
  );
  const checkpointWidth = Math.round(
    clampNumber(
      legacy.growth?.checkpoint?.width ?? 304,
      HOVER_CARD_LIMITS.width.min,
      HOVER_CARD_LIMITS.width.max,
      304,
    ),
  );
  const checkpointHeight = Math.round(
    clampNumber(
      legacy.growth?.checkpoint?.height ?? 256,
      HOVER_CARD_LIMITS.height.min,
      HOVER_CARD_LIMITS.height.max,
      256,
    ),
  );
  const checkpointAt = roundTo(clampNumber(legacy.growth?.checkpoint?.at ?? 0.45, 0.05, 0.95, 0.45), 3);
  const endWidth = Math.round(
    clampNumber(legacy.growth?.end?.width ?? 360, HOVER_CARD_LIMITS.width.min, HOVER_CARD_LIMITS.width.max, 360),
  );
  const endHeight = Math.round(
    clampNumber(legacy.growth?.end?.height ?? 340, HOVER_CARD_LIMITS.height.min, HOVER_CARD_LIMITS.height.max, 340),
  );

  const easeIn = normalizeEaseString(legacy.growth?.easeIn, "power2.out");
  const easeOut = normalizeEaseString(legacy.growth?.easeOut, "power3.out");
  const revealEase = normalizeEaseString(legacy.reveal?.ease, "power2.out");
  const offsetY = Math.round(
    clampNumber(legacy.reveal?.offsetY ?? 12, HOVER_CARD_LIMITS.offsetY.min, HOVER_CARD_LIMITS.offsetY.max, 12),
  );

  const revealStart = roundTo(clampNumber(legacy.reveal?.start ?? 0.55, 0, 0.95, 0.55), 3);
  const minEnd = Math.min(1, roundTo(revealStart + HOVER_CARD_LIMITS.revealMinSpan, 3));
  const revealEnd = roundTo(clampNumber(legacy.reveal?.end ?? 0.95, minEnd, 1, Math.max(minEnd, 0.95)), 3);

  return normalizeHoverCardDocument({
    content: {
      imageSrc: sanitizeImageUrl(
        legacy.content?.imageSrc ?? DEFAULT_HOVER_CARD_DOCUMENT.content.imageSrc,
        DEFAULT_HOVER_CARD_IMAGE_SRC,
      ),
      imageAlt: legacy.content?.imageAlt ?? DEFAULT_HOVER_CARD_DOCUMENT.content.imageAlt,
      description: legacy.content?.description ?? DEFAULT_HOVER_CARD_DOCUMENT.content.description,
    },
    style,
    durationMs: legacy.durationMs ?? DEFAULT_HOVER_CARD_DOCUMENT.durationMs,
    growth: [
      { id: "g-start", at: 0, width: startWidth, height: startHeight, curve: { kind: "gsap", ease: easeIn } },
      {
        id: "g-mid",
        at: checkpointAt,
        width: checkpointWidth,
        height: checkpointHeight,
        curve: { kind: "gsap", ease: easeOut },
      },
      { id: "g-end", at: 1, width: endWidth, height: endHeight },
    ],
    reveal: {
      start: revealStart,
      end: revealEnd,
      tracks: {
        opacity: [
          { id: "opacity-start", at: 0, value: 0, curve: { kind: "gsap", ease: revealEase } },
          { id: "opacity-end", at: 1, value: 1 },
        ],
        offsetY: [
          { id: "offsetY-start", at: 0, value: offsetY, curve: { kind: "gsap", ease: revealEase } },
          { id: "offsetY-end", at: 1, value: 0 },
        ],
        revealHeight: [
          { id: "revealHeight-start", at: 0, value: 0, curve: { kind: "gsap", ease: revealEase } },
          { id: "revealHeight-end", at: 1, value: 1 },
        ],
        gap: [
          { id: "gap-start", at: 0, value: 0, curve: { kind: "gsap", ease: revealEase } },
          { id: "gap-end", at: 1, value: style.gap },
        ],
      },
    },
  });
}

export function normalizeHoverCardDocument(
  doc: Partial<HoverCardDocument> | LegacyHoverCardDocument | HoverCardDocument,
): HoverCardDocument {
  if (isLegacyHoverCardDocument(doc)) {
    return migrateLegacyHoverCardDocument(doc);
  }

  const candidate = doc as Partial<HoverCardDocument>;
  const style = normalizeHoverCardStyle(candidate.style);
  const motion = sanitizeHoverMotionConfig({
    durationMs: candidate.durationMs ?? DEFAULT_HOVER_CARD_DOCUMENT.durationMs,
    growth: candidate.growth ?? DEFAULT_HOVER_CARD_DOCUMENT.growth,
    reveal: candidate.reveal ?? DEFAULT_HOVER_CARD_DOCUMENT.reveal,
  });

  const lastGap = motion.reveal.tracks.gap[motion.reveal.tracks.gap.length - 1]?.value ?? style.gap;

  return {
    content: {
      imageSrc: sanitizeImageUrl(
        candidate.content?.imageSrc ?? DEFAULT_HOVER_CARD_DOCUMENT.content.imageSrc,
        DEFAULT_HOVER_CARD_IMAGE_SRC,
      ),
      imageAlt: candidate.content?.imageAlt ?? DEFAULT_HOVER_CARD_DOCUMENT.content.imageAlt,
      description: candidate.content?.description ?? DEFAULT_HOVER_CARD_DOCUMENT.content.description,
    },
    style: {
      ...style,
      gap: Math.round(clampNumber(lastGap, HOVER_CARD_LIMITS.gap.min, HOVER_CARD_LIMITS.gap.max, style.gap)),
    },
    durationMs: motion.durationMs,
    growth: motion.growth,
    reveal: motion.reveal,
  };
}

export function toHoverMotionConfig(doc: HoverCardDocument): HoverMotionConfig {
  const normalized = normalizeHoverCardDocument(doc);
  return {
    durationMs: normalized.durationMs,
    growth: structuredClone(normalized.growth),
    reveal: structuredClone(normalized.reveal),
  };
}

/* ---------- Curve conversion helpers for CurveEditor ---------- */

const GSAP_TO_CUBIC: Record<string, [number, number, number, number]> = {
  none: [0, 0, 1, 1],
  linear: [0, 0, 1, 1],
  "power1.in": [0.11, 0, 0.5, 0],
  "power1.out": [0.5, 1, 0.89, 1],
  "power1.inout": [0.45, 0, 0.55, 1],
  "power2.in": [0.32, 0, 0.67, 0],
  "power2.out": [0.33, 1, 0.68, 1],
  "power2.inout": [0.65, 0, 0.35, 1],
  "power3.in": [0.5, 0, 0.75, 0],
  "power3.out": [0.25, 1, 0.5, 1],
  "power3.inout": [0.76, 0, 0.24, 1],
  "power4.in": [0.64, 0, 0.78, 0],
  "power4.out": [0.22, 1, 0.36, 1],
  "power4.inout": [0.83, 0, 0.17, 1],
  "expo.in": [0.7, 0, 0.84, 0],
  "expo.out": [0.16, 1, 0.3, 1],
  "expo.inout": [0.87, 0, 0.13, 1],
  "circ.in": [0.55, 0, 1, 0.45],
  "circ.out": [0, 0.55, 0.45, 1],
  "circ.inout": [0.85, 0, 0.15, 1],
  "sine.in": [0.12, 0, 0.39, 0],
  "sine.out": [0.61, 1, 0.88, 1],
  "sine.inout": [0.37, 0, 0.63, 1],
  "back.out(1.4)": [0.34, 1.38, 0.64, 1],
  "back.out": [0.34, 1.38, 0.64, 1],
  "back.in": [0.36, 0, 0.66, -0.38],
  "back.inout": [0.68, -0.35, 0.32, 1.35],
};

export function hoverCurveToEditorCurve(curve: HoverMotionCurve | undefined): Curve {
  if (!curve) return normalize(cubic(0.33, 1, 0.68, 1));
  if (curve.kind === "bezier") {
    return normalize(structuredClone(curve.points) as Curve);
  }
  const key = curve.ease.trim().toLowerCase();
  const mapped = GSAP_TO_CUBIC[key];
  if (mapped) {
    return normalize(cubic(mapped[0], mapped[1], mapped[2], mapped[3]));
  }
  if (key.startsWith("back.out")) {
    return normalize(cubic(0.34, 1.38, 0.64, 1));
  }
  return normalize(cubic(0.33, 1, 0.68, 1));
}

export function editorCurveToHoverCurve(curve: Curve, preset?: string): HoverMotionCurve {
  const normalized = normalize(curve);
  const points: HoverCurveAnchor[] = normalized.map((p) => ({
    x: roundTo(p.x, 4),
    y: roundTo(p.y, 4),
    ...(p.i ? { i: { x: roundTo(p.i.x, 4), y: roundTo(p.i.y, 4) } } : {}),
    ...(p.o ? { o: { x: roundTo(p.o.x, 4), y: roundTo(p.o.y, 4) } } : {}),
  }));
  return {
    kind: "bezier",
    points,
    ...(preset ? { preset } : {}),
  };
}

export function formatCurveSummary(curve: HoverMotionCurve | undefined): string {
  if (!curve) return "Linear";
  if (curve.kind === "gsap") return curve.ease;
  if (curve.preset) return curve.preset;
  if (curve.points.length === 2) return "Custom Bézier";
  return `Custom (${curve.points.length} pts)`;
}

/* ---------- Coordinate & ID helpers ---------- */

let nextIdCounter = 1;

function makeKeyframeId(prefix: string, existing: readonly { id: string }[]): string {
  const used = new Set(existing.map((k) => k.id));
  while (true) {
    const candidate = `${prefix}-${nextIdCounter++}`;
    if (!used.has(candidate)) return candidate;
  }
}

export function globalTimeToRevealRelative(
  reveal: Pick<HoverMotionRevealConfig, "start" | "end">,
  globalAt: number,
): number {
  const t = clampNumber(globalAt, 0, 1, 0);
  if (t <= reveal.start) return 0;
  if (t >= reveal.end) return 1;
  const span = reveal.end - reveal.start;
  return span > 1e-9 ? roundTo(clampNumber((t - reveal.start) / span, 0, 1, 0), 4) : 1;
}

export function revealRelativeToGlobalTime(
  reveal: Pick<HoverMotionRevealConfig, "start" | "end">,
  relAt: number,
): number {
  const r = clampNumber(relAt, 0, 1, 0);
  return roundTo(reveal.start + r * (reveal.end - reveal.start), 4);
}

/* ---------- Authoring mutations (all immutable) ---------- */

export interface InsertKeyframeResult {
  doc: HoverCardDocument;
  keyframeId: string;
  inserted: boolean;
}

/**
 * Explicitly inserts a growth keyframe at global time `at` in (0, 1),
 * capturing the currently sampled size and preserving playback exactly
 * via parent interval slices (handles overshoot and zero net progress).
 */
export function insertGrowthKeyframeAt(
  doc: HoverCardDocument,
  at: number,
): InsertKeyframeResult {
  const clampedAt = roundTo(clampNumber(at, 0, 1, 0.5), 4);
  const existing = doc.growth.find(
    (kf) => Math.abs(kf.at - clampedAt) <= HOVER_CARD_LIMITS.keyframeMatchEpsilon,
  );
  if (existing) {
    return { doc, keyframeId: existing.id, inserted: false };
  }

  let segIdx = 0;
  for (let i = 0; i < doc.growth.length - 1; i++) {
    if (clampedAt >= doc.growth[i].at && clampedAt <= doc.growth[i + 1].at) {
      segIdx = i;
      break;
    }
  }

  const a = doc.growth[segIdx];
  const b = doc.growth[segIdx + 1];
  const minAt = a.at + HOVER_CARD_LIMITS.minKeyframeGap;
  const maxAt = b.at - HOVER_CARD_LIMITS.minKeyframeGap;
  if (maxAt <= minAt) {
    const nearest = Math.abs(clampedAt - a.at) <= Math.abs(clampedAt - b.at) ? a : b;
    return { doc, keyframeId: nearest.id, inserted: false };
  }

  const targetAt = roundTo(clampNumber(clampedAt, minAt, maxAt, (minAt + maxAt) / 2), 4);
  const localU = (targetAt - a.at) / (b.at - a.at);
  const sampled = sampleGrowthTrack(doc.growth, targetAt);
  const width = Math.round(clampNumber(sampled.width, HOVER_CARD_LIMITS.width.min, HOVER_CARD_LIMITS.width.max, a.width));
  const height = Math.round(clampNumber(sampled.height, HOVER_CARD_LIMITS.height.min, HOVER_CARD_LIMITS.height.max, a.height));

  const parentCurve = sanitizeHoverMotionCurve(a.slice?.curve ?? a.curve);
  const parentU0 = a.slice?.u0 ?? 0;
  const parentU1 = a.slice?.u1 ?? 1;
  const parentFromWidth = a.slice?.fromWidth ?? a.width;
  const parentToWidth = a.slice?.toWidth ?? b.width;
  const parentFromHeight = a.slice?.fromHeight ?? a.height;
  const parentToHeight = a.slice?.toHeight ?? b.height;
  const uMid = parentU0 + localU * (parentU1 - parentU0);

  const leftSlice: HoverMotionGrowthSlice = {
    curve: structuredClone(parentCurve),
    u0: parentU0,
    u1: uMid,
    fromWidth: parentFromWidth,
    toWidth: parentToWidth,
    fromHeight: parentFromHeight,
    toHeight: parentToHeight,
  };

  const rightSlice: HoverMotionGrowthSlice = {
    curve: structuredClone(parentCurve),
    u0: uMid,
    u1: parentU1,
    fromWidth: parentFromWidth,
    toWidth: parentToWidth,
    fromHeight: parentFromHeight,
    toHeight: parentToHeight,
  };

  const newId = makeKeyframeId("g", doc.growth);
  const nextGrowth = doc.growth.map((kf, idx) =>
    idx === segIdx
      ? {
          ...kf,
          curve: sanitizeHoverMotionCurve(kf.curve),
          slice: leftSlice,
        }
      : { ...kf },
  );

  nextGrowth.splice(segIdx + 1, 0, {
    id: newId,
    at: targetAt,
    width,
    height,
    curve: structuredClone(parentCurve),
    slice: rightSlice,
  });

  return {
    doc: normalizeHoverCardDocument({ ...doc, growth: nextGrowth }),
    keyframeId: newId,
    inserted: true,
  };
}

/**
 * Explicitly inserts a reveal track keyframe, capturing the sampled value and
 * preserving playback via exact parent interval slices (zero-division safe).
 */
export function insertRevealKeyframeAt(
  doc: HoverCardDocument,
  trackId: HoverCardRevealTrackId,
  at: number,
  options?: { isRelative?: boolean },
): InsertKeyframeResult {
  const relAt = options?.isRelative
    ? roundTo(clampNumber(at, 0, 1, 0.5), 4)
    : globalTimeToRevealRelative(doc.reveal, at);

  const track = doc.reveal.tracks[trackId];
  const existing = track.find(
    (kf) => Math.abs(kf.at - relAt) <= HOVER_CARD_LIMITS.keyframeMatchEpsilon,
  );
  if (existing) {
    return { doc, keyframeId: existing.id, inserted: false };
  }

  let segIdx = 0;
  for (let i = 0; i < track.length - 1; i++) {
    if (relAt >= track[i].at && relAt <= track[i + 1].at) {
      segIdx = i;
      break;
    }
  }

  const a = track[segIdx];
  const b = track[segIdx + 1];
  const minAt = a.at + HOVER_CARD_LIMITS.minKeyframeGap;
  const maxAt = b.at - HOVER_CARD_LIMITS.minKeyframeGap;
  if (maxAt <= minAt) {
    const nearest = Math.abs(relAt - a.at) <= Math.abs(relAt - b.at) ? a : b;
    return { doc, keyframeId: nearest.id, inserted: false };
  }

  const targetAt = roundTo(clampNumber(relAt, minAt, maxAt, (minAt + maxAt) / 2), 4);
  const localU = (targetAt - a.at) / (b.at - a.at);
  const rawValue = sampleScalarTrack(track, targetAt);
  const meta = HOVER_CARD_TRACK_META[trackId];
  const value = roundTo(
    clampNumber(rawValue, meta.min, meta.max, a.value),
    meta.bounded01 ? 4 : 2,
  );

  const parentCurve = sanitizeHoverMotionCurve(a.slice?.curve ?? a.curve);
  const parentU0 = a.slice?.u0 ?? 0;
  const parentU1 = a.slice?.u1 ?? 1;
  const parentFrom = a.slice?.from ?? a.value;
  const parentTo = a.slice?.to ?? b.value;
  const uMid = parentU0 + localU * (parentU1 - parentU0);

  const leftSlice: HoverMotionScalarSlice = {
    curve: structuredClone(parentCurve),
    u0: parentU0,
    u1: uMid,
    from: parentFrom,
    to: parentTo,
  };

  const rightSlice: HoverMotionScalarSlice = {
    curve: structuredClone(parentCurve),
    u0: uMid,
    u1: parentU1,
    from: parentFrom,
    to: parentTo,
  };

  const newId = makeKeyframeId(trackId, track);
  const nextTrack = track.map((kf, idx) =>
    idx === segIdx
      ? {
          ...kf,
          curve: sanitizeHoverMotionCurve(kf.curve),
          slice: leftSlice,
        }
      : { ...kf },
  );

  nextTrack.splice(segIdx + 1, 0, {
    id: newId,
    at: targetAt,
    value,
    curve: structuredClone(parentCurve),
    slice: rightSlice,
  });

  return {
    doc: normalizeHoverCardDocument({
      ...doc,
      reveal: {
        ...doc.reveal,
        tracks: {
          ...doc.reveal.tracks,
          [trackId]: nextTrack,
        },
      },
    }),
    keyframeId: newId,
    inserted: true,
  };
}

/**
 * Updates an existing growth keyframe's width/height and clears slices on
 * intervals adjacent to the edited keyframe so value edits deliberately change motion.
 */
export function updateGrowthKeyframeValue(
  doc: HoverCardDocument,
  keyframeId: string,
  patch: Partial<HoverCardSize>,
): HoverCardDocument {
  const idx = doc.growth.findIndex((kf) => kf.id === keyframeId);
  if (idx === -1) return doc;

  const nextGrowth = doc.growth.map((kf, i) => {
    if (i === idx) {
      const updated: HoverMotionGrowthKeyframe = {
        ...kf,
        width:
          patch.width !== undefined
            ? Math.round(clampNumber(patch.width, HOVER_CARD_LIMITS.width.min, HOVER_CARD_LIMITS.width.max, kf.width))
            : kf.width,
        height:
          patch.height !== undefined
            ? Math.round(clampNumber(patch.height, HOVER_CARD_LIMITS.height.min, HOVER_CARD_LIMITS.height.max, kf.height))
            : kf.height,
      };
      delete updated.slice;
      return updated;
    }
    if (i === idx - 1 && kf.slice) {
      const updated = { ...kf };
      delete updated.slice;
      return updated;
    }
    return { ...kf };
  });

  return normalizeHoverCardDocument({ ...doc, growth: nextGrowth });
}

/**
 * Auto-keys a paired width+height keyframe at `at` (for stage resize or typed dimension in Scrub lock),
 * retaining the other current sampled dimension when only one is provided.
 */
export function upsertGrowthKeyframeAt(
  doc: HoverCardDocument,
  at: number,
  patch: Partial<HoverCardSize>,
): { doc: HoverCardDocument; keyframeId: string } {
  const inserted = insertGrowthKeyframeAt(doc, at);
  const updated = updateGrowthKeyframeValue(inserted.doc, inserted.keyframeId, patch);
  return { doc: updated, keyframeId: inserted.keyframeId };
}

/**
 * Updates an existing reveal track keyframe's scalar value and clears slices
 * on intervals adjacent to that keyframe.
 */
export function updateRevealKeyframeValue(
  doc: HoverCardDocument,
  trackId: HoverCardRevealTrackId,
  keyframeId: string,
  value: number,
): HoverCardDocument {
  const track = doc.reveal.tracks[trackId];
  const idx = track.findIndex((kf) => kf.id === keyframeId);
  if (idx === -1) return doc;

  const meta = HOVER_CARD_TRACK_META[trackId];
  const clamped = roundTo(
    clampNumber(value, meta.min, meta.max, track[idx].value),
    meta.bounded01 ? 4 : 2,
  );

  const nextTrack = track.map((kf, i) => {
    if (i === idx) {
      const updated: HoverMotionScalarKeyframe = { ...kf, value: clamped };
      delete updated.slice;
      return updated;
    }
    if (i === idx - 1 && kf.slice) {
      const updated = { ...kf };
      delete updated.slice;
      return updated;
    }
    return { ...kf };
  });

  return normalizeHoverCardDocument({
    ...doc,
    reveal: {
      ...doc.reveal,
      tracks: {
        ...doc.reveal.tracks,
        [trackId]: nextTrack,
      },
    },
  });
}

/**
 * Auto-keys a reveal track value at the given global playhead time.
 */
export function upsertRevealKeyframeAt(
  doc: HoverCardDocument,
  trackId: HoverCardRevealTrackId,
  globalAt: number,
  value: number,
): { doc: HoverCardDocument; keyframeId: string } {
  const inserted = insertRevealKeyframeAt(doc, trackId, globalAt, { isRelative: false });
  const updated = updateRevealKeyframeValue(inserted.doc, trackId, inserted.keyframeId, value);
  return { doc: updated, keyframeId: inserted.keyframeId };
}

/** Moves an interior growth keyframe constrained strictly between its neighbors; endpoints are locked at 0 and 1. */
export function moveGrowthKeyframe(
  doc: HoverCardDocument,
  keyframeId: string,
  nextAt: number,
): HoverCardDocument {
  const idx = doc.growth.findIndex((kf) => kf.id === keyframeId);
  if (idx <= 0 || idx >= doc.growth.length - 1) return doc;

  const minAt = doc.growth[idx - 1].at + HOVER_CARD_LIMITS.minKeyframeGap;
  const maxAt = doc.growth[idx + 1].at - HOVER_CARD_LIMITS.minKeyframeGap;
  const clamped = roundTo(clampNumber(nextAt, minAt, Math.max(minAt, maxAt), doc.growth[idx].at), 4);

  const nextGrowth = doc.growth.map((kf, i) => (i === idx ? { ...kf, at: clamped } : { ...kf }));
  return normalizeHoverCardDocument({ ...doc, growth: nextGrowth });
}

/** Moves an interior reveal track keyframe constrained strictly between its neighbors; endpoints remain at 0 and 1. */
export function moveRevealKeyframe(
  doc: HoverCardDocument,
  trackId: HoverCardRevealTrackId,
  keyframeId: string,
  nextRelAt: number,
): HoverCardDocument {
  const track = doc.reveal.tracks[trackId];
  const idx = track.findIndex((kf) => kf.id === keyframeId);
  if (idx <= 0 || idx >= track.length - 1) return doc;

  const minAt = track[idx - 1].at + HOVER_CARD_LIMITS.minKeyframeGap;
  const maxAt = track[idx + 1].at - HOVER_CARD_LIMITS.minKeyframeGap;
  const clamped = roundTo(clampNumber(nextRelAt, minAt, Math.max(minAt, maxAt), track[idx].at), 4);

  const nextTrack = track.map((kf, i) => (i === idx ? { ...kf, at: clamped } : { ...kf }));
  return normalizeHoverCardDocument({
    ...doc,
    reveal: {
      ...doc.reveal,
      tracks: {
        ...doc.reveal.tracks,
        [trackId]: nextTrack,
      },
    },
  });
}

/** Deletes an interior growth keyframe and joins the surrounding span using the preceding keyframe's outgoing curve. */
export function deleteGrowthKeyframe(doc: HoverCardDocument, keyframeId: string): HoverCardDocument {
  const idx = doc.growth.findIndex((kf) => kf.id === keyframeId);
  if (idx <= 0 || idx >= doc.growth.length - 1) return doc;

  const nextGrowth = doc.growth
    .filter((_, i) => i !== idx)
    .map((kf, i) => {
      if (i === idx - 1 && kf.slice) {
        const updated = { ...kf };
        delete updated.slice;
        return updated;
      }
      return { ...kf };
    });

  return normalizeHoverCardDocument({ ...doc, growth: nextGrowth });
}

/** Deletes an interior reveal keyframe and joins the surrounding span using the preceding keyframe's outgoing curve. */
export function deleteRevealKeyframe(
  doc: HoverCardDocument,
  trackId: HoverCardRevealTrackId,
  keyframeId: string,
): HoverCardDocument {
  const track = doc.reveal.tracks[trackId];
  const idx = track.findIndex((kf) => kf.id === keyframeId);
  if (idx <= 0 || idx >= track.length - 1) return doc;

  const nextTrack = track
    .filter((_, i) => i !== idx)
    .map((kf, i) => {
      if (i === idx - 1 && kf.slice) {
        const updated = { ...kf };
        delete updated.slice;
        return updated;
      }
      return { ...kf };
    });

  return normalizeHoverCardDocument({
    ...doc,
    reveal: {
      ...doc.reveal,
      tracks: {
        ...doc.reveal.tracks,
        [trackId]: nextTrack,
      },
    },
  });
}

/** Updates an outgoing interval curve on its starting keyframe and clears any preserved split slice. */
export function updateIntervalCurve(
  doc: HoverCardDocument,
  trackId: HoverCardTrackId,
  startKeyframeId: string,
  curve: HoverMotionCurve,
): HoverCardDocument {
  const sanitizedCurve = sanitizeHoverMotionCurve(curve);
  if (trackId === "growth") {
    const idx = doc.growth.findIndex((kf) => kf.id === startKeyframeId);
    if (idx === -1 || idx >= doc.growth.length - 1) return doc;
    const nextGrowth = doc.growth.map((kf, i) => {
      if (i !== idx) return { ...kf };
      const updated: HoverMotionGrowthKeyframe = { ...kf, curve: sanitizedCurve };
      delete updated.slice;
      return updated;
    });
    return normalizeHoverCardDocument({ ...doc, growth: nextGrowth });
  }

  const track = doc.reveal.tracks[trackId];
  const idx = track.findIndex((kf) => kf.id === startKeyframeId);
  if (idx === -1 || idx >= track.length - 1) return doc;
  const nextTrack = track.map((kf, i) => {
    if (i !== idx) return { ...kf };
    const updated: HoverMotionScalarKeyframe = { ...kf, curve: sanitizedCurve };
    delete updated.slice;
    return updated;
  });

  return normalizeHoverCardDocument({
    ...doc,
    reveal: {
      ...doc.reveal,
      tracks: {
        ...doc.reveal.tracks,
        [trackId]: nextTrack,
      },
    },
  });
}

/** Translates or scales the reveal window; all reveal track keyframes remain relative to [start, end]. */
export function updateRevealWindow(
  doc: HoverCardDocument,
  start: number,
  end: number,
): HoverCardDocument {
  const clampedStart = roundTo(clampNumber(start, 0, 1 - HOVER_CARD_LIMITS.revealMinSpan, doc.reveal.start), 3);
  const minEnd = Math.min(1, roundTo(clampedStart + HOVER_CARD_LIMITS.revealMinSpan, 3));
  const clampedEnd = roundTo(clampNumber(end, minEnd, 1, Math.max(minEnd, doc.reveal.end)), 3);

  return normalizeHoverCardDocument({
    ...doc,
    reveal: {
      ...doc.reveal,
      start: clampedStart,
      end: clampedEnd,
    },
  });
}

export { HOVER_MOTION_REVEAL_TRACK_IDS, evalHoverMotionCurve };
