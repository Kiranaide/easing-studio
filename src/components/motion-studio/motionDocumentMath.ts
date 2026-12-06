import { f, normalize, segments, type Anchor, type Curve, type V } from "../easing";

export interface MotionVec2 {
  x: number;
  y: number;
}

export interface MotionPathPoint {
  id?: string;
  x: number;
  y: number;
  /** Absolute in-handle coordinates in layer local space. */
  inHandle?: MotionVec2;
  /** Absolute out-handle coordinates in layer local space. */
  outHandle?: MotionVec2;
}

export interface MotionPath {
  points: MotionPathPoint[];
  closed: boolean;
}

export interface MotionTransform2D {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  pivotX: number;
  pivotY: number;
}

/** 2D affine matrix [a, b, c, d, e, f] matching SVG matrix(a b c d e f). */
export interface MotionMatrix2D {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

export interface MotionRectBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface MotionWorldBounds extends MotionRectBounds {
  corners: [MotionVec2, MotionVec2, MotionVec2, MotionVec2];
}

export interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

export const MOTION_EPSILON = 1e-6;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/* ---------- 2D Transform & Bounds ---------- */

/**
 * Computes the 2D affine transform matrix for a layer:
 * translate(x, y) * rotate(rotationDeg) * scale(scaleX, scaleY) * translate(-pivotX, -pivotY)
 */
export function getLayerTransformMatrix(t: MotionTransform2D): MotionMatrix2D {
  const rad = (t.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const a = cos * t.scaleX;
  const b = sin * t.scaleX;
  const c = -sin * t.scaleY;
  const d = cos * t.scaleY;

  const e = t.x - (a * t.pivotX + c * t.pivotY);
  const fVal = t.y - (b * t.pivotX + d * t.pivotY);

  return { a, b, c, d, e, f: fVal };
}

export function multiplyMatrices(m1: MotionMatrix2D, m2: MotionMatrix2D): MotionMatrix2D {
  return {
    a: m1.a * m2.a + m1.c * m2.b,
    b: m1.b * m2.a + m1.d * m2.b,
    c: m1.a * m2.c + m1.c * m2.d,
    d: m1.b * m2.c + m1.d * m2.d,
    e: m1.a * m2.e + m1.c * m2.f + m1.e,
    f: m1.b * m2.e + m1.d * m2.f + m1.f,
  };
}

export function applyMatrixToPoint(m: MotionMatrix2D, p: MotionVec2): MotionVec2 {
  return {
    x: m.a * p.x + m.c * p.y + m.e,
    y: m.b * p.x + m.d * p.y + m.f,
  };
}

export function getLayerSvgTransform(t: MotionTransform2D): string {
  const m = getLayerTransformMatrix(t);
  return `matrix(${f(m.a)} ${f(m.b)} ${f(m.c)} ${f(m.d)} ${f(m.e)} ${f(m.f)})`;
}

export function getLayerCssTransform(t: MotionTransform2D): string {
  const m = getLayerTransformMatrix(t);
  return `matrix(${f(m.a)}, ${f(m.b)}, ${f(m.c)}, ${f(m.d)}, ${f(m.e)}, ${f(m.f)})`;
}

export function makeRectBounds(minX: number, minY: number, maxX: number, maxY: number): MotionRectBounds {
  const x = Math.min(minX, maxX);
  const y = Math.min(minY, maxY);
  const width = Math.max(0, Math.abs(maxX - minX));
  const height = Math.max(0, Math.abs(maxY - minY));
  return {
    x,
    y,
    width,
    height,
    minX: x,
    minY: y,
    maxX: x + width,
    maxY: y + height,
  };
}

export function transformRectBounds(local: MotionRectBounds, matrix: MotionMatrix2D): MotionWorldBounds {
  const corners: [MotionVec2, MotionVec2, MotionVec2, MotionVec2] = [
    applyMatrixToPoint(matrix, { x: local.minX, y: local.minY }),
    applyMatrixToPoint(matrix, { x: local.maxX, y: local.minY }),
    applyMatrixToPoint(matrix, { x: local.maxX, y: local.maxY }),
    applyMatrixToPoint(matrix, { x: local.minX, y: local.maxY }),
  ];

  let minX = corners[0].x;
  let minY = corners[0].y;
  let maxX = corners[0].x;
  let maxY = corners[0].y;

  for (let i = 1; i < corners.length; i++) {
    const pt = corners[i];
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }

  return {
    ...makeRectBounds(minX, minY, maxX, maxY),
    corners,
  };
}

/* ---------- Path Operations & SVG Conversion ---------- */

export function arePathsCompatible(a: MotionPath, b: MotionPath): boolean {
  return a.closed === b.closed && a.points.length === b.points.length && a.points.length >= 1;
}

export function cloneMotionPath(path: MotionPath): MotionPath {
  return {
    closed: path.closed,
    points: path.points.map((pt) => ({
      ...(pt.id !== undefined ? { id: pt.id } : {}),
      x: pt.x,
      y: pt.y,
      ...(pt.inHandle ? { inHandle: { x: pt.inHandle.x, y: pt.inHandle.y } } : {}),
      ...(pt.outHandle ? { outHandle: { x: pt.outHandle.x, y: pt.outHandle.y } } : {}),
    })),
  };
}

function interpolateOptionalHandle(
  handleA: MotionVec2 | undefined,
  anchorA: MotionVec2,
  handleB: MotionVec2 | undefined,
  anchorB: MotionVec2,
  t: number,
): MotionVec2 | undefined {
  if (!handleA && !handleB) return undefined;
  const a = handleA ?? anchorA;
  const b = handleB ?? anchorB;
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
  };
}

export function interpolatePath(a: MotionPath, b: MotionPath, t: number): MotionPath {
  if (!arePathsCompatible(a, b)) {
    return cloneMotionPath(t < 0.5 ? a : b);
  }
  return {
    closed: a.closed,
    points: a.points.map((pa, index) => {
      const pb = b.points[index];
      const inHandle = interpolateOptionalHandle(pa.inHandle, pa, pb.inHandle, pb, t);
      const outHandle = interpolateOptionalHandle(pa.outHandle, pa, pb.outHandle, pb, t);
      return {
        ...(pa.id !== undefined ? { id: pa.id } : {}),
        x: lerp(pa.x, pb.x, t),
        y: lerp(pa.y, pb.y, t),
        ...(inHandle ? { inHandle } : {}),
        ...(outHandle ? { outHandle } : {}),
      };
    }),
  };
}

export function pathToSvgD(path: MotionPath): string {
  const { points, closed } = path;
  if (points.length === 0) return "";

  const first = points[0];
  const cmds: string[] = [`M ${f(first.x)} ${f(first.y)}`];

  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    if (prev.outHandle || curr.inHandle) {
      const cp1 = prev.outHandle ?? prev;
      const cp2 = curr.inHandle ?? curr;
      cmds.push(`C ${f(cp1.x)} ${f(cp1.y)} ${f(cp2.x)} ${f(cp2.y)} ${f(curr.x)} ${f(curr.y)}`);
    } else {
      cmds.push(`L ${f(curr.x)} ${f(curr.y)}`);
    }
  }

