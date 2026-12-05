import {
  generateFxAnimeJs,
  generateFxGsap,
  generateFxMotion,
} from "./fxCode";
import type { FxProp } from "./FxDemos";

export type V = { x: number; y: number };
export type Anchor = V & { i?: V; o?: V }; // i = in-handle, o = out-handle (absolute coords)
export type Curve = Anchor[];

export type Prop =
  | "translateX"
  | "translateY"
  | "scale"
  | "rotate"
  | "opacity"
  | "borderRadius"
  | "skewX"
  | "blur"
  | "clipMask"
  | "textRise"
  | "textTracking"
  | "flipY"
  | "splitText"
  | "scrambleText"
  | "morphSvg"
  | "drawSvg"
  | "motionPath";

export type PropCategory = "basic" | "fx";

export type Format = "linear" | "keyframes" | "tw4" | "tw3" | "motion" | "gsap" | "animejs" | "ae" | "premiere";
export type GenOptions = { name: string; prop: Prop; duration: number; tolerance: number };

export type CssProp =
  | "transform"
  | "opacity"
  | "borderRadius"
  | "filter"
  | "clipPath"
  | "letterSpacing"
  | "strokeDashoffset"
  | "offsetDistance"
  | "d";

export type PropSpec = {
  id: Prop;
  label: string;
  category: PropCategory;
  cssProp: CssProp;
  formatCss: (y: number) => string;
  cssExtra?: string[];
  aeGroup: string;
  aeColumns: string[];
  aeRow: (y: number) => string[];
  premiereName: string;
  premiereValue: (y: number) => number;
  gsapTarget: string;
  animeTarget: string;
  motionKey: string;
  motionValue: (y: number) => number | string;
};

export type ExportFormatSpec = {
  id: Format;
  label: string;
  unit: string;
};

export const Y_MIN = -0.4;
export const Y_MAX = 1.4;

const AE_FPS = 60;
const PREMIERE_TICKS_PER_SECOND = 254016000000;
const PREMIERE_TICKS_PER_FRAME = PREMIERE_TICKS_PER_SECOND / AE_FPS;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export const f = (n: number) => String(+n.toFixed(3));
const f2 = (n: number) => String(+n.toFixed(2));
const cssDeclName = (cssProp: CssProp) => {
  if (cssProp === "borderRadius") return "border-radius";
  if (cssProp === "clipPath") return "clip-path";
  if (cssProp === "letterSpacing") return "letter-spacing";
  if (cssProp === "strokeDashoffset") return "stroke-dashoffset";
  if (cssProp === "offsetDistance") return "offset-distance";
  return cssProp;
};

export const cubic = (a: number, b: number, c: number, d: number): Curve => [
  { x: 0, y: 0, o: { x: a, y: b } },
  { x: 1, y: 1, i: { x: c, y: d } },
];

export const WAVY: Curve = [
  { x: 0, y: 0, o: { x: 0.25, y: 0 } },
  { x: 0.25, y: 1.03, i: { x: 0.09, y: 0.87 }, o: { x: 0.37, y: 1.13 } },
  { x: 0.61, y: 0.97, i: { x: 0.48, y: 1 }, o: { x: 0.75, y: 0.94 } },
  { x: 1, y: 1, i: { x: 0.9, y: 1 } },
];

const SPRING: Curve = [
  { x: 0, y: 0, o: { x: 0.12, y: 0.95 } },
  { x: 0.32, y: 1.18, i: { x: 0.2, y: 1.18 }, o: { x: 0.42, y: 1.18 } },
  { x: 0.58, y: 0.93, i: { x: 0.49, y: 0.93 }, o: { x: 0.66, y: 0.93 } },
  { x: 0.8, y: 1.02, i: { x: 0.72, y: 1.02 }, o: { x: 0.88, y: 1.02 } },
  { x: 1, y: 1, i: { x: 0.93, y: 1 } },
];

const BOUNCE: Curve = [
  { x: 0, y: 0, o: { x: 0.22, y: 0 } },
  { x: 0.36, y: 1, i: { x: 0.31, y: 0.52 }, o: { x: 0.41, y: 0.75 } },
  { x: 0.54, y: 0.75, i: { x: 0.47, y: 0.75 }, o: { x: 0.61, y: 0.75 } },
  { x: 0.72, y: 1, i: { x: 0.67, y: 0.75 }, o: { x: 0.76, y: 0.92 } },
  { x: 0.82, y: 0.92, i: { x: 0.79, y: 0.92 }, o: { x: 0.85, y: 0.92 } },
  { x: 0.91, y: 1, i: { x: 0.88, y: 0.92 }, o: { x: 0.94, y: 0.98 } },
  { x: 1, y: 1, i: { x: 0.97, y: 0.98 } },
];

