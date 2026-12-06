export interface HoverCurvePoint {
  x: number;
  y: number;
}

export interface HoverCurveAnchor extends HoverCurvePoint {
  i?: HoverCurvePoint;
  o?: HoverCurvePoint;
}

export type HoverMotionCurve =
  | {
      kind: "bezier";
      points: HoverCurveAnchor[];
      preset?: string;
    }
  | {
      kind: "gsap";
      ease: string;
    };

export interface HoverMotionGrowthSlice {
  curve: HoverMotionCurve;
  u0: number;
  u1: number;
  fromWidth: number;
  toWidth: number;
  fromHeight: number;
  toHeight: number;
}

export interface HoverMotionScalarSlice {
  curve: HoverMotionCurve;
  u0: number;
  u1: number;
  from: number;
  to: number;
}

export interface HoverMotionSize {
  width: number;
  height: number;
}

export interface HoverMotionGrowthKeyframe extends HoverMotionSize {
  id: string;
  /** Normalized global timeline position in [0, 1]. Endpoints are fixed at 0 and 1. */
  at: number;
  /** Outgoing interval curve to the next keyframe. */
  curve?: HoverMotionCurve;
  /** Optional exact parent interval slice preserved across keyframe insertion. */
  slice?: HoverMotionGrowthSlice;
}

export interface HoverMotionScalarKeyframe {
  id: string;
  /** Normalized position in [0, 1] relative to the reveal window [reveal.start, reveal.end]. */
  at: number;
  value: number;
  /** Outgoing interval curve to the next keyframe. */
  curve?: HoverMotionCurve;
  /** Optional exact parent interval slice preserved across keyframe insertion. */
  slice?: HoverMotionScalarSlice;
}

export type HoverMotionRevealTrackId = "opacity" | "offsetY" | "revealHeight" | "gap";

export type HoverMotionTrackId = "growth" | HoverMotionRevealTrackId;

export type HoverMotionRevealTracks = Record<
  HoverMotionRevealTrackId,
  HoverMotionScalarKeyframe[]
>;

export interface HoverMotionRevealConfig {
  /** Normalized global timeline position in [0, 1) when the reveal window starts. */
  start: number;
  /** Normalized global timeline position in (0, 1] when the reveal window ends. */
  end: number;
  /** Four ordered scalar reveal tracks with times relative to [start, end]. */
  tracks: HoverMotionRevealTracks;
}

export interface HoverMotionConfig {
  /** Total timeline duration in milliseconds. */
  durationMs: number;
  /** Ordered paired width/height keyframes on the full [0, 1] timeline. */
  growth: HoverMotionGrowthKeyframe[];
  /** Movable reveal window and four ordered scalar reveal tracks. */
  reveal: HoverMotionRevealConfig;
}

export interface HoverMotionSample {
  progress: number;
  width: number;
  height: number;
  opacity: number;
  offsetY: number;
  /** Fraction of description natural height in [0, 1]. */
  revealHeight: number;
  /** Gap (margin-top) in pixels between image and description (>= 0). */
  gap: number;
  /** Whether description content should accept pointer interaction. */
  isRevealed: boolean;
}

export type GsapEaseFallback = (ease: string, u: number) => number;

export const HOVER_MOTION_REVEAL_TRACK_IDS: readonly HoverMotionRevealTrackId[] = [
  "opacity",
  "offsetY",
  "revealHeight",
  "gap",
] as const;

export const HOVER_MOTION_CURVE_Y_MIN = -0.4;
export const HOVER_MOTION_CURVE_Y_MAX = 1.4;

const SAMPLER_MIN_DURATION_MS = 150;
const SAMPLER_MAX_DURATION_MS = 5000;
const SAMPLER_MIN_DIMENSION_PX = 120;
const SAMPLER_MAX_DIMENSION_PX = 720;
const SAMPLER_MIN_RENDER_DIMENSION_PX = 24;
const SAMPLER_MIN_REVEAL_SPAN = 0.05;
const SAMPLER_MIN_KEYFRAME_GAP = 0.005;
const SAMPLER_MAX_GAP_PX = 48;
const SAMPLER_MIN_OFFSET_Y_PX = -64;
const SAMPLER_MAX_OFFSET_Y_PX = 64;

function samplerClamp(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return Math.min(max, Math.max(min, fallback));
  return Math.min(max, Math.max(min, value));
}