  if (closed && points.length > 1) {
    const last = points[points.length - 1];
    if (last.outHandle || first.inHandle) {
      const cp1 = last.outHandle ?? last;
      const cp2 = first.inHandle ?? first;
      cmds.push(`C ${f(cp1.x)} ${f(cp1.y)} ${f(cp2.x)} ${f(cp2.y)} ${f(first.x)} ${f(first.y)}`);
    }
    cmds.push("Z");
  }

  return cmds.join(" ");
}

export function getPathLocalBounds(path: MotionPath): MotionRectBounds {
  if (path.points.length === 0) {
    return makeRectBounds(0, 0, 0, 0);
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const include = (pt: MotionVec2 | undefined) => {
    if (!pt) return;
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  };

  for (const pt of path.points) {
    include(pt);
    include(pt.inHandle);
    include(pt.outHandle);
  }

  return makeRectBounds(minX, minY, maxX, maxY);
}

/** Procedural SVG path helper for a rounded rectangle in local [0..width, 0..height]. */
export function rectToSvgD(width: number, height: number, cornerRadius = 0): string {
  const w = Math.max(0, width);
  const h = Math.max(0, height);
  const r = clamp(cornerRadius, 0, Math.min(w, h) / 2);
  if (r <= MOTION_EPSILON) {
    return `M 0 0 H ${f(w)} V ${f(h)} H 0 Z`;
  }
  return [
    `M ${f(r)} 0`,
    `H ${f(w - r)}`,
    `A ${f(r)} ${f(r)} 0 0 1 ${f(w)} ${f(r)}`,
    `V ${f(h - r)}`,
    `A ${f(r)} ${f(r)} 0 0 1 ${f(w - r)} ${f(h)}`,
    `H ${f(r)}`,
    `A ${f(r)} ${f(r)} 0 0 1 0 ${f(h - r)}`,
    `V ${f(r)}`,
    `A ${f(r)} ${f(r)} 0 0 1 ${f(r)} 0`,
    "Z",
  ].join(" ");
}

/** Procedural SVG path helper for an ellipse in local [0..width, 0..height]. */
export function ellipseToSvgD(width: number, height: number): string {
  const rx = Math.max(0, width) / 2;
  const ry = Math.max(0, height) / 2;
  if (rx <= MOTION_EPSILON || ry <= MOTION_EPSILON) return "";
  const cx = rx;
  const cy = ry;
  return `M ${f(cx - rx)} ${f(cy)} A ${f(rx)} ${f(ry)} 0 1 0 ${f(cx + rx)} ${f(cy)} A ${f(rx)} ${f(ry)} 0 1 0 ${f(cx - rx)} ${f(cy)} Z`;
}

/* ---------- Color Parsing & Interpolation ---------- */

const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const RGBA_RE = /^rgba?\(\s*([+-]?\d*\.?\d+)\s*,\s*([+-]?\d*\.?\d+)\s*,\s*([+-]?\d*\.?\d+)(?:\s*,\s*([+-]?\d*\.?\d+))?\s*\)$/i;

export function parseColor(input: string): RgbaColor | null {
  const trimmed = input.trim().toLowerCase();
  if (trimmed === "none" || trimmed === "transparent") {
    return { r: 0, g: 0, b: 0, a: 0 };
  }

  const hexMatch = HEX_RE.exec(trimmed);
  if (hexMatch) {
    const hex = hexMatch[1];
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : 1;
      return { r, g, b, a };
    }
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
    return { r, g, b, a };
  }

  const rgbaMatch = RGBA_RE.exec(trimmed);
  if (rgbaMatch) {
    const r = clamp(Number(rgbaMatch[1]), 0, 255);
    const g = clamp(Number(rgbaMatch[2]), 0, 255);
    const b = clamp(Number(rgbaMatch[3]), 0, 255);
    const a = rgbaMatch[4] !== undefined ? clamp(Number(rgbaMatch[4]), 0, 1) : 1;
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b) && Number.isFinite(a)) {
      return { r, g, b, a };
    }
  }

  return null;
}

