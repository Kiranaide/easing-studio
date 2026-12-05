import { yAt, type Curve } from "./easing";

export type FxProp = "splitText" | "scrambleText" | "morphSvg" | "drawSvg" | "motionPath";

type Props = {
  prop: FxProp;
  curve: Curve;
  /** Raw linear progress [0..1] */
  t: number;
  /** Eased progress yAt(curve, t) (may overshoot/undershoot) */
  y: number;
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const SPLIT_CHARS = "EASING STUDIO".split("");
const SCRAMBLE_TEXT = "EASING STUDIO";
const SCRAMBLE_GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#@%&*";

// Vertex-matched 16-point closed shapes in 220x220 viewBox:
// Shape A: 8-point star, Shape B: smooth rounded octagon/circle
const MORPH_POINTS = 16;
const CX = 110;
const CY = 110;

const SHAPE_A: [number, number][] = Array.from({ length: MORPH_POINTS }, (_, i) => {
  const angle = (i / MORPH_POINTS) * Math.PI * 2 - Math.PI / 2;
  const r = i % 2 === 0 ? 78 : 34;
  return [CX + Math.cos(angle) * r, CY + Math.sin(angle) * r];
});

const SHAPE_B: [number, number][] = Array.from({ length: MORPH_POINTS }, (_, i) => {
  const angle = (i / MORPH_POINTS) * Math.PI * 2 - Math.PI / 2;
  const r = 68;
  return [CX + Math.cos(angle) * r, CY + Math.sin(angle) * r];
});

function buildSmoothClosedPath(pts: [number, number][]): string {
  const n = pts.length;
  const mid = (a: [number, number], b: [number, number]): [number, number] => [
    (a[0] + b[0]) / 2,
    (a[1] + b[1]) / 2,
  ];
  const start = mid(pts[n - 1], pts[0]);
  let d = `M${start[0].toFixed(1)} ${start[1].toFixed(1)}`;
  for (let i = 0; i < n; i++) {
    const curr = pts[i];
    const next = pts[(i + 1) % n];
    const m = mid(curr, next);
    d += ` Q${curr[0].toFixed(1)} ${curr[1].toFixed(1)} ${m[0].toFixed(1)} ${m[1].toFixed(1)}`;
  }
  return `${d} Z`;
}

const TARGET_MORPH_PATH = buildSmoothClosedPath(SHAPE_B);

// Motion path cubic Bezier coordinates in 340x180 viewBox
const MP0 = { x: 28, y: 122 };
const MP1 = { x: 108, y: 14 };
const MP2 = { x: 232, y: 170 };
const MP3 = { x: 312, y: 58 };
const MOTION_PATH_D = `M${MP0.x} ${MP0.y} C${MP1.x} ${MP1.y} ${MP2.x} ${MP2.y} ${MP3.x} ${MP3.y}`;

function evalMotionPath(u: number) {
  const clamped = clamp(u, -0.15, 1.15);
  const v = 1 - clamped;
  const x =
    v * v * v * MP0.x +
    3 * v * v * clamped * MP1.x +
    3 * v * clamped * clamped * MP2.x +
    clamped * clamped * clamped * MP3.x;
  const y =
    v * v * v * MP0.y +
    3 * v * v * clamped * MP1.y +
    3 * v * clamped * clamped * MP2.y +
    clamped * clamped * clamped * MP3.y;
  const dx =
    3 * v * v * (MP1.x - MP0.x) +
    6 * v * clamped * (MP2.x - MP1.x) +
    3 * clamped * clamped * (MP3.x - MP2.x);
  const dy =
    3 * v * v * (MP1.y - MP0.y) +
    6 * v * clamped * (MP2.y - MP1.y) +
    3 * clamped * clamped * (MP3.y - MP2.y);
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  return { x, y, angle };
}

// Draw SVG decorative signature wave path
const DRAW_SVG_D =
  "M 28 112 C 62 24, 114 24, 140 88 C 166 152, 214 152, 246 72 C 266 22, 294 34, 312 88";

export function FxDemo({ prop, curve, t, y }: Props) {
  if (prop === "splitText") {
    const staggerSpan = 0.42;
    const step = staggerSpan / Math.max(1, SPLIT_CHARS.length - 1);
    const charWindow = 1 - staggerSpan;

    return (
      <div className="flex flex-col items-center">
        <div
          className="flex flex-wrap justify-center overflow-hidden border-b border-dashed border-pink-500/55 px-3 py-2"
          aria-label="Split text reveal"
        >
          {SPLIT_CHARS.map((ch, i) => {
            const localT = clamp((t - i * step) / charWindow, 0, 1);
            const localY = yAt(curve, localT);
            const ty = (1 - localY) * 115;
            const opacity = clamp(localY * 1.4, 0, 1);
            return (
              <span
                key={i}
                style={{
                  transform: `translateY(${ty.toFixed(1)}%)`,
                  opacity,
                }}
                className="inline-block font-sans text-3xl font-semibold tracking-tight text-zinc-900 will-change-transform sm:text-4xl dark:text-zinc-100"
              >
                {ch === " " ? "\u00A0" : ch}
              </span>
            );
          })}
        </div>
        <span aria-hidden="true" className="mt-3 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
          split text · staggered per character
        </span>
      </div>
    );
  }

  if (prop === "scrambleText") {
    const progress = clamp(y, 0, 1);
    const lockedCount = Math.round(progress * SCRAMBLE_TEXT.length);
    const tick = Math.floor(t * 28);

    return (
      <div className="flex flex-col items-center">
        <div
          className="rounded-xl border border-dashed border-zinc-300 bg-white/60 px-6 py-4 font-mono text-2xl font-semibold tracking-wider sm:text-3xl dark:border-zinc-700 dark:bg-zinc-900/60"
          aria-label="Scramble text reveal"
        >
          {SCRAMBLE_TEXT.split("").map((ch, i) => {
            if (ch === " ") {
              return (
                <span key={i} className="inline-block w-3">
                  {"\u00A0"}
                </span>
              );
            }
            const locked = i < lockedCount || t >= 0.99;
            const display = locked
              ? ch
              : SCRAMBLE_GLYPHS[(i * 7 + tick) % SCRAMBLE_GLYPHS.length];
            return (
              <span
                key={i}
                className={
                  locked
                    ? "text-zinc-900 dark:text-zinc-100"
                    : "text-pink-600/80 dark:text-pink-400/80"
                }
              >
                {display}
              </span>
            );
          })}
        </div>
        <span aria-hidden="true" className="mt-3 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
          scramble decode · {Math.round(progress * 100)}% resolved
        </span>
      </div>
    );
  }

  if (prop === "morphSvg") {
    const morphedPts: [number, number][] = SHAPE_A.map(([ax, ay], i) => {
      const [bx, by] = SHAPE_B[i];
      return [ax + (bx - ax) * y, ay + (by - ay) * y];
    });
    const morphedPath = buildSmoothClosedPath(morphedPts);

    return (
      <div className="flex flex-col items-center">
        <svg
          width="220"
          height="220"
          viewBox="0 0 220 220"
          role="img"
          aria-label="Morphing SVG shape"
          className="overflow-visible"
        >
          <path
            d={TARGET_MORPH_PATH}
            fill="none"
            className="stroke-zinc-300 dark:stroke-zinc-700"
            strokeWidth={1.5}
            strokeDasharray="4 4"
          />
          <path
            d={morphedPath}
            className="fill-pink-600/90 stroke-pink-500 dark:fill-pink-500/90 dark:stroke-pink-400"
            strokeWidth={2}
          />
        </svg>
        <span aria-hidden="true" className="mt-1 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
          morph svg · star → circle (y = {y.toFixed(2)})
        </span>
      </div>
    );
  }

  if (prop === "drawSvg") {
    const pct = clamp(y, 0, 1) * 100;
    return (
      <div className="flex flex-col items-center">
        <svg
          width="340"
          height="160"
          viewBox="0 0 340 160"
          role="img"
          aria-label="SVG stroke drawing animation"
          className="max-w-full"
        >
          <path
            d={DRAW_SVG_D}
            fill="none"
            className="stroke-zinc-300 dark:stroke-zinc-700"
            strokeWidth={3}
            strokeLinecap="round"
            strokeDasharray="4 6"
          />
          <path
            d={DRAW_SVG_D}
            fill="none"
            pathLength={100}
            strokeDasharray={100}
            strokeDashoffset={100 - pct}
            className="stroke-pink-600 dark:stroke-pink-500"
            strokeWidth={4}
            strokeLinecap="round"
          />
        </svg>
        <span aria-hidden="true" className="mt-2 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
          draw svg · {Math.round(pct)}% stroke drawn
        </span>
      </div>
    );
  }

  // motionPath
  const pt = evalMotionPath(y);
  const trailPct = clamp(y, 0, 1) * 100;

  return (
    <div className="flex flex-col items-center">
      <svg
        width="340"
        height="180"
        viewBox="0 0 340 180"
        role="img"
        aria-label="Motion path trajectory animation"
        className="max-w-full overflow-visible"
      >
        <path
          d={MOTION_PATH_D}
          fill="none"
          className="stroke-zinc-300 dark:stroke-zinc-700"
          strokeWidth={2}
          strokeDasharray="4 5"
        />
        <path
          d={MOTION_PATH_D}
          fill="none"
          pathLength={100}
          strokeDasharray={100}
          strokeDashoffset={100 - trailPct}
          className="stroke-pink-500/45"
          strokeWidth={3}
          strokeLinecap="round"
        />
        <circle cx={MP0.x} cy={MP0.y} r={4} className="fill-zinc-400 dark:fill-zinc-600" />
        <circle cx={MP3.x} cy={MP3.y} r={4} className="fill-pink-500/50" />
        <g transform={`translate(${pt.x.toFixed(1)}, ${pt.y.toFixed(1)}) rotate(${pt.angle.toFixed(1)})`}>
          <rect
            x={-16}
            y={-11}
            width={32}
            height={22}
            rx={6}
            className="fill-pink-600 dark:fill-pink-500"
          />
          <path
            d="M 4 -4 L 10 0 L 4 4"
            fill="none"
            className="stroke-white dark:stroke-zinc-950"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      </svg>
      <span aria-hidden="true" className="mt-1 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
        motion path · auto-rotate along cubic bezier
      </span>
    </div>
  );
}