const ELASTIC: Curve = [
  { x: 0, y: 0, o: { x: 0.08, y: 1.05 } },
  { x: 0.24, y: 1.28, i: { x: 0.15, y: 1.28 }, o: { x: 0.33, y: 1.28 } },
  { x: 0.46, y: 0.84, i: { x: 0.38, y: 0.84 }, o: { x: 0.54, y: 0.84 } },
  { x: 0.66, y: 1.08, i: { x: 0.59, y: 1.08 }, o: { x: 0.73, y: 1.08 } },
  { x: 0.84, y: 0.97, i: { x: 0.78, y: 0.97 }, o: { x: 0.9, y: 0.97 } },
  { x: 1, y: 1, i: { x: 0.95, y: 1 } },
];

/* ---------- curve editing (all immutable) ---------- */

/** Keeps handles inside their neighbours' x-range so the curve stays a function of time. */
export function normalize(c: Curve): Curve {
  const n = structuredClone(c);
  n.forEach((p, k) => {
    p.x = k === 0 ? 0 : k === n.length - 1 ? 1 : clamp(p.x, 0.02, 0.98);
    p.y = k === 0 ? 0 : k === n.length - 1 ? 1 : clamp(p.y, Y_MIN, Y_MAX);
    if (p.i && k > 0) {
      p.i.x = clamp(p.i.x, n[k - 1].x, p.x);
      p.i.y = clamp(p.i.y, Y_MIN, Y_MAX);
    }
    if (p.o && k < n.length - 1) {
      p.o.x = clamp(p.o.x, p.x, n[k + 1].x);
      p.o.y = clamp(p.o.y, Y_MIN, Y_MAX);
    }
  });
  return n;
}

export const PRESETS: { name: string; curve: Curve }[] = [
  { name: "Wavy", curve: normalize(WAVY) },
  { name: "Linear", curve: normalize(cubic(0, 0, 1, 1)) },
  { name: "Ease In-Out", curve: normalize(cubic(0.65, 0, 0.35, 1)) },
  { name: "Ease In", curve: normalize(cubic(0.7, 0, 0.84, 0)) },
  { name: "Ease Out", curve: normalize(cubic(0.33, 1, 0.68, 1)) },
  { name: "Snappy", curve: normalize(cubic(0.22, 1, 0.36, 1)) },
  { name: "Expo Out", curve: normalize(cubic(0.16, 1, 0.3, 1)) },
  { name: "Back Out", curve: normalize(cubic(0.34, 1.38, 0.64, 1)) },
  { name: "Anticipate", curve: normalize(cubic(0.68, -0.35, 0.27, 1.35)) },
  { name: "Spring", curve: normalize(SPRING) },
  { name: "Bounce", curve: normalize(BOUNCE) },
  { name: "Elastic", curve: normalize(ELASTIC) },
];