function toHexByte(n: number): string {
  return clamp(Math.round(n), 0, 255).toString(16).padStart(2, "0");
}

export function formatColor(color: RgbaColor): string {
  const a = clamp(color.a, 0, 1);
  if (a <= 0.0005) return "transparent";
  const r = clamp(Math.round(color.r), 0, 255);
  const g = clamp(Math.round(color.g), 0, 255);
  const b = clamp(Math.round(color.b), 0, 255);
  if (a >= 0.9995) {
    return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
  }
  return `rgba(${r}, ${g}, ${b}, ${+a.toFixed(3)})`;
}

export function interpolateColor(from: string, to: string, t: number): string {
  const ca = parseColor(from);
  const cb = parseColor(to);
  if (!ca || !cb) {
    return t < 0.5 ? from : to;
  }

  // Avoid fading through muddy black when interpolating to/from transparent.
  const aEmpty = ca.a <= 0.0005;
  const bEmpty = cb.a <= 0.0005;
  if (aEmpty && bEmpty) return "transparent";

  const ar = aEmpty ? cb.r : ca.r;
  const ag = aEmpty ? cb.g : ca.g;
  const ab = aEmpty ? cb.b : ca.b;
  const br = bEmpty ? ca.r : cb.r;
  const bg = bEmpty ? ca.g : cb.g;
  const bb = bEmpty ? ca.b : cb.b;

  return formatColor({
    r: clamp(lerp(ar, br, t), 0, 255),
    g: clamp(lerp(ag, bg, t), 0, 255),
    b: clamp(lerp(ab, bb, t), 0, 255),
    a: clamp(lerp(ca.a, cb.a, t), 0, 1),
  });
}