function samplerRound(value: number, decimals = 4): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function evalCubicScalar(a: number, b: number, c: number, d: number, t: number): number {
  const u = 1 - t;
  return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
}

export function normalizeBezierPoints(points: readonly HoverCurveAnchor[]): HoverCurveAnchor[] {
  if (!Array.isArray(points) || points.length < 2) {
    return [
      { x: 0, y: 0, o: { x: 0.33, y: 0.33 } },
      { x: 1, y: 1, i: { x: 0.67, y: 0.67 } },
    ];
  }

  const copy: HoverCurveAnchor[] = points.map((p) => ({
    x: Number.isFinite(p.x) ? p.x : 0,
    y: Number.isFinite(p.y) ? p.y : 0,
    ...(p.i ? { i: { x: Number.isFinite(p.i.x) ? p.i.x : p.x, y: Number.isFinite(p.i.y) ? p.i.y : p.y } } : {}),
    ...(p.o ? { o: { x: Number.isFinite(p.o.x) ? p.o.x : p.x, y: Number.isFinite(p.o.y) ? p.o.y : p.y } } : {}),
  }));

  copy.forEach((p, k) => {
    p.x = k === 0 ? 0 : k === copy.length - 1 ? 1 : samplerClamp(p.x, 0.02, 0.98, 0.5);
    p.y =
      k === 0
        ? 0
        : k === copy.length - 1
          ? 1
          : samplerClamp(p.y, HOVER_MOTION_CURVE_Y_MIN, HOVER_MOTION_CURVE_Y_MAX, 0.5);
    if (k > 0 && k < copy.length - 1 && p.x <= copy[k - 1].x + 0.005) {
      p.x = Math.min(0.98, copy[k - 1].x + 0.01);
    }
  });

  copy.forEach((p, k) => {
    if (p.i && k > 0) {
      p.i.x = samplerClamp(p.i.x, copy[k - 1].x, p.x, p.x);
      p.i.y = samplerClamp(p.i.y, HOVER_MOTION_CURVE_Y_MIN, HOVER_MOTION_CURVE_Y_MAX, p.y);
    } else if (k === 0) {
      delete p.i;
    }
    if (p.o && k < copy.length - 1) {
      p.o.x = samplerClamp(p.o.x, p.x, copy[k + 1].x, p.x);
      p.o.y = samplerClamp(p.o.y, HOVER_MOTION_CURVE_Y_MIN, HOVER_MOTION_CURVE_Y_MAX, p.y);
    } else if (k === copy.length - 1) {
      delete p.o;
    }
  });

  return copy;
}

export function sanitizeHoverMotionCurve(
  curve: HoverMotionCurve | undefined,
  fallback: HoverMotionCurve = { kind: "gsap", ease: "power2.out" },
): HoverMotionCurve {
  if (!curve) return fallback;
  if (curve.kind === "gsap") {
    const trimmed = typeof curve.ease === "string" ? curve.ease.trim() : "";
    return { kind: "gsap", ease: trimmed || "power2.out" };
  }
  return {
    kind: "bezier",
    points: normalizeBezierPoints(curve.points),
    ...(curve.preset ? { preset: curve.preset } : {}),
  };
}

/** Evaluates a normalized piecewise cubic Bezier curve at x in [0, 1]. */
export function evalBezierCurve(points: readonly HoverCurveAnchor[], x: number): number {
  if (points.length < 2) return samplerClamp(x, 0, 1, 0);
  if (x <= 0) return points[0].y;
  if (x >= 1) return points[points.length - 1].y;

  for (let k = 0; k < points.length - 1; k++) {
    const p0 = points[k];
    const p3 = points[k + 1];
    if (x <= p3.x + 1e-9) {
      const p1 = p0.o ?? p0;
      const p2 = p3.i ?? p3;
      let lo = 0;
      let hi = 1;
      for (let iter = 0; iter < 30; iter++) {
        const mid = (lo + hi) / 2;
        if (evalCubicScalar(p0.x, p1.x, p2.x, p3.x, mid) < x) lo = mid;
        else hi = mid;
      }
      return evalCubicScalar(p0.y, p1.y, p2.y, p3.y, (lo + hi) / 2);
    }
  }

  return points[points.length - 1].y;
}

