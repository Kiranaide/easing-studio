import { useMemo } from "react";
import { CurveEditor } from "../CurveEditor";
import { PRESETS, addPoint, flip, type Curve } from "../easing";
import { curvesMatch } from "./motionDocumentMath";
import { formatTimeValue } from "./motionViewport";

export interface SelectedSpanInfo {
  layerId: string;
  layerName: string;
  property: string;
  propertyLabel: string;
  fromKeyframeId: string;
  fromMs: number;
  toMs: number;
  curve: Curve;
}

interface MotionEasingDockProps {
  span: SelectedSpanInfo | null;
  selectedCount?: number;
  isMixed?: boolean;
  timeUnit: "ms" | "s";
  onChangeCurve: (next: Curve) => void;
  onCommitCurve: (next: Curve) => void;
}

export function MotionEasingDock({
  span,
  selectedCount = span ? 1 : 0,
  isMixed = false,
  timeUnit,
  onChangeCurve,
  onCommitCurve,
}: MotionEasingDockProps) {
  const activePresetName = useMemo(() => {
    if (!span || isMixed) return null;
    const match = PRESETS.find((preset) => curvesMatch(span.curve, preset.curve));
    return match?.name ?? null;
  }, [isMixed, span]);

  const isMulti = selectedCount > 1;

  return (
    <aside
      aria-label="Selected span easing editor"
      className="flex h-full min-h-[180px] flex-col border-t border-zinc-200 bg-white lg:border-t-0 lg:border-l dark:border-zinc-800 dark:bg-zinc-950"
    >
      <div className="flex items-center justify-between gap-2 border-b border-zinc-200/80 px-3 py-2 dark:border-zinc-800/80">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h2 className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              Span Easing
            </h2>
            {isMulti ? (
              <span
                data-testid="selected-span-count"
                className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-700 dark:text-amber-300"
              >
                {selectedCount} spans
              </span>
            ) : null}
            {span ? (
              <span
                data-testid="active-easing-preset"
                className="shrink-0 rounded bg-pink-500/12 px-1.5 py-0.5 font-mono text-[10px] font-medium text-pink-700 dark:text-pink-300"
              >
                {isMixed ? "Mixed" : (activePresetName ?? "Custom")}
              </span>
            ) : null}
          </div>
          {span ? (
            <p className="truncate font-mono text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">
              {isMulti
                ? `Applies to all ${selectedCount} selected spans`
                : `${span.layerName} / ${span.propertyLabel} (${formatTimeValue(span.fromMs, timeUnit)}–${formatTimeValue(span.toMs, timeUnit)})`}
            </p>
          ) : (
            <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
              No keyframe span selected
            </p>
          )}
        </div>

        {span ? (
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => {
                const next = addPoint(span.curve);
                onChangeCurve(next);
                onCommitCurve(next);
              }}
              className="cursor-pointer rounded-md border border-zinc-200 bg-zinc-50 px-2 py-1 text-[11px] font-medium text-zinc-700 transition-colors duration-150 hover:border-zinc-300 hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700"
            >
              + Point
            </button>
            <button
              type="button"
              onClick={() => {
                const next = flip(span.curve);
                onChangeCurve(next);
                onCommitCurve(next);
              }}
              className="cursor-pointer rounded-md border border-zinc-200 bg-zinc-50 px-2 py-1 text-[11px] font-medium text-zinc-700 transition-colors duration-150 hover:border-zinc-300 hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700"
            >
              Flip
            </button>
          </div>
        ) : null}
      </div>

      {span ? (
        <div className="flex min-h-0 flex-1 flex-col gap-2 p-2.5">
          <div
            className="flex max-h-[76px] flex-wrap gap-1 overflow-y-auto pr-0.5"
            role="group"
            aria-label="Easing presets"
          >
            {PRESETS.map((preset) => {
              const isSelected = activePresetName === preset.name;
              return (
                <button
                  key={preset.name}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    onChangeCurve(preset.curve);
                    onCommitCurve(preset.curve);
                  }}
                  className={`cursor-pointer rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${
                    isSelected
                      ? "border-pink-500 bg-pink-500/15 text-pink-700 dark:border-pink-400 dark:bg-pink-500/20 dark:text-pink-200"
                      : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:border-pink-400 hover:text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-pink-500/70 dark:hover:text-zinc-100"
                  }`}
                >
                  {preset.name}
                </button>
              );
            })}
          </div>

          <div className="min-h-[112px] flex-1 rounded-lg border border-zinc-200/80 bg-zinc-50/70 p-1 dark:border-zinc-800/80 dark:bg-zinc-900/50">
            <CurveEditor
              curve={span.curve}
              onChange={onChangeCurve}
              onCommit={onCommitCurve}
            />
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center px-4 py-6 text-center">
          <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
            Select keyframe spans
          </p>
          <p className="mt-1 max-w-[230px] text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
            Click a diamond or span bar to edit easing. Shift-click or drag across tracks to highlight multiple spans and apply one curve to all.
          </p>
        </div>
      )}
    </aside>
  );
}
