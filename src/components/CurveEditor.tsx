import { useRef, type MouseEvent, type PointerEvent } from "react";
import {
  Y_MAX,
  Y_MIN,
  insertPointAt,
  moveAnchor,
  moveHandle,
  removePoint,
  segments,
  type Curve,
} from "./easing";

const VB_W = 560;
const VB_H = 360;
const PAD_L = 36;
const PAD_R = 24;
const PAD_T = 20;
const PAD_B = 28;
const PLOT_W = VB_W - PAD_L - PAD_R;
const PLOT_H = VB_H - PAD_T - PAD_B;

const X = (x: number) => PAD_L + x * PLOT_W;
const Y = (y: number) => PAD_T + ((Y_MAX - y) / (Y_MAX - Y_MIN)) * PLOT_H;
const toX = (px: number) => (px - PAD_L) / PLOT_W;
const toY = (py: number) => Y_MAX - ((py - PAD_T) / PLOT_H) * (Y_MAX - Y_MIN);

type Drag = { k: number; t: "a" | "i" | "o" };

type Props = {
  curve: Curve;
  onChange: (next: Curve) => void;
  /** Fires once when a drag or discrete edit finishes: handy for restarting a preview. */
  onCommit?: (curve: Curve) => void;
  className?: string;
};

export function CurveEditor({ curve, onChange, onCommit, className }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const latest = useRef(curve);
  latest.current = curve;

  const clientToCurve = (clientX: number, clientY: number) => {
    const s = svg.current;
    const ctm = s?.getScreenCTM();
    if (!s || !ctm) return null;
    const q = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return { x: toX(q.x), y: toY(q.y) };
  };

  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const el = (e.target as SVGElement).closest<SVGElement>("[data-k]");
    if (!el || !el.dataset.t) return;
    drag.current = { k: Number(el.dataset.k), t: el.dataset.t as Drag["t"] };
    svg.current?.setPointerCapture(e.pointerId);
    e.preventDefault();
  };

  const move = (e: PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) return;
    const pt = clientToCurve(e.clientX, e.clientY);
    if (!pt) return;
    onChange(
      d.t === "a"
        ? moveAnchor(latest.current, d.k, pt.x, pt.y)
        : moveHandle(latest.current, d.k, d.t, pt.x, pt.y),
    );
  };

  const up = () => {
    if (drag.current) {
      drag.current = null;
      onCommit?.(latest.current);
    }
  };

  const handleDoubleClick = (e: MouseEvent<SVGSVGElement>) => {
    if ((e.target as SVGElement).closest("[data-k]")) return;
    const pt = clientToCurve(e.clientX, e.clientY);
    if (!pt) return;
    const next = insertPointAt(latest.current, pt.x, pt.y);
    if (next !== latest.current) {
      onChange(next);
      onCommit?.(next);
    }
  };

  const handleContextMenu = (e: MouseEvent<SVGSVGElement>) => {
    const el = (e.target as SVGElement).closest<SVGElement>("[data-k]");
    if (el?.dataset.t === "a") {
      e.preventDefault();
      const next = removePoint(latest.current, Number(el.dataset.k));
      if (next !== latest.current) {
        onChange(next);
        onCommit?.(next);
      }
    }
  };

  const path =
    `M${X(curve[0].x)} ${Y(curve[0].y)}` +
    segments(curve)
      .map(([, b, c, e]) => `C${X(b.x)} ${Y(b.y)} ${X(c.x)} ${Y(c.y)} ${X(e.x)} ${Y(e.y)}`)
      .join("");

  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <svg
      ref={svg}
      viewBox={`0 0 ${VB_W} ${VB_H}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label="Easing curve editor. Drag anchors and handles, double-click canvas to add an anchor, right-click an interior anchor to delete."
      className={`block h-full w-full touch-none select-none ${className ?? ""}`}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onDoubleClick={handleDoubleClick}
      onContextMenu={handleContextMenu}
    >
      <g className="stroke-zinc-200 dark:stroke-zinc-800" strokeWidth={1}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={X(v)} y1={Y(Y_MAX)} x2={X(v)} y2={Y(Y_MIN)} />
            <line x1={X(0)} y1={Y(v)} x2={X(1)} y2={Y(v)} />
          </g>
        ))}
      </g>
      <line
        x1={X(0)}
        y1={Y(0)}
        x2={X(1)}
        y2={Y(1)}
        className="stroke-zinc-300/80 dark:stroke-zinc-700/80"
        strokeWidth={1}
        strokeDasharray="3 4"
      />
      <rect
        x={X(0)}
        y={Y(1)}
        width={PLOT_W}
        height={Y(0) - Y(1)}
        className="fill-none stroke-pink-500/45 dark:stroke-pink-500/40"
        strokeWidth={1.25}
        strokeDasharray="4 4"
      />
      <g className="fill-zinc-400 font-mono text-[11px] dark:fill-zinc-500" aria-hidden="true">
        <text x={X(0) - 10} y={Y(1) + 4} textAnchor="end">
          1
        </text>
        <text x={X(0) - 10} y={Y(0) + 4} textAnchor="end">
          0
        </text>
        <text x={X(0)} y={Y(Y_MIN) + 18} textAnchor="middle">
          0
        </text>
        <text x={X(1)} y={Y(Y_MIN) + 18} textAnchor="middle">
          1
        </text>
      </g>
      <path
        d={path}
        className="fill-none stroke-amber-500 dark:stroke-amber-400"
        strokeWidth={2.75}
        strokeLinecap="round"
      />

      {curve.map((p, k) => {
        const end = k === 0 || k === curve.length - 1;
        return (
          <g key={k}>
            {(["i", "o"] as const).map((t) => {
              const h = p[t];
              if (!h) return null;
              return (
                <g key={t}>
                  <line
                    x1={X(p.x)}
                    y1={Y(p.y)}
                    x2={X(h.x)}
                    y2={Y(h.y)}
                    className="stroke-pink-500/75 dark:stroke-pink-400/75"
                    strokeWidth={1.5}
                  />
                  <circle
                    data-k={k}
                    data-t={t}
                    cx={X(h.x)}
                    cy={Y(h.y)}
                    r={5}
                    className="cursor-grab fill-pink-500 stroke-transparent stroke-[14px] active:cursor-grabbing dark:fill-pink-400"
                  />
                </g>
              );
            })}
            <rect
              data-k={k}
              data-t={end ? undefined : "a"}
              x={X(p.x) - 5}
              y={Y(p.y) - 5}
              width={10}
              height={10}
              rx={2.5}
              className={`fill-pink-600 stroke-transparent stroke-[12px] dark:fill-pink-500 ${
                end ? "" : "cursor-grab active:cursor-grabbing"
              }`}
            />
          </g>
        );
      })}
    </svg>
  );
}
