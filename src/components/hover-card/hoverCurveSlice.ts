import { normalize, segments, Y_MAX, Y_MIN, type Curve, type Seg, type V } from "../easing";
import { evalHoverMotionCurve, type HoverMotionCurve } from "./hoverMotionSampler";

interface CurveSlice {
  curve: HoverMotionCurve;
  u0: number;
  u1: number;
}

function mix(a: V, b: V, t: number): V {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function split([a, b, c, d]: Seg, t: number): [Seg, Seg] {
  const ab = mix(a, b, t);
  const bc = mix(b, c, t);
  const cd = mix(c, d, t);
  const left = mix(ab, bc, t);
  const right = mix(bc, cd, t);
  const point = mix(left, right, t);
  return [[a, ab, left, point], [point, right, cd, d]];
}

function parameterAt(segment: Seg, x: number): number {
  if (x <= segment[0].x) return 0;
  if (x >= segment[3].x) return 1;
  const [a, b, c, d] = segment;
  let lo = 0;
  let hi = 1;
  for (let step = 0; step < 36; step++) {
    const t = (lo + hi) / 2;
    const u = 1 - t;
    const value = u ** 3 * a.x + 3 * u ** 2 * t * b.x + 3 * u * t ** 2 * c.x + t ** 3 * d.x;
    if (value < x) lo = t;
    else hi = t;
  }
  return (lo + hi) / 2;
}

function clipBezier(curve: Curve, start: number, end: number, project: (point: V) => V): Curve {
  const result: Curve = [];
  for (const segment of segments(curve)) {
    if (start >= segment[3].x || end <= segment[0].x) continue;
    const from = parameterAt(segment, start);
    const to = parameterAt(segment, end);
    const [left] = split(segment, to);
    const [, [a, b, c, d]] = split(left, from / to);
    const previous = result[result.length - 1];
    if (previous) previous.o = project(b);
    else result.push({ ...project(a), o: project(b) });
    result.push({ ...project(d), i: project(c) });
  }
  return result;
}

function approximatePreset(sample: (x: number) => number): Curve {
  const intervals = 8;
  const handle = 1 / (3 * intervals);
  const epsilon = 0.0001;
  return Array.from({ length: intervals + 1 }, (_, index) => {
    const x = index / intervals;
    const y = sample(x);
    const left = Math.max(0, x - epsilon);
    const right = Math.min(1, x + epsilon);
    const slope = (sample(right) - sample(left)) / (right - left);
    return {
      x, y,
      ...(index > 0 ? { i: { x: x - handle, y: y - slope * handle } } : {}),
      ...(index < intervals ? { o: { x: x + handle, y: y + slope * handle } } : {}),
    };
  });
}

/** Expresses the preserved interval in the curve editor's local time and progress. */
export function curveFromSlice({ curve, u0, u1 }: CurveSlice): Curve | null {
  const first = evalHoverMotionCurve(curve, u0);
  const spanY = evalHoverMotionCurve(curve, u1) - first;
  const spanX = u1 - u0;
  if (spanX <= 0 || Math.abs(spanY) < 1e-7) return null;

  const project = ({ x, y }: V): V => ({ x: (x - u0) / spanX, y: (y - first) / spanY });
  const points = curve.kind === "bezier"
    ? clipBezier(curve.points, u0, u1, project)
    : approximatePreset((x) => (evalHoverMotionCurve(curve, u0 + x * spanX) - first) / spanY);
  if (points.length < 2) return null;

  const outsideEditor = points.some((point, index) =>
    (index > 0 && point.x - points[index - 1].x < 0.02) ||
    [point, point.i, point.o].some((part) => part && (part.y < Y_MIN - 1e-6 || part.y > Y_MAX + 1e-6)),
  );
  return outsideEditor ? null : normalize(points);
}