export const PROP_REGISTRY: Record<Prop, PropSpec> = {
  translateX: {
    id: "translateX",
    label: "Translate X",
    category: "basic",
    cssProp: "transform",
    formatCss: (y) => `translateX(${+(y * 240).toFixed(1)}px)`,
    aeGroup: "Transform\tPosition",
    aeColumns: ["Frame", "X pixels", "Y pixels", "Z pixels"],
    aeRow: (y) => [f2(960 + y * 240), "540", "0"],
    premiereName: "Position X",
    premiereValue: (y) => +(960 + y * 240).toFixed(2),
    gsapTarget: "x: 240",
    animeTarget: "translateX: 240",
    motionKey: "x",
    motionValue: (y) => +(y * 240).toFixed(1),
  },
  translateY: {
    id: "translateY",
    label: "Translate Y",
    category: "basic",
    cssProp: "transform",
    formatCss: (y) => `translateY(${+(y * 140).toFixed(1)}px)`,
    aeGroup: "Transform\tPosition",
    aeColumns: ["Frame", "X pixels", "Y pixels", "Z pixels"],
    aeRow: (y) => ["960", f2(540 + y * 140), "0"],
    premiereName: "Position Y",
    premiereValue: (y) => +(540 + y * 140).toFixed(2),
    gsapTarget: "y: 140",
    animeTarget: "translateY: 140",
    motionKey: "y",
    motionValue: (y) => +(y * 140).toFixed(1),
  },
  scale: {
    id: "scale",
    label: "Scale",
    category: "basic",
    cssProp: "transform",
    formatCss: (y) => `scale(${f(1 + y * 0.6)})`,
    aeGroup: "Transform\tScale",
    aeColumns: ["Frame", "X percent", "Y percent", "Z percent"],
    aeRow: (y) => {
      const pct = f2(100 + y * 60);
      return [pct, pct, "100"];
    },
    premiereName: "Scale",
    premiereValue: (y) => +(100 + y * 60).toFixed(2),
    gsapTarget: "scale: 1.6",
    animeTarget: "scale: 1.6",
    motionKey: "scale",
    motionValue: (y) => +(1 + y * 0.6).toFixed(3),
  },
  rotate: {
    id: "rotate",
    label: "Rotate",
    category: "basic",
    cssProp: "transform",
    formatCss: (y) => `rotate(${f(y * 90)}deg)`,
    aeGroup: "Transform\tRotation",
    aeColumns: ["Frame", "degrees"],
    aeRow: (y) => [f2(y * 90)],
    premiereName: "Rotation",
    premiereValue: (y) => +(y * 90).toFixed(2),
    gsapTarget: "rotation: 90",
    animeTarget: "rotate: 90",
    motionKey: "rotate",
    motionValue: (y) => +(y * 90).toFixed(2),
  },
  opacity: {
    id: "opacity",
    label: "Opacity",
    category: "basic",
    cssProp: "opacity",
    formatCss: (y) => f(clamp(y, 0, 1)),
    aeGroup: "Transform\tOpacity",
    aeColumns: ["Frame", "percent"],
    aeRow: (y) => [f2(clamp(y, 0, 1) * 100)],
    premiereName: "Opacity",
    premiereValue: (y) => +(clamp(y, 0, 1) * 100).toFixed(2),
    gsapTarget: "opacity: 1",
    animeTarget: "opacity: [0, 1]",
    motionKey: "opacity",
    motionValue: (y) => +clamp(y, 0, 1).toFixed(3),
  },
  borderRadius: {
    id: "borderRadius",
    label: "Radius",
    category: "basic",
    cssProp: "borderRadius",
    formatCss: (y) => `${+(Math.max(0, y) * 48).toFixed(1)}px`,
    aeGroup: "Effects\tRound Corners\tRadius",
    aeColumns: ["Frame", "pixels"],
    aeRow: (y) => [f2(Math.max(0, y) * 48)],
    premiereName: "Corner Radius",
    premiereValue: (y) => +(Math.max(0, y) * 48).toFixed(2),
    gsapTarget: "borderRadius: 48",
    animeTarget: "borderRadius: 48",
    motionKey: "borderRadius",
    motionValue: (y) => +(Math.max(0, y) * 48).toFixed(1),
  },
  skewX: {
    id: "skewX",
    label: "Skew X",
    category: "basic",
    cssProp: "transform",
    formatCss: (y) => `skewX(${f(y * 24)}deg)`,
    aeGroup: "Effects\tTransform\tSkew",
    aeColumns: ["Frame", "degrees"],
    aeRow: (y) => [f2(y * 24)],
    premiereName: "Skew",
    premiereValue: (y) => +(y * 24).toFixed(2),
    gsapTarget: "skewX: 24",
    animeTarget: "skewX: 24",
    motionKey: "skewX",
    motionValue: (y) => +(y * 24).toFixed(2),
  },
  blur: {
    id: "blur",
    label: "Blur",
    category: "basic",
    cssProp: "filter",
    formatCss: (y) => `blur(${+(Math.max(0, y) * 12).toFixed(2)}px)`,
    aeGroup: "Effects\tGaussian Blur\tBlurriness",
    aeColumns: ["Frame", "pixels"],
    aeRow: (y) => [f2(Math.max(0, y) * 12)],
    premiereName: "Blurriness",
    premiereValue: (y) => +(Math.max(0, y) * 12).toFixed(2),
    gsapTarget: 'filter: "blur(12px)"',
    animeTarget: 'filter: "blur(12px)"',
    motionKey: "filter",
    motionValue: (y) => `blur(${+(Math.max(0, y) * 12).toFixed(2)}px)`,
  },
  clipMask: {
    id: "clipMask",
    label: "Mask",
    category: "basic",
    cssProp: "clipPath",
    formatCss: (y) => `inset(0% ${+clamp((1 - y) * 100, 0, 100).toFixed(1)}% 0% 0% round 16px)`,
    aeGroup: "Effects\tLinear Wipe\tTransition Completion",
    aeColumns: ["Frame", "percent"],
    aeRow: (y) => [f2(clamp((1 - y) * 100, 0, 100))],
    premiereName: "Crop Right",
    premiereValue: (y) => +clamp((1 - y) * 100, 0, 100).toFixed(2),
    gsapTarget: 'clipPath: "inset(0% 0% 0% 0% round 16px)"',
    animeTarget: 'clipPath: ["inset(0% 100% 0% 0% round 16px)", "inset(0% 0% 0% 0% round 16px)"]',
    motionKey: "clipPath",
    motionValue: (y) => `inset(0% ${+clamp((1 - y) * 100, 0, 100).toFixed(1)}% 0% 0% round 16px)`,
  },
  textRise: {
    id: "textRise",
    label: "Text Mask",
    category: "basic",
    cssProp: "transform",
    formatCss: (y) => `translateY(${+((1 - y) * 110).toFixed(1)}%)`,
    aeGroup: "Transform\tPosition",
    aeColumns: ["Frame", "X pixels", "Y pixels", "Z pixels"],
    aeRow: (y) => ["960", f2(540 + (1 - y) * 110), "0"],
    premiereName: "Text Rise Y",
    premiereValue: (y) => +(540 + (1 - y) * 110).toFixed(2),
    gsapTarget: 'yPercent: 0',
    animeTarget: 'translateY: ["110%", "0%"]',
    motionKey: "y",
    motionValue: (y) => `${+((1 - y) * 110).toFixed(1)}%`,
  },
  textTracking: {
    id: "textTracking",
    label: "Tracking",
    category: "basic",
    cssProp: "letterSpacing",
    formatCss: (y) => `${+((1 - y) * 0.34 - 0.02).toFixed(3)}em`,
    aeGroup: "Text\tAnimator 1\tTracking Amount",
    aeColumns: ["Frame", "units"],
    aeRow: (y) => [f2((1 - y) * 120)],
    premiereName: "Tracking",
    premiereValue: (y) => +((1 - y) * 120).toFixed(2),
    gsapTarget: 'letterSpacing: "-0.02em"',
    animeTarget: 'letterSpacing: ["0.32em", "-0.02em"]',
    motionKey: "letterSpacing",
    motionValue: (y) => `${+((1 - y) * 0.34 - 0.02).toFixed(3)}em`,
  },
  flipY: {
    id: "flipY",
    label: "3D Flip",
    category: "basic",
    cssProp: "transform",
    formatCss: (y) => `perspective(600px) rotateY(${f(y * 180)}deg)`,
    aeGroup: "Transform\tY Rotation",
    aeColumns: ["Frame", "degrees"],
    aeRow: (y) => [f2(y * 180)],
    premiereName: "Y Rotation",
    premiereValue: (y) => +(y * 180).toFixed(2),
    gsapTarget: "rotationY: 180",
    animeTarget: "rotateY: 180",
    motionKey: "rotateY",
    motionValue: (y) => +(y * 180).toFixed(2),
  },
  splitText: {
    id: "splitText",
    label: "Split Text",
    category: "fx",
    cssProp: "transform",
    formatCss: (y) => `translateY(${+((1 - y) * 115).toFixed(1)}%)`,
    cssExtra: ["display: inline-block;", "animation-delay: calc(var(--i, 0) * 30ms);"],
    aeGroup: "Text\tAnimator 1\tPosition",
    aeColumns: ["Frame", "X pixels", "Y pixels"],
    aeRow: (y) => ["0", f2((1 - y) * 80)],
    premiereName: "Split Text Y",
    premiereValue: (y) => +((1 - y) * 80).toFixed(2),
    gsapTarget: "yPercent: 0, stagger: 0.03 /* SplitText chars */",
    animeTarget: 'translateY: ["115%", "0%"], delay: (_, i) => i * 28',
    motionKey: "y",
    motionValue: (y) => `${+((1 - y) * 115).toFixed(1)}%`,
  },
  scrambleText: {
    id: "scrambleText",
    label: "Scramble Text",
    category: "fx",
    cssProp: "opacity",
    formatCss: (y) => f(clamp(y, 0, 1)),
    cssExtra: ["/* Sample getComputedStyle(el).opacity as scramble progress (0..1) */"],
    aeGroup: "Text\tAnimator 1\tCharacter Offset",
    aeColumns: ["Frame", "value"],
    aeRow: (y) => [f2((1 - clamp(y, 0, 1)) * 26)],
    premiereName: "Scramble Progress",
    premiereValue: (y) => +(clamp(y, 0, 1) * 100).toFixed(2),
    gsapTarget: 'scrambleText: { text: "EASING STUDIO", chars: "upperCase" }',
    animeTarget: 'innerHTML: [0, 100] /* scramble progress */',
    motionKey: "opacity",
    motionValue: (y) => +clamp(y, 0, 1).toFixed(3),
  },
  morphSvg: {
    id: "morphSvg",
    label: "Morph SVG",
    category: "fx",
    cssProp: "d",
    formatCss: (y) =>
      y < 0.5
        ? 'path("M 110 32 L 123 79 L 165 55 L 141 97 L 188 110 L 141 123 L 165 165 L 123 141 L 110 188 L 97 141 L 55 165 L 79 123 L 32 110 L 79 97 L 55 55 L 97 79 Z")'
        : 'path("M 110 42 C 148 42 178 72 178 110 C 178 148 148 178 110 178 C 72 178 42 148 42 110 C 42 72 72 42 110 42 Z")',
    cssExtra: ["/* Apply to SVG <path> element with matching command count */"],
    aeGroup: "Contents\tShape 1\tPath Morph",
    aeColumns: ["Frame", "percent"],
    aeRow: (y) => [f2(y * 100)],
    premiereName: "Morph Progress",
    premiereValue: (y) => +(y * 100).toFixed(2),
    gsapTarget: 'morphSVG: "#target-shape"',
    animeTarget: 'd: "#target-shape" /* SVG morph */',
    motionKey: "d",
    motionValue: (y) =>
      y < 0.5
        ? "M 110 32 L 123 79 L 165 55 L 141 97 L 188 110 L 141 123 L 165 165 L 123 141 L 110 188 L 97 141 L 55 165 L 79 123 L 32 110 L 79 97 L 55 55 L 97 79 Z"
        : "M 110 42 C 148 42 178 72 178 110 C 178 148 148 178 110 178 C 72 178 42 148 42 110 C 42 72 72 42 110 42 Z",
  },
  drawSvg: {
    id: "drawSvg",
    label: "Draw SVG",
    category: "fx",
    cssProp: "strokeDashoffset",
    formatCss: (y) => f(100 - clamp(y, 0, 1) * 100),
    cssExtra: ["/* Set pathLength='100' on the <path> */", "stroke-dasharray: 100;"],
    aeGroup: "Contents\tTrim Paths 1\tEnd",
    aeColumns: ["Frame", "percent"],
    aeRow: (y) => [f2(clamp(y, 0, 1) * 100)],
    premiereName: "Stroke End",
    premiereValue: (y) => +(clamp(y, 0, 1) * 100).toFixed(2),
    gsapTarget: 'drawSVG: "0% 100%"',
    animeTarget: "strokeDashoffset: [100, 0]",
    motionKey: "pathLength",
    motionValue: (y) => +clamp(y, 0, 1).toFixed(3),
  },
  motionPath: {
    id: "motionPath",
    label: "Motion Path",
    category: "fx",
    cssProp: "offsetDistance",
    formatCss: (y) => `${+clamp(y * 100, 0, 100).toFixed(1)}%`,
    cssExtra: [
      'offset-path: path("M 28 122 C 108 14, 232 170, 312 58");',
      "offset-rotate: auto;",
    ],
    aeGroup: "Transform\tPosition",
    aeColumns: ["Frame", "percent"],
    aeRow: (y) => [f2(y * 100)],
    premiereName: "Path Progress",
    premiereValue: (y) => +(y * 100).toFixed(2),
    gsapTarget: 'motionPath: { path: "#motion-track", autoRotate: true }',
    animeTarget: 'offsetDistance: ["0%", "100%"]',
    motionKey: "offsetDistance",
    motionValue: (y) => `${+clamp(y * 100, 0, 100).toFixed(1)}%`,
  },
};