/* ---------- Easing Curve Slicing & Comparison ---------- */

function lerpV(a: V, b: V, t: number): V {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
}

function bez1D(a: number, b: number, c: number, d: number, t: number): number {
  const u = 1 - t;
  return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
}

/**
 * Splits a normalized easing curve at splitX in (0, 1) using de Casteljau subdivision,
 * returning normalized left and right sub-curves that preserve the original motion profile.
 */
export function splitCurveAt(curve: Curve, splitX: number): { left: Curve; right: Curve } | null {
  if (curve.length < 2 || !Number.isFinite(splitX) || splitX <= 0.001 || splitX >= 0.999) {
    return null;
  }

  const segs = segments(curve);
  let segIndex = segs.findIndex(([, , , p3]) => splitX <= p3.x + 1e-9);
  if (segIndex === -1) segIndex = segs.length - 1;
  const [P0, P1, P2, P3] = segs[segIndex];

  let lo = 0;
  let hi = 1;
  for (let iter = 0; iter < 32; iter++) {
    const mid = (lo + hi) / 2;
    if (bez1D(P0.x, P1.x, P2.x, P3.x, mid) < splitX) lo = mid;
    else hi = mid;
  }
  const u = (lo + hi) / 2;

  const A = lerpV(P0, P1, u);
  const B = lerpV(P1, P2, u);
  const C = lerpV(P2, P3, u);
  const D = lerpV(A, B, u);
  const E = lerpV(B, C, u);
  const M = lerpV(D, E, u);

  const ySplit = M.y;
  if (Math.abs(ySplit) < 1e-3 || Math.abs(1 - ySplit) < 1e-3) {
    return null;
  }

  const mapPoint = (pt: V, ox: number, sx: number, oy: number, sy: number): V => ({
    x: (pt.x - ox) / sx,
    y: (pt.y - oy) / sy,
  });

  const remapAnchor = (a: Anchor, ox: number, sx: number, oy: number, sy: number): Anchor => ({
    ...mapPoint(a, ox, sx, oy, sy),
    ...(a.i ? { i: mapPoint(a.i, ox, sx, oy, sy) } : {}),
    ...(a.o ? { o: mapPoint(a.o, ox, sx, oy, sy) } : {}),
  });

  const startAnchor = curve[segIndex];
  const endAnchor = curve[segIndex + 1];

  const rawLeft: Anchor[] = [
    ...curve.slice(0, segIndex).map((a) => structuredClone(a)),
    {
      x: startAnchor.x,
      y: startAnchor.y,
      ...(startAnchor.i ? { i: { x: startAnchor.i.x, y: startAnchor.i.y } } : {}),
      o: A,
    },
    { x: M.x, y: M.y, i: D },
  ];

  const rawRight: Anchor[] = [
    { x: M.x, y: M.y, o: E },
    {
      x: endAnchor.x,
      y: endAnchor.y,
      i: C,
      ...(endAnchor.o ? { o: { x: endAnchor.o.x, y: endAnchor.o.y } } : {}),
    },
    ...curve.slice(segIndex + 2).map((a) => structuredClone(a)),
  ];

  const left = normalize(rawLeft.map((a) => remapAnchor(a, 0, M.x, 0, ySplit)));
  const right = normalize(rawRight.map((a) => remapAnchor(a, M.x, 1 - M.x, ySplit, 1 - ySplit)));
  return { left, right };
}

export function curvesMatch(a: Curve, b: Curve, eps = 1e-3): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const pa = a[i];
    const pb = b[i];
    if (Math.abs(pa.x - pb.x) > eps || Math.abs(pa.y - pb.y) > eps) return false;
    if (Boolean(pa.i) !== Boolean(pb.i) || Boolean(pa.o) !== Boolean(pb.o)) return false;
    if (pa.i && pb.i && (Math.abs(pa.i.x - pb.i.x) > eps || Math.abs(pa.i.y - pb.i.y) > eps)) return false;
    if (pa.o && pb.o && (Math.abs(pa.o.x - pb.o.x) > eps || Math.abs(pa.o.y - pb.o.y) > eps)) return false;
  }
  return true;
}