/** Dependency-free evaluator matching built-in GSAP preset ease identifiers. */
export function evalGsapPresetEase(
  ease: string,
  u: number,
  fallbackEval?: GsapEaseFallback,
): number {
  const t = samplerClamp(u, 0, 1, 0);
  const normalized = ease.trim().toLowerCase();
  if (!normalized || normalized === "none" || normalized === "linear") {
    return t;
  }

  const powerMatch = /^power([1-4])\.(in|out|inout)$/.exec(normalized);
  if (powerMatch) {
    const p = Number(powerMatch[1]) + 1;
    const dir = powerMatch[2];
    if (dir === "in") return t ** p;
    if (dir === "out") return 1 - (1 - t) ** p;
    return t < 0.5 ? 2 ** (p - 1) * t ** p : 1 - (-2 * t + 2) ** p / 2;
  }

  const backMatch = /^back\.(in|out|inout)(?:\(([+-]?\d*\.?\d+)\))?$/.exec(normalized);
  if (backMatch) {
    const dir = backMatch[1];
    const s = backMatch[2] !== undefined ? Number(backMatch[2]) : 1.70158;
    if (dir === "in") return t * t * ((s + 1) * t - s);
    if (dir === "out") {
      const v = t - 1;
      return 1 + v * v * ((s + 1) * v + s);
    }
    const s2 = s * 1.525;
    if (t < 0.5) {
      const v = 2 * t;
      return (v * v * ((s2 + 1) * v - s2)) / 2;
    }
    const v = 2 * t - 2;
    return (v * v * ((s2 + 1) * v + s2) + 2) / 2;
  }

  if (normalized === "expo.in") return t === 0 ? 0 : 2 ** (10 * t - 10);
  if (normalized === "expo.out") return t === 1 ? 1 : 1 - 2 ** (-10 * t);
  if (normalized === "expo.inout") {
    if (t === 0 || t === 1) return t;
    return t < 0.5 ? 2 ** (20 * t - 10) / 2 : (2 - 2 ** (-20 * t + 10)) / 2;
  }

  if (normalized === "circ.in") return 1 - Math.sqrt(Math.max(0, 1 - t * t));
  if (normalized === "circ.out") return Math.sqrt(Math.max(0, 1 - (t - 1) * (t - 1)));
  if (normalized === "circ.inout") {
    return t < 0.5
      ? (1 - Math.sqrt(Math.max(0, 1 - (2 * t) ** 2))) / 2
      : (Math.sqrt(Math.max(0, 1 - (-2 * t + 2) ** 2)) + 1) / 2;
  }

  if (normalized === "sine.in") return 1 - Math.cos((t * Math.PI) / 2);
  if (normalized === "sine.out") return Math.sin((t * Math.PI) / 2);
  if (normalized === "sine.inout") return -(Math.cos(Math.PI * t) - 1) / 2;

  if (fallbackEval) {
    return fallbackEval(ease, t);
  }
  return t;
}

/** Evaluates any canonical HoverMotionCurve at normalized time u in [0, 1]. */
export function evalHoverMotionCurve(
  curve: HoverMotionCurve | undefined,
  u: number,
  fallbackEval?: GsapEaseFallback,
): number {
  const t = samplerClamp(u, 0, 1, 0);
  if (!curve) return t;
  if (curve.kind === "gsap") {
    return evalGsapPresetEase(curve.ease, t, fallbackEval);
  }
  return evalBezierCurve(curve.points, t);
}

function sanitizeGrowthSlice(slice: HoverMotionGrowthSlice | undefined): HoverMotionGrowthSlice | undefined {
  if (!slice) return undefined;
  const u0 = samplerClamp(slice.u0, 0, 1, 0);
  const u1 = samplerClamp(slice.u1, 0, 1, 1);
  if (u1 <= u0 + 1e-6) return undefined;
  return {
    curve: sanitizeHoverMotionCurve(slice.curve),
    u0,
    u1,
    fromWidth: samplerClamp(slice.fromWidth, SAMPLER_MIN_DIMENSION_PX, SAMPLER_MAX_DIMENSION_PX, 220),
    toWidth: samplerClamp(slice.toWidth, SAMPLER_MIN_DIMENSION_PX, SAMPLER_MAX_DIMENSION_PX, 360),
    fromHeight: samplerClamp(slice.fromHeight, SAMPLER_MIN_DIMENSION_PX, SAMPLER_MAX_DIMENSION_PX, 220),
    toHeight: samplerClamp(slice.toHeight, SAMPLER_MIN_DIMENSION_PX, SAMPLER_MAX_DIMENSION_PX, 340),
  };
}