export const PROP_LIST: PropSpec[] = [
  PROP_REGISTRY.translateX,
  PROP_REGISTRY.translateY,
  PROP_REGISTRY.scale,
  PROP_REGISTRY.rotate,
  PROP_REGISTRY.opacity,
  PROP_REGISTRY.borderRadius,
  PROP_REGISTRY.skewX,
  PROP_REGISTRY.blur,
  PROP_REGISTRY.clipMask,
  PROP_REGISTRY.textRise,
  PROP_REGISTRY.textTracking,
  PROP_REGISTRY.flipY,
  PROP_REGISTRY.splitText,
  PROP_REGISTRY.scrambleText,
  PROP_REGISTRY.morphSvg,
  PROP_REGISTRY.drawSvg,
  PROP_REGISTRY.motionPath,
];

export const BASIC_PROPS: PropSpec[] = PROP_LIST.filter((p) => p.category === "basic");
export const FX_PROPS: PropSpec[] = PROP_LIST.filter((p) => p.category === "fx");

export const EXPORT_FORMATS: ExportFormatSpec[] = [
  { id: "linear", label: "linear()", unit: "stops" },
  { id: "keyframes", label: "Keyframes", unit: "keyframes" },
  { id: "tw4", label: "Tailwind v4", unit: "stops" },
  { id: "tw3", label: "Tailwind v3", unit: "stops" },
  { id: "motion", label: "Motion", unit: "segments" },
  { id: "gsap", label: "GSAP", unit: "segments" },
  { id: "animejs", label: "Anime.js", unit: "stops" },
  { id: "ae", label: "After Effects", unit: "frames" },
  { id: "premiere", label: "Premiere Pro", unit: "frames" },
];