function clampScalarForTrack(trackId: HoverMotionRevealTrackId, value: number, fallback: number): number {
  if (trackId === "opacity" || trackId === "revealHeight") {
    return samplerRound(samplerClamp(value, 0, 1, fallback), 4);
  }
  if (trackId === "gap") {
    return samplerRound(samplerClamp(value, 0, SAMPLER_MAX_GAP_PX, fallback), 2);
  }
  return samplerRound(samplerClamp(value, SAMPLER_MIN_OFFSET_Y_PX, SAMPLER_MAX_OFFSET_Y_PX, fallback), 2);
}

function sanitizeScalarSlice(
  trackId: HoverMotionRevealTrackId,
  slice: HoverMotionScalarSlice | undefined,
): HoverMotionScalarSlice | undefined {
  if (!slice) return undefined;
  const u0 = samplerClamp(slice.u0, 0, 1, 0);
  const u1 = samplerClamp(slice.u1, 0, 1, 1);
  if (u1 <= u0 + 1e-6) return undefined;
  return {
    curve: sanitizeHoverMotionCurve(slice.curve),
    u0,
    u1,
    from: clampScalarForTrack(trackId, slice.from, 0),
    to: clampScalarForTrack(trackId, slice.to, 1),
  };
}

function sanitizeGrowthTrack(
  raw: readonly HoverMotionGrowthKeyframe[] | undefined,
): HoverMotionGrowthKeyframe[] {
  const fallback: HoverMotionGrowthKeyframe[] = [
    { id: "g-start", at: 0, width: 220, height: 220, curve: { kind: "gsap", ease: "power2.out" } },
    { id: "g-mid", at: 0.45, width: 304, height: 256, curve: { kind: "gsap", ease: "power3.out" } },
    { id: "g-end", at: 1, width: 360, height: 340 },
  ];
  const source = Array.isArray(raw) && raw.length >= 2 ? raw : fallback;

  const sorted = source
    .map((kf, idx) => ({
      id: typeof kf.id === "string" && kf.id.trim() ? kf.id.trim() : `g-${idx}`,
      at: samplerRound(samplerClamp(kf.at, 0, 1, idx === 0 ? 0 : idx === source.length - 1 ? 1 : 0.5), 4),
      width: Math.round(samplerClamp(kf.width, SAMPLER_MIN_DIMENSION_PX, SAMPLER_MAX_DIMENSION_PX, 220)),
      height: Math.round(samplerClamp(kf.height, SAMPLER_MIN_DIMENSION_PX, SAMPLER_MAX_DIMENSION_PX, 220)),
      curve: kf.curve ? sanitizeHoverMotionCurve(kf.curve) : undefined,
      slice: sanitizeGrowthSlice(kf.slice),
    }))
    .sort((a, b) => a.at - b.at);

  sorted[0].at = 0;
  sorted[sorted.length - 1].at = 1;

  for (let i = 1; i < sorted.length - 1; i++) {
    const minAt = sorted[i - 1].at + SAMPLER_MIN_KEYFRAME_GAP;
    const maxAt = 1 - (sorted.length - 1 - i) * SAMPLER_MIN_KEYFRAME_GAP;
    sorted[i].at = samplerRound(samplerClamp(sorted[i].at, minAt, Math.max(minAt, maxAt), minAt), 4);
  }

  return sorted.map((kf, idx) => {
    const isLast = idx === sorted.length - 1;
    if (isLast) {
      return { id: kf.id, at: kf.at, width: kf.width, height: kf.height };
    }
    return {
      id: kf.id,
      at: kf.at,
      width: kf.width,
      height: kf.height,
      curve: sanitizeHoverMotionCurve(kf.curve, { kind: "gsap", ease: "power2.out" }),
      ...(kf.slice ? { slice: kf.slice } : {}),
    };
  });
}

function defaultScalarTrack(trackId: HoverMotionRevealTrackId): HoverMotionScalarKeyframe[] {
  const startVal = trackId === "offsetY" ? 12 : 0;
  const endVal = trackId === "offsetY" ? 0 : trackId === "gap" ? 14 : 1;
  return [
    { id: `${trackId}-start`, at: 0, value: startVal, curve: { kind: "gsap", ease: "power2.out" } },
    { id: `${trackId}-end`, at: 1, value: endVal },
  ];
}