export function moveAnchor(c: Curve, k: number, x: number, y: number): Curve {
  if (k <= 0 || k >= c.length - 1) return c; // endpoints are locked to (0,0) and (1,1)
  const n = structuredClone(c);
  const p = n[k];
  const nx = clamp(x, n[k - 1].x + 0.02, n[k + 1].x - 0.02);
  const ny = clamp(y, Y_MIN, Y_MAX);
  const dx = nx - p.x;
  const dy = ny - p.y;
  p.x = nx;
  p.y = ny;
  for (const h of [p.i, p.o]) if (h) { h.x += dx; h.y += dy; }
  return normalize(n);
}

export function moveHandle(c: Curve, k: number, t: "i" | "o", x: number, y: number): Curve {
  const n = structuredClone(c);
  const h = n[k][t];
  if (!h) return c;
  h.x = x;
  h.y = y;
  return normalize(n);
}

/** Splits the widest segment at t = 0.5 (de Casteljau), so the curve shape doesn't change. */
export function addPoint(c: Curve): Curve {
  const s = segments(c);
  let k = 0;
  let w = 0;
  s.forEach(([a, , , d], i) => { if (d.x - a.x > w) { w = d.x - a.x; k = i; } });
  const n = structuredClone(c);
  const [P0, P1, P2, P3] = segments(n)[k];
  const m = (a: V, b: V): V => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const A = m(P0, P1), B = m(P1, P2), C = m(P2, P3), D = m(A, B), E = m(B, C), M = m(D, E);
  n[k].o = A;
  n[k + 1].i = C;
  n.splice(k + 1, 0, { x: M.x, y: M.y, i: D, o: E });
  return normalize(n);
}