function sanitizeScalarTrack(
  trackId: HoverMotionRevealTrackId,
  raw: readonly HoverMotionScalarKeyframe[] | undefined,
): HoverMotionScalarKeyframe[] {
  const fallback = defaultScalarTrack(trackId);
  const source = Array.isArray(raw) && raw.length >= 2 ? raw : fallback;

  const sorted = source
    .map((kf, idx) => ({
      id: typeof kf.id === "string" && kf.id.trim() ? kf.id.trim() : `${trackId}-${idx}`,
      at: samplerRound(samplerClamp(kf.at, 0, 1, idx === 0 ? 0 : idx === source.length - 1 ? 1 : 0.5), 4),
      value: clampScalarForTrack(trackId, kf.value, idx === 0 ? fallback[0].value : fallback[1].value),
      curve: kf.curve ? sanitizeHoverMotionCurve(kf.curve) : undefined,
      slice: sanitizeScalarSlice(trackId, kf.slice),
    }))
    .sort((a, b) => a.at - b.at);

  for (let i = 1; i < sorted.length; i++) {
    const minAt = Math.min(1, sorted[i - 1].at + SAMPLER_MIN_KEYFRAME_GAP);
    if (sorted[i].at < minAt) {
      sorted[i].at = samplerRound(minAt, 4);
    }
  }
  if (sorted[sorted.length - 1].at > 1) {
    sorted[sorted.length - 1].at = 1;
    for (let i = sorted.length - 2; i >= 0; i--) {
      const maxAt = Math.max(0, sorted[i + 1].at - SAMPLER_MIN_KEYFRAME_GAP);
      if (sorted[i].at > maxAt) sorted[i].at = samplerRound(maxAt, 4);
    }
  }

  return sorted.map((kf, idx) => {
    const isLast = idx === sorted.length - 1;
    if (isLast) {
      return { id: kf.id, at: kf.at, value: kf.value };
    }
    return {
      id: kf.id,
      at: kf.at,
      value: kf.value,
      curve: sanitizeHoverMotionCurve(kf.curve, { kind: "gsap", ease: "power2.out" }),
      ...(kf.slice ? { slice: kf.slice } : {}),
    };
  });
}

export function sanitizeHoverMotionConfig(config: HoverMotionConfig): HoverMotionConfig {
  const durationMs = Math.round(
    samplerClamp(config.durationMs, SAMPLER_MIN_DURATION_MS, SAMPLER_MAX_DURATION_MS, 650),
  );
  const revealStart = samplerRound(
    samplerClamp(config.reveal?.start ?? 0.55, 0, 1 - SAMPLER_MIN_REVEAL_SPAN, 0.55),
    3,
  );
  const minRevealEnd = Math.min(1, samplerRound(revealStart + SAMPLER_MIN_REVEAL_SPAN, 3));
  const revealEnd = samplerRound(
    samplerClamp(config.reveal?.end ?? 0.95, minRevealEnd, 1, Math.max(minRevealEnd, 0.95)),
    3,
  );

  return {
    durationMs,
    growth: sanitizeGrowthTrack(config.growth),
    reveal: {
      start: revealStart,
      end: revealEnd,
      tracks: {
        opacity: sanitizeScalarTrack("opacity", config.reveal?.tracks?.opacity),
        offsetY: sanitizeScalarTrack("offsetY", config.reveal?.tracks?.offsetY),
        revealHeight: sanitizeScalarTrack("revealHeight", config.reveal?.tracks?.revealHeight),
        gap: sanitizeScalarTrack("gap", config.reveal?.tracks?.gap),
      },
    },
  };
}