/** Inserts an interior anchor at (x, y) with smooth horizontal handles. */
export function insertPointAt(c: Curve, x: number, y: number): Curve {
  const nx = clamp(x, 0.03, 0.97);
  const ny = clamp(y, Y_MIN, Y_MAX);

  if (c.some((p) => Math.abs(p.x - nx) < 0.025)) {
    return c;
  }

  let idx = 1;
  while (idx < c.length && c[idx].x < nx) {
    idx++;
  }

  const n = structuredClone(c);
  const prev = n[idx - 1];
  const next = n[idx];
  const dxPrev = nx - prev.x;
  const dxNext = next.x - nx;

  if (prev.o && prev.o.x > nx) {
    prev.o = {
      x: prev.x + dxPrev * 0.45,
      y: clamp(prev.o.y, Y_MIN, Y_MAX),
    };
  }
  if (next.i && next.i.x < nx) {
    next.i = {
      x: next.x - dxNext * 0.45,
      y: clamp(next.i.y, Y_MIN, Y_MAX),
    };
  }

  const inserted: Anchor = {
    x: nx,
    y: ny,
    i: { x: nx - dxPrev * 0.35, y: ny },
    o: { x: nx + dxNext * 0.35, y: ny },
  };

  n.splice(idx, 0, inserted);
  return normalize(n);
}

export function removePoint(c: Curve, k: number): Curve {
  if (c.length <= 2 || k <= 0 || k >= c.length - 1) return c;
  const n = structuredClone(c);
  n.splice(k, 1);
  return normalize(n);
}

/** Point reflection: ease-in <-> ease-out. */
export function flip(c: Curve): Curve {
  const r = (v?: V): V | undefined => (v ? { x: 1 - v.x, y: 1 - v.y } : undefined);
  return normalize([...c].reverse().map((p) => ({ ...r(p)!, i: r(p.o), o: r(p.i) })));
}

/* ---------- evaluation ---------- */

export type Seg = [V, V, V, V];
export const segments = (c: Curve): Seg[] =>
  c.slice(0, -1).map((p, k) => [p, p.o ?? p, c[k + 1].i ?? c[k + 1], c[k + 1]]);

const bez = (a: number, b: number, c: number, d: number, t: number) => {
  const u = 1 - t;
  return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
};

/** y for a given x: bisection on t, valid because handle x is clamped (x(t) is monotonic). */
export function yAt(c: Curve, x: number): number {
  for (const s of segments(c)) {
    if (x <= s[3].x + 1e-9) {
      let lo = 0;
      let hi = 1;
      for (let n = 0; n < 30; n++) {
        const m = (lo + hi) / 2;
        if (bez(s[0].x, s[1].x, s[2].x, s[3].x, m) < x) lo = m;
        else hi = m;
      }
      return bez(s[0].y, s[1].y, s[2].y, s[3].y, (lo + hi) / 2);
    }
  }
  return c[c.length - 1].y;
}

/* ---------- export ---------- */

export type Pt = [number, number];
export function rdp(a: Pt[], eps: number): Pt[] {
  if (a.length < 3) return a;
  const [x1, y1] = a[0];
  const [x2, y2] = a[a.length - 1];
  const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
  let max = 0, idx = 0;
  for (let i = 1; i < a.length - 1; i++) {
    const d = Math.abs(dy * (a[i][0] - x1) - dx * (a[i][1] - y1)) / len;
    if (d > max) { max = d; idx = i; }
  }
  if (max <= eps) return [a[0], a[a.length - 1]];
  return [...rdp(a.slice(0, idx + 1), eps).slice(0, -1), ...rdp(a.slice(idx), eps)];
}

/** Samples the curve and simplifies it into a CSS linear() easing. */
export function linearEasing(c: Curve, tolerance: number) {
  const pts: Pt[] = [];
  for (let n = 0; n <= 240; n++) pts.push([n / 240, yAt(c, n / 240)]);
  const r = rdp(pts, tolerance);
  const css =
    "linear(" +
    r.map(([x, y], i) => (i === 0 || i === r.length - 1 ? f(y) : `${f(y)} ${f(x * 100)}%`)).join(", ") +
    ")";
  return { css, stops: r.length };
}

/** One exact cubic-bezier() per segment, normalised to the segment's own box. */
export function keyframes(c: Curve) {
  const ks = segments(c).map(([a, b, cc, d]) => {
    const dx = d.x - a.x, dy = d.y - a.y;
    const easing =
      Math.abs(dy) < 1e-3
        ? "linear"
        : `cubic-bezier(${[(b.x - a.x) / dx, (b.y - a.y) / dy, (cc.x - a.x) / dx, (cc.y - a.y) / dy].map(f).join(", ")})`;
    return { x: a.x, y: a.y, easing };
  });
  return [...ks, { x: 1, y: c[c.length - 1].y, easing: undefined as string | undefined }];
}