export function sampleGrowthTrack(
  track: readonly HoverMotionGrowthKeyframe[],
  progress: number,
  fallbackEval?: GsapEaseFallback,
): HoverMotionSize {
  if (track.length === 0) return { width: 220, height: 220 };
  const t = samplerClamp(progress, 0, 1, 0);
  if (track.length === 1 || t <= track[0].at) {
    return { width: track[0].width, height: track[0].height };
  }
  const last = track[track.length - 1];
  if (t >= last.at) {
    return { width: last.width, height: last.height };
  }

  for (let i = 0; i < track.length - 1; i++) {
    const a = track[i];
    const b = track[i + 1];
    if (t <= b.at + 1e-9) {
      const span = b.at - a.at;
      const localU = span > 1e-9 ? samplerClamp((t - a.at) / span, 0, 1, 0) : 0;
      if (a.slice) {
        const parentU = a.slice.u0 + localU * (a.slice.u1 - a.slice.u0);
        const p = evalHoverMotionCurve(a.slice.curve, parentU, fallbackEval);
        return {
          width: Math.max(SAMPLER_MIN_RENDER_DIMENSION_PX, a.slice.fromWidth + (a.slice.toWidth - a.slice.fromWidth) * p),
          height: Math.max(SAMPLER_MIN_RENDER_DIMENSION_PX, a.slice.fromHeight + (a.slice.toHeight - a.slice.fromHeight) * p),
        };
      }
      const p = evalHoverMotionCurve(a.curve, localU, fallbackEval);
      return {
        width: Math.max(SAMPLER_MIN_RENDER_DIMENSION_PX, a.width + (b.width - a.width) * p),
        height: Math.max(SAMPLER_MIN_RENDER_DIMENSION_PX, a.height + (b.height - a.height) * p),
      };
    }
  }

  return { width: last.width, height: last.height };
}

export function sampleScalarTrack(
  track: readonly HoverMotionScalarKeyframe[],
  relativeTime: number,
  fallbackEval?: GsapEaseFallback,
): number {
  if (track.length === 0) return 0;
  const t = samplerClamp(relativeTime, 0, 1, 0);
  if (track.length === 1 || t <= track[0].at) {
    return track[0].value;
  }
  const last = track[track.length - 1];
  if (t >= last.at) {
    return last.value;
  }

  for (let i = 0; i < track.length - 1; i++) {
    const a = track[i];
    const b = track[i + 1];
    if (t <= b.at + 1e-9) {
      const span = b.at - a.at;
      const localU = span > 1e-9 ? samplerClamp((t - a.at) / span, 0, 1, 0) : 0;
      if (a.slice) {
        const parentU = a.slice.u0 + localU * (a.slice.u1 - a.slice.u0);
        const p = evalHoverMotionCurve(a.slice.curve, parentU, fallbackEval);
        return a.slice.from + (a.slice.to - a.slice.from) * p;
      }
      const p = evalHoverMotionCurve(a.curve, localU, fallbackEval);
      return a.value + (b.value - a.value) * p;
    }
  }

  return last.value;
}

/**
 * Pure normalized sampler shared by authoring, live preview, GSAP runtime,
 * and additional export targets (CSS, Tailwind, Anime.js, Motion).
 */
export function sampleHoverMotion(
  config: HoverMotionConfig,
  progress: number,
  fallbackEval?: GsapEaseFallback,
): HoverMotionSample {
  const t = samplerClamp(progress, 0, 1, 0);
  const size = sampleGrowthTrack(config.growth, t, fallbackEval);

  const { start, end, tracks } = config.reveal;
  let relT: number;
  if (t <= start) {
    relT = 0;
  } else if (t >= end) {
    relT = 1;
  } else {
    const span = end - start;
    relT = span > 1e-9 ? samplerClamp((t - start) / span, 0, 1, 0) : 1;
  }

  const opacity = samplerClamp(sampleScalarTrack(tracks.opacity, relT, fallbackEval), 0, 1, 0);
  const offsetY = sampleScalarTrack(tracks.offsetY, relT, fallbackEval);
  const revealHeight = samplerClamp(
    sampleScalarTrack(tracks.revealHeight, relT, fallbackEval),
    0,
    1,
    0,
  );
  const gap = Math.max(0, sampleScalarTrack(tracks.gap, relT, fallbackEval));

  return {
    progress: t,
    width: size.width,
    height: size.height,
    opacity,
    offsetY,
    revealHeight,
    gap,
    isRevealed: opacity > 0.02 && revealHeight > 0.02,
  };
}

/**
 * Samples the motion config across evenly spaced normalized timestamps in [0, 1].
 * Designed for downstream exporters (CSS keyframes, Tailwind, Anime.js, Motion).
 */
export function sampleHoverMotionSeries(
  config: HoverMotionConfig,
  steps = 60,
  fallbackEval?: GsapEaseFallback,
): HoverMotionSample[] {
  const count = Math.max(1, Math.round(steps));
  const samples: HoverMotionSample[] = [];
  for (let i = 0; i <= count; i++) {
    samples.push(sampleHoverMotion(config, i / count, fallbackEval));
  }
  return samples;
}