function makeKeyframe(spec: PropSpec, y: number, extra?: { offset?: number; easing?: string }): Keyframe {
  const frame: Keyframe = { [spec.cssProp]: spec.formatCss(y) };
  if (extra?.offset !== undefined) frame.offset = extra.offset;
  if (extra?.easing !== undefined) frame.easing = extra.easing;
  return frame;
}

/** Keyframes + options for element.animate(), so the preview matches the export. */
export function toWaapi(c: Curve, prop: Prop, mode: "linear" | "keyframes", tolerance: number) {
  const spec = PROP_REGISTRY[prop];
  if (mode === "keyframes") {
    return {
      frames: keyframes(c).map((k) => makeKeyframe(spec, k.y, { offset: k.x, easing: k.easing ?? "linear" })),
      easing: undefined as string | undefined,
    };
  }
  return {
    frames: [makeKeyframe(spec, 0), makeKeyframe(spec, 1)],
    easing: linearEasing(c, tolerance).css,
  };
}

export function generate(c: Curve, o: GenOptions, format: Format): { code: string; count: number } {
  const n = (o.name || "wavy").replace(/[^a-z0-9-]/gi, "-").toLowerCase();
  const spec = PROP_REGISTRY[o.prop];
  const declProp = cssDeclName(spec.cssProp);
  const d = `${o.duration}ms`;

  if (format === "motion") {
    if (spec.category === "fx") {
      return generateFxMotion(spec.id as FxProp, c, o);
    }
    const sec = f(o.duration / 1000);
    const fmtVal = (val: number | string) => (typeof val === "string" ? JSON.stringify(val) : String(val));
    const segs = segments(c);
    if (c.length === 2) {
      const [, b, cc] = segs[0];
      const code = [
        'import { motion } from "motion/react";',
        "",
        "export function MotionDemo() {",
        "  return (",
        "    <motion.div",
        `      initial={{ ${spec.motionKey}: ${fmtVal(spec.motionValue(0))} }}`,
        `      animate={{ ${spec.motionKey}: ${fmtVal(spec.motionValue(1))} }}`,
        "      transition={{",
        `        duration: ${sec},`,
        `        ease: [${f(b.x)}, ${f(b.y)}, ${f(cc.x)}, ${f(cc.y)}],`,
        "      }}",
        "    />",
        "  );",
        "}",
      ].join("\n");
      return { code, count: 1 };
    }

    const ks = keyframes(c);
    const vals = ks.map((k) => fmtVal(spec.motionValue(k.y)));
    const times = ks.map((k) => f(k.x));
    const eases = segs.map(([a, b, cc, d]) => {
      const dx = d.x - a.x;
      const dy = d.y - a.y;
      if (Math.abs(dy) < 1e-3) return '"linear"';
      return `[${[(b.x - a.x) / dx, (b.y - a.y) / dy, (cc.x - a.x) / dx, (cc.y - a.y) / dy].map(f).join(", ")}]`;
    });
    const code = [
      'import { motion } from "motion/react";',
      "",
      "export function MotionDemo() {",
      "  return (",
      "    <motion.div",
      `      animate={{ ${spec.motionKey}: [${vals.join(", ")}] }}`,
      "      transition={{",
      `        duration: ${sec},`,
      `        times: [${times.join(", ")}],`,
      `        ease: [${eases.join(", ")}],`,
      "      }}",
      "    />",
      "  );",
      "}",
    ].join("\n");
    return { code, count: segs.length };
  }

  if (format === "gsap") {
    if (spec.category === "fx") {
      return generateFxGsap(spec.id as FxProp, c, o, n);
    }
    const segs = segments(c);
    const svgPath =
      `M${f(c[0].x)},${f(c[0].y)} ` +
      segs
        .map(([, b, cc, e]) => `C${f(b.x)},${f(b.y)} ${f(cc.x)},${f(cc.y)} ${f(e.x)},${f(e.y)}`)
        .join(" ");
    const sec = f(o.duration / 1000);
    const code = [
      'import gsap from "gsap";',
      'import { CustomEase } from "gsap/CustomEase";',
      "",
      "gsap.registerPlugin(CustomEase);",
      `CustomEase.create("${n}", "${svgPath}");`,
      "",
      `gsap.to(".${n}", {`,
      `  ${spec.gsapTarget},`,
      `  duration: ${sec},`,
      `  ease: "${n}",`,
      "});",
    ].join("\n");
    return { code, count: segs.length };
  }

  if (format === "animejs") {
    if (spec.category === "fx") {
      return generateFxAnimeJs(spec.id as FxProp, c, o, n);
    }
    if (c.length === 2) {
      const [, b, cc] = segments(c)[0];
      const easeExpr = `cubicBezier(${f(b.x)}, ${f(b.y)}, ${f(cc.x)}, ${f(cc.y)})`;
      const code = [
        'import { animate, cubicBezier } from "animejs";',
        "",
        `animate(".${n}", {`,
        `  ${spec.animeTarget},`,
        `  duration: ${o.duration},`,
        `  ease: ${easeExpr},`,
        "});",
      ].join("\n");
      return { code, count: 2 };
    }
    const { css: L, stops } = linearEasing(c, o.tolerance);
    const code = [
      'import { animate } from "animejs";',
      "",
      `animate(".${n}", {`,
      `  ${spec.animeTarget},`,
      `  duration: ${o.duration},`,
      `  ease: "${L}",`,
      "});",
    ].join("\n");
    return { code, count: stops };
  }

  if (format === "ae") {
    const totalFrames = Math.max(1, Math.round((o.duration / 1000) * AE_FPS));
    const rows: string[] = [];
    for (let frame = 0; frame <= totalFrames; frame++) {
      const t = frame / totalFrames;
      const y = yAt(c, t);
      rows.push(`\t${frame}\t${spec.aeRow(y).join("\t")}`);
    }
    const code = [
      "Adobe After Effects 8.0 Keyframe Data",
      "",
      `\tUnits Per Second\t${AE_FPS}`,
      "\tSource Width\t1920",
      "\tSource Height\t1080",
      "\tSource Pixel Aspect Ratio\t1",
      "\tComp Pixel Aspect Ratio\t1",
      "",
      spec.aeGroup,
      `\t${spec.aeColumns.join("\t")}`,
      ...rows,
      "",
      "End of Keyframe Data",
    ].join("\n");
    return { code, count: rows.length };
  }

  if (format === "premiere") {
    const totalFrames = Math.max(1, Math.round((o.duration / 1000) * AE_FPS));
    const entries: string[] = [];
    for (let frame = 0; frame <= totalFrames; frame++) {
      const t = frame / totalFrames;
      const y = yAt(c, t);
      const ticks = Math.round(frame * PREMIERE_TICKS_PER_FRAME);
      const val = spec.premiereValue(y);
      entries.push(`${ticks},${val},0,0,0,0,0,0`);
    }
    const startVal = spec.premiereValue(yAt(c, 0));
    const code = [
      `<!-- Easing Studio: ${n} (${o.duration}ms @ ${AE_FPS}fps) -->`,
      `<VideoComponentParam ObjectUID="1">`,
      `  <Name>${spec.premiereName}</Name>`,
      `  <IsTimeVarying>true</IsTimeVarying>`,
      `  <StartKeyframe>-91445760000000000,${startVal},0,0,0,0,0,0</StartKeyframe>`,
      `  <Keyframes>${entries.join(";")}</Keyframes>`,
      `</VideoComponentParam>`,
    ].join("\n");
    return { code, count: entries.length };
  }

  const extraLines = spec.cssExtra ? `${spec.cssExtra.map((l) => `  ${l}`).join("\n")}\n` : "";

  if (format === "keyframes") {
    const k = keyframes(c);
    const body = k
      .map(
        (s, i) =>
          `  ${f(s.x * 100)}% { ${declProp}: ${spec.formatCss(s.y)};${i < k.length - 1 ? ` animation-timing-function: ${s.easing};` : ""} }`,
      )
      .join("\n");
    return { code: `@keyframes ${n} {\n${body}\n}\n\n.${n} {\n${extraLines}  animation: ${n} ${d} both;\n}`, count: k.length };
  }

  const { css: L, stops } = linearEasing(c, o.tolerance);
  if (format === "tw4") {
    const twExtra = spec.cssExtra ? `\n\n.${n} {\n${extraLines}}` : "";
    return {
      count: stops,
      code: `@theme {\n  --ease-${n}: ${L};\n  --animate-${n}: ${n} ${d} var(--ease-${n}) both;\n\n  @keyframes ${n} {\n    from { ${declProp}: ${spec.formatCss(0)}; }\n    to { ${declProp}: ${spec.formatCss(1)}; }\n  }\n}${twExtra}\n\n/* use: animate-${n}  ease-${n} */`,
    };
  }
  if (format === "tw3") {
    const twKey = declProp.includes("-") ? `'${declProp}'` : declProp;
    return {
      count: stops,
      code: `// tailwind.config.js\nmodule.exports = {\n  theme: {\n    extend: {\n      keyframes: {\n        '${n}': {\n          from: { ${twKey}: '${spec.formatCss(0)}' },\n          to: { ${twKey}: '${spec.formatCss(1)}' },\n        },\n      },\n      animation: {\n        '${n}': '${n} ${d} ${L} both',\n      },\n      transitionTimingFunction: {\n        '${n}': '${L}',\n      },\n    },\n  },\n};`,
    };
  }
  return {
    count: stops,
    code: `.${n} {\n  --ease-${n}: ${L};\n${extraLines}  animation: ${n} ${d} var(--ease-${n}) both;\n}\n\n@keyframes ${n} {\n  from { ${declProp}: ${spec.formatCss(0)}; }\n  to { ${declProp}: ${spec.formatCss(1)}; }\n}`,
  };
}
