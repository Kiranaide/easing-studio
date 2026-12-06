import { useId } from "react";
import { ColorPicker } from "@/components/ui/color-picker";
import {
  MOTION_PROPERTY_REGISTRY,
  MOTION_SPEED_OPTIONS,
  cloneMotionPath,
  parentTimeToSourceTime,
  type MotionComposition,
  type MotionLayer,
  type MotionNumericPropertyKey,
  type MotionPath,
  type MotionPropertyKey,
  type MotionSpeed,
  type SampledMotionLayer,
} from "./motionDocument";
import { MOTION_EPSILON } from "./motionDocumentMath";
import { createBurstPath, createRoundedBadgePath } from "./motionExamples";
import { KeyframeDiamond } from "./motionIcons";
import { round2 } from "./motionViewport";

interface MotionInspectorProps {
  composition: MotionComposition;
  availablePrecomps: MotionComposition[];
  selectedLayerIds: string[];
  primarySampled: SampledMotionLayer | null;
  playheadMs: number;
  editingPathLayerId: string | null;
  onUpdateComp: (patch: Partial<Pick<MotionComposition, "name" | "width" | "height" | "durationMs" | "background">>) => void;
  onAddCompInstance: (targetCompId: string) => void;
  onUpdateLayerMeta: (layerId: string, updater: (layer: MotionLayer) => MotionLayer) => void;
  onEditProperty: <K extends MotionPropertyKey>(
    layerId: string,
    prop: K,
    value: K extends "fill" | "stroke" ? string : K extends "path" ? MotionPath : number,
  ) => void;
  onToggleKeyframe: (layerId: string, prop: MotionPropertyKey) => void;
  onToggleKeyframeProps?: (layerId: string, props: readonly MotionPropertyKey[]) => void;
  onSetCompSpeed: (layerId: string, speed: MotionSpeed) => void;
  onOpenComp: (compId: string) => void;
  onPrecomposeSelected: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onReorderLayer: (layerId: string, delta: -1 | 1) => void;
  onToggleEditPath: (layerId: string | null) => void;
  onReplaceImage: (layerId: string) => void;
}

const inputCls =
  "w-full rounded-md border border-zinc-200 bg-zinc-50 px-2 py-1 font-mono text-xs tabular-nums text-zinc-900 focus:border-pink-500 focus:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-500/20 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-pink-500 dark:focus:bg-zinc-950";

const smallBtnCls =
  "cursor-pointer rounded-md border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 transition-colors duration-150 hover:border-zinc-300 hover:text-zinc-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 disabled:cursor-not-allowed disabled:opacity-45 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:text-zinc-100";

const STUDIO_COLOR_PALETTE = [
  "#18181b",
  "#ffffff",
  "#ec4899",
  "#f472b6",
  "#38bdf8",
  "#22c55e",
  "#f59e0b",
  "#8b5cf6",
  "#00000000",
] as const;

function hasKeyframeAtPlayhead(layer: MotionLayer, prop: MotionPropertyKey, playheadMs: number): {
  hasTrack: boolean;
  atPlayhead: boolean;
} {
  const track = layer.tracks[prop];
  if (!track || track.length === 0) return { hasTrack: false, atPlayhead: false };
  const sourceMs = parentTimeToSourceTime(layer, playheadMs);
  const atPlayhead = track.some((kf) => Math.abs(kf.timeMs - sourceMs) <= Math.max(MOTION_EPSILON, 1));
  return { hasTrack: true, atPlayhead };
}

function PropertyNumberRow({
  layer,
  prop,
  value,
  playheadMs,
  onChange,
  onToggleKeyframe,
}: {
  layer: MotionLayer;
  prop: MotionNumericPropertyKey;
  value: number;
  playheadMs: number;
  onChange: (next: number) => void;
  onToggleKeyframe: () => void;
}) {
  const id = useId();
  const spec = MOTION_PROPERTY_REGISTRY[prop];
  const kf = hasKeyframeAtPlayhead(layer, prop, playheadMs);

  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        aria-label={`Keyframe ${spec.label}`}
        aria-pressed={kf.atPlayhead}
        title={kf.atPlayhead ? `Remove ${spec.label} keyframe at playhead` : `Add ${spec.label} keyframe at playhead`}
        onClick={onToggleKeyframe}
        className={`inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md border transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${
          kf.atPlayhead
            ? "border-amber-500 bg-amber-500/15 text-amber-600 dark:text-amber-400"
            : kf.hasTrack
              ? "border-amber-500/40 bg-zinc-50 text-amber-500 dark:bg-zinc-900"
              : "border-zinc-200 bg-zinc-50 text-zinc-400 hover:text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-500 dark:hover:text-zinc-300"
        }`}
      >
        <KeyframeDiamond filled={kf.atPlayhead} />
      </button>
      <label htmlFor={id} className="w-20 shrink-0 truncate text-[11px] text-zinc-600 dark:text-zinc-400">
        {spec.label}
      </label>
      <input
        id={id}
        type="number"
        step={spec.step ?? 1}
        min={spec.min}
        max={spec.max}
        value={round2(value)}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n)) onChange(n);
        }}
        className={inputCls}
      />
    </div>
  );
}

function PropertyPairRow({
  layer,
  label,
  propX,
  propY,
  valueX,
  valueY,
  playheadMs,
  onChangeX,
  onChangeY,
  onToggleKeyframePair,
}: {
  layer: MotionLayer;
  label: string;
  propX: MotionNumericPropertyKey;
  propY: MotionNumericPropertyKey;
  valueX: number;
  valueY: number;
  playheadMs: number;
  onChangeX: (next: number) => void;
  onChangeY: (next: number) => void;
  onToggleKeyframePair: () => void;
}) {
  const idX = useId();
  const idY = useId();
  const specX = MOTION_PROPERTY_REGISTRY[propX];
  const specY = MOTION_PROPERTY_REGISTRY[propY];
  const kfX = hasKeyframeAtPlayhead(layer, propX, playheadMs);
  const kfY = hasKeyframeAtPlayhead(layer, propY, playheadMs);
  const atPlayhead = kfX.atPlayhead && kfY.atPlayhead;
  const partialAtPlayhead = kfX.atPlayhead || kfY.atPlayhead;
  const hasTrack = kfX.hasTrack || kfY.hasTrack;

  return (
    <div className="flex items-center gap-1.5" data-testid={`inspector-pair-${propX}-${propY}`}>
      <button
        type="button"
        aria-label={`Keyframe ${label}`}
        aria-pressed={atPlayhead}
        title={
          atPlayhead
            ? `Remove ${label} (X & Y) keyframes at playhead`
            : `Add ${label} (X & Y) keyframes at playhead`
        }
        onClick={onToggleKeyframePair}
        className={`inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md border transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${
          partialAtPlayhead
            ? "border-amber-500 bg-amber-500/15 text-amber-600 dark:text-amber-400"
            : hasTrack
              ? "border-amber-500/40 bg-zinc-50 text-amber-500 dark:bg-zinc-900"
              : "border-zinc-200 bg-zinc-50 text-zinc-400 hover:text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-500 dark:hover:text-zinc-300"
        }`}
      >
        <KeyframeDiamond filled={partialAtPlayhead} />
      </button>
      <span className="w-14 shrink-0 truncate text-[11px] text-zinc-600 dark:text-zinc-400">
        {label}
      </span>
      <div className="grid min-w-0 flex-1 grid-cols-2 gap-1">
        <label htmlFor={idX} className="relative flex min-w-0 items-center">
          <span className="pointer-events-none absolute left-1.5 font-mono text-[10px] font-semibold text-zinc-400 dark:text-zinc-500">
            X
          </span>
          <input
            id={idX}
            type="number"
            aria-label={specX.label}
            step={specX.step ?? 1}
            min={specX.min}
            max={specX.max}
            value={round2(valueX)}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (Number.isFinite(n)) onChangeX(n);
            }}
            className={`${inputCls} pl-5`}
          />
        </label>
        <label htmlFor={idY} className="relative flex min-w-0 items-center">
          <span className="pointer-events-none absolute left-1.5 font-mono text-[10px] font-semibold text-zinc-400 dark:text-zinc-500">
            Y
          </span>
          <input
            id={idY}
            type="number"
            aria-label={specY.label}
            step={specY.step ?? 1}
            min={specY.min}
            max={specY.max}
            value={round2(valueY)}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (Number.isFinite(n)) onChangeY(n);
            }}
            className={`${inputCls} pl-5`}
          />
        </label>
      </div>
    </div>
  );
}

function PropertyColorRow({
  layer,
  prop,
  value,
  playheadMs,
  onChange,
  onToggleKeyframe,
}: {
  layer: MotionLayer;
  prop: "fill" | "stroke";
  value: string;
  playheadMs: number;
  onChange: (next: string) => void;
  onToggleKeyframe: () => void;
}) {
  const id = useId();
  const spec = MOTION_PROPERTY_REGISTRY[prop];
  const kf = hasKeyframeAtPlayhead(layer, prop, playheadMs);
  const pickerColor = value === "transparent" ? "#00000000" : value;

  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        aria-label={`Keyframe ${spec.label}`}
        aria-pressed={kf.atPlayhead}
        onClick={onToggleKeyframe}
        className={`inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md border transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${
          kf.atPlayhead
            ? "border-amber-500 bg-amber-500/15 text-amber-600 dark:text-amber-400"
            : kf.hasTrack
              ? "border-amber-500/40 bg-zinc-50 text-amber-500 dark:bg-zinc-900"
              : "border-zinc-200 bg-zinc-50 text-zinc-400 hover:text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-500 dark:hover:text-zinc-300"
        }`}
      >
        <KeyframeDiamond filled={kf.atPlayhead} />
      </button>
      <label htmlFor={id} className="w-16 shrink-0 truncate text-[11px] text-zinc-600 dark:text-zinc-400">
        {spec.label}
      </label>
      <div id={id} className="min-w-0 flex-1">
        <ColorPicker
          size="sm"
          label={`${spec.label} color`}
          value={pickerColor}
          showAlpha
          format="hex"
          swatches={STUDIO_COLOR_PALETTE}
          hideContrastRatio
          onValueChange={(next) => {
            if (next.hsv.a <= 0.001) {
              onChange("transparent");
            } else {
              onChange(next.hsv.a < 0.999 ? next.hexa : next.hex);
            }
          }}
        />
      </div>
    </div>
  );
}

export function MotionInspector({
  composition,
  availablePrecomps,
  selectedLayerIds,
  primarySampled,
  playheadMs,
  editingPathLayerId,
  onUpdateComp,
  onAddCompInstance,
  onUpdateLayerMeta,
  onEditProperty,
  onToggleKeyframe,
  onToggleKeyframeProps,
  onSetCompSpeed,
  onOpenComp,
  onPrecomposeSelected,
  onDuplicateSelected,
  onDeleteSelected,
  onReorderLayer,
  onToggleEditPath,
  onReplaceImage,
}: MotionInspectorProps) {
  const layer = primarySampled?.layer ?? null;
  const values = primarySampled?.values ?? null;
  const pathTrackCount = layer?.kind === "path" ? (layer.tracks.path?.length ?? 0) : 0;
  const isPathTopologyLocked = pathTrackCount > 1;
  const pathKf = layer?.kind === "path" ? hasKeyframeAtPlayhead(layer, "path", playheadMs) : null;

  return (
    <aside
      aria-label="Motion Inspector"
      className="flex h-full w-full shrink-0 flex-col overflow-y-auto border-t border-zinc-200 bg-white lg:border-t-0 lg:border-l dark:border-zinc-800 dark:bg-zinc-950"
    >
      {!layer || !values ? (
        <div className="flex flex-col gap-3 p-3">
          <div>
            <h2 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              Composition Settings
            </h2>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Select a layer on the canvas or timeline to inspect its transform and keyframes.
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <label className="flex flex-col gap-1 text-[11px] text-zinc-600 dark:text-zinc-400">
              <span>Composition Name</span>
              <input
                type="text"
                aria-label="Composition Name"
                value={composition.name}
                onChange={(e) => onUpdateComp({ name: e.target.value })}
                className={inputCls}
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1 text-[11px] text-zinc-600 dark:text-zinc-400">
                <span>Frame Width</span>
                <input
                  type="number"
                  aria-label="Frame Width"
                  min={120}
                  max={4096}
                  value={composition.width}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n) && n >= 120) onUpdateComp({ width: Math.round(n) });
                  }}
                  className={inputCls}
                />
              </label>
              <label className="flex flex-col gap-1 text-[11px] text-zinc-600 dark:text-zinc-400">
                <span>Frame Height</span>
                <input
                  type="number"
                  aria-label="Frame Height"
                  min={120}
                  max={4096}
                  value={composition.height}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n) && n >= 120) onUpdateComp({ height: Math.round(n) });
                  }}
                  className={inputCls}
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1 text-[11px] text-zinc-600 dark:text-zinc-400">
                <span>Duration (ms)</span>
                <input
                  type="number"
                  aria-label="Composition Duration"
                  min={100}
                  step={100}
                  value={composition.durationMs}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (Number.isFinite(n) && n >= 100) onUpdateComp({ durationMs: Math.round(n) });
                  }}
                  className={inputCls}
                />
              </label>
              <div className="flex flex-col gap-1 text-[11px] text-zinc-600 dark:text-zinc-400">
                <span>Background</span>
                <ColorPicker
                  size="sm"
                  label="Composition Background"
                  value={composition.background ?? "#18181b"}
                  showAlpha
                  format="hex"
                  swatches={STUDIO_COLOR_PALETTE}
                  hideContrastRatio
                  onValueChange={(next) =>
                    onUpdateComp({
                      background: next.hsv.a < 0.999 ? next.hexa : next.hex,
                    })
                  }
                />
              </div>
            </div>
          </div>

          {availablePrecomps.length > 0 ? (
            <div className="border-t border-zinc-200/80 pt-3 dark:border-zinc-800/80">
              <h3 className="mb-1.5 text-[11px] font-semibold text-zinc-800 dark:text-zinc-200">
                Add Linked Comp Instance
              </h3>
              <div className="flex flex-col gap-1">
                {availablePrecomps.map((comp) => (
                  <button
                    key={comp.id}
                    type="button"
                    onClick={() => onAddCompInstance(comp.id)}
                    className={`${smallBtnCls} flex items-center justify-between text-left`}
                  >
                    <span className="truncate">+ {comp.name}</span>
                    <span className="font-mono text-[10px] text-zinc-500">
                      {comp.width}×{comp.height}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-3 p-3">
          {/* Layer Header & Actions */}
          <div className="flex flex-col gap-2 border-b border-zinc-200/80 pb-3 dark:border-zinc-800/80">
            <div className="flex items-center justify-between gap-2">
              <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">
                {layer.kind}
                {selectedLayerIds.length > 1 ? ` (+${selectedLayerIds.length - 1} selected)` : ""}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onReorderLayer(layer.id, -1)}
                  className={smallBtnCls}
                  title="Bring Forward"
                >
                  Forward
                </button>
                <button
                  type="button"
                  onClick={() => onReorderLayer(layer.id, 1)}
                  className={smallBtnCls}
                  title="Send Backward"
                >
                  Back
                </button>
              </div>
            </div>

            <label className="flex flex-col gap-1 text-[11px] text-zinc-600 dark:text-zinc-400">
              <span>Layer Name</span>
              <input
                type="text"
                aria-label="Layer Name"
                value={layer.name}
                onChange={(e) =>
                  onUpdateLayerMeta(layer.id, (prev) => ({ ...prev, name: e.target.value }))
                }
                className={inputCls}
              />
            </label>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={onPrecomposeSelected}
                className="cursor-pointer rounded-md bg-pink-600 px-2.5 py-1 text-[11px] font-medium text-white transition-colors duration-150 hover:bg-pink-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:bg-pink-500 dark:text-zinc-950 dark:hover:bg-pink-400"
              >
                Precompose
              </button>
              <button type="button" onClick={onDuplicateSelected} className={smallBtnCls}>
                Duplicate
              </button>
              <button type="button" onClick={onDeleteSelected} className={smallBtnCls}>
                Delete
              </button>
            </div>
          </div>

          {/* Nested Comp Controls */}
          {layer.kind === "comp" ? (
            <div className="flex flex-col gap-2 border-b border-zinc-200/80 pb-3 dark:border-zinc-800/80">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Linked Composition
                </h3>
                <button
                  type="button"
                  onClick={() => onOpenComp(layer.compositionId)}
                  className="cursor-pointer rounded-md bg-sky-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-sky-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 dark:bg-sky-500 dark:text-zinc-950"
                >
                  Open Comp
                </button>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[11px] text-zinc-600 dark:text-zinc-400">Playback Speed</span>
                <div className="grid grid-cols-5 gap-1" role="group" aria-label="Comp playback speed">
                  {MOTION_SPEED_OPTIONS.map((speed) => (
                    <button
                      key={speed}
                      type="button"
                      aria-pressed={layer.speed === speed}
                      onClick={() => onSetCompSpeed(layer.id, speed)}
                      className={`cursor-pointer rounded-md border px-1.5 py-1 font-mono text-[11px] tabular-nums transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${
                        layer.speed === speed
                          ? "border-sky-500 bg-sky-500/15 font-semibold text-sky-700 dark:text-sky-300"
                          : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
                      }`}
                    >
                      {speed}x
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : null}

          {/* Transform Properties */}
          <div className="flex flex-col gap-1.5 border-b border-zinc-200/80 pb-3 dark:border-zinc-800/80">
            <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">Transform</h3>
            <PropertyPairRow
              layer={layer}
              label="Position"
              propX="x"
              propY="y"
              valueX={values.x}
              valueY={values.y}
              playheadMs={playheadMs}
              onChangeX={(v) => onEditProperty(layer.id, "x", v)}
              onChangeY={(v) => onEditProperty(layer.id, "y", v)}
              onToggleKeyframePair={() =>
                onToggleKeyframeProps
                  ? onToggleKeyframeProps(layer.id, ["x", "y"])
                  : (onToggleKeyframe(layer.id, "x"), onToggleKeyframe(layer.id, "y"))
              }
            />
            <PropertyPairRow
              layer={layer}
              label="Scale"
              propX="scaleX"
              propY="scaleY"
              valueX={values.scaleX}
              valueY={values.scaleY}
              playheadMs={playheadMs}
              onChangeX={(v) => onEditProperty(layer.id, "scaleX", v)}
              onChangeY={(v) => onEditProperty(layer.id, "scaleY", v)}
              onToggleKeyframePair={() =>
                onToggleKeyframeProps
                  ? onToggleKeyframeProps(layer.id, ["scaleX", "scaleY"])
                  : (onToggleKeyframe(layer.id, "scaleX"), onToggleKeyframe(layer.id, "scaleY"))
              }
            />
            <PropertyNumberRow
              layer={layer}
              prop="rotation"
              value={values.rotation}
              playheadMs={playheadMs}
              onChange={(v) => onEditProperty(layer.id, "rotation", v)}
              onToggleKeyframe={() => onToggleKeyframe(layer.id, "rotation")}
            />
            <PropertyPairRow
              layer={layer}
              label="Pivot"
              propX="pivotX"
              propY="pivotY"
              valueX={values.pivotX}
              valueY={values.pivotY}
              playheadMs={playheadMs}
              onChangeX={(v) => onEditProperty(layer.id, "pivotX", v)}
              onChangeY={(v) => onEditProperty(layer.id, "pivotY", v)}
              onToggleKeyframePair={() =>
                onToggleKeyframeProps
                  ? onToggleKeyframeProps(layer.id, ["pivotX", "pivotY"])
                  : (onToggleKeyframe(layer.id, "pivotX"), onToggleKeyframe(layer.id, "pivotY"))
              }
            />
            <PropertyNumberRow
              layer={layer}
              prop="opacity"
              value={values.opacity}
              playheadMs={playheadMs}
              onChange={(v) => onEditProperty(layer.id, "opacity", v)}
              onToggleKeyframe={() => onToggleKeyframe(layer.id, "opacity")}
            />
          </div>

          {/* Appearance Properties */}
          {layer.kind !== "image" && layer.kind !== "comp" ? (
            <div className="flex flex-col gap-1.5 border-b border-zinc-200/80 pb-3 dark:border-zinc-800/80">
              <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">Appearance</h3>
              <PropertyColorRow
                layer={layer}
                prop="fill"
                value={values.fill}
                playheadMs={playheadMs}
                onChange={(v) => onEditProperty(layer.id, "fill", v)}
                onToggleKeyframe={() => onToggleKeyframe(layer.id, "fill")}
              />
              <PropertyColorRow
                layer={layer}
                prop="stroke"
                value={values.stroke}
                playheadMs={playheadMs}
                onChange={(v) => onEditProperty(layer.id, "stroke", v)}
                onToggleKeyframe={() => onToggleKeyframe(layer.id, "stroke")}
              />
              <PropertyNumberRow
                layer={layer}
                prop="strokeWidth"
                value={values.strokeWidth}
                playheadMs={playheadMs}
                onChange={(v) => onEditProperty(layer.id, "strokeWidth", v)}
                onToggleKeyframe={() => onToggleKeyframe(layer.id, "strokeWidth")}
              />
            </div>
          ) : null}

          {/* Kind-specific geometry/content */}
          {layer.kind === "rect" ? (
            <div className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">Rectangle</h3>
              <div className="grid grid-cols-3 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                  <span>Width</span>
                  <input
                    type="number"
                    aria-label="Rectangle Width"
                    min={1}
                    value={layer.width}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isFinite(n) && n > 0)
                        onUpdateLayerMeta(layer.id, (p) => (p.kind === "rect" ? { ...p, width: n } : p));
                    }}
                    className={inputCls}
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                  <span>Height</span>
                  <input
                    type="number"
                    aria-label="Rectangle Height"
                    min={1}
                    value={layer.height}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isFinite(n) && n > 0)
                        onUpdateLayerMeta(layer.id, (p) => (p.kind === "rect" ? { ...p, height: n } : p));
                    }}
                    className={inputCls}
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                  <span>Radius</span>
                  <input
                    type="number"
                    aria-label="Corner Radius"
                    min={0}
                    value={layer.cornerRadius}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isFinite(n) && n >= 0)
                        onUpdateLayerMeta(layer.id, (p) =>
                          p.kind === "rect" ? { ...p, cornerRadius: n } : p,
                        );
                    }}
                    className={inputCls}
                  />
                </label>
              </div>
            </div>
          ) : null}

          {layer.kind === "ellipse" ? (
            <div className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">Ellipse</h3>
              <div className="grid grid-cols-2 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                  <span>Width</span>
                  <input
                    type="number"
                    aria-label="Ellipse Width"
                    min={1}
                    value={layer.width}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isFinite(n) && n > 0)
                        onUpdateLayerMeta(layer.id, (p) =>
                          p.kind === "ellipse" ? { ...p, width: n } : p,
                        );
                    }}
                    className={inputCls}
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                  <span>Height</span>
                  <input
                    type="number"
                    aria-label="Ellipse Height"
                    min={1}
                    value={layer.height}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isFinite(n) && n > 0)
                        onUpdateLayerMeta(layer.id, (p) =>
                          p.kind === "ellipse" ? { ...p, height: n } : p,
                        );
                    }}
                    className={inputCls}
                  />
                </label>
              </div>
            </div>
          ) : null}

          {layer.kind === "path" && values.path ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Path Outline ({values.path.points.length} pts)
                </h3>
                <button
                  type="button"
                  aria-label="Keyframe Path"
                  aria-pressed={pathKf?.atPlayhead ?? false}
                  onClick={() => onToggleKeyframe(layer.id, "path")}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                    pathKf?.atPlayhead
                      ? "border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                      : "border-zinc-200 bg-zinc-50 text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
                  }`}
                >
                  <KeyframeDiamond filled={pathKf?.atPlayhead ?? false} />
                  <span>Key Path</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  aria-pressed={editingPathLayerId === layer.id}
                  onClick={() => onToggleEditPath(editingPathLayerId === layer.id ? null : layer.id)}
                  className={
                    editingPathLayerId === layer.id
                      ? "cursor-pointer rounded-md bg-amber-500 px-2.5 py-1 text-[11px] font-medium text-zinc-950"
                      : smallBtnCls
                  }
                >
                  {editingPathLayerId === layer.id ? "Done Editing Outline" : "Edit Outline"}
                </button>

                <button
                  type="button"
                  disabled={isPathTopologyLocked}
                  onClick={() => {
                    const next = cloneMotionPath(values.path!);
                    const last = next.points[next.points.length - 1] ?? { x: 80, y: 80 };
                    next.points.push({
                      id: `pt_${next.points.length}`,
                      x: round2(last.x + 28),
                      y: round2(last.y + 18),
                    });
                    onEditProperty(layer.id, "path", next);
                  }}
                  className={smallBtnCls}
                >
                  + Anchor
                </button>

                <button
                  type="button"
                  disabled={isPathTopologyLocked}
                  onClick={() => {
                    const next = cloneMotionPath(values.path!);
                    next.closed = !next.closed;
                    onEditProperty(layer.id, "path", next);
                  }}
                  className={smallBtnCls}
                >
                  {values.path.closed ? "Open Path" : "Close Path"}
                </button>
              </div>

              {isPathTopologyLocked ? (
                <p className="text-[11px] text-amber-700 dark:text-amber-400">
                  Morph topology locked ({pathTrackCount} keys). Edit existing anchors and handles to morph smoothly.
                </p>
              ) : null}

              {values.path.points.length === 8 || !isPathTopologyLocked ? (
                <div className="flex flex-wrap items-center gap-1 pt-1">
                  <span className="text-[10px] text-zinc-500 dark:text-zinc-400">8-pt Morph Shapes:</span>
                  <button
                    type="button"
                    onClick={() => onEditProperty(layer.id, "path", createRoundedBadgePath(110, 110, 78))}
                    className={smallBtnCls}
                  >
                    Rounded Badge
                  </button>
                  <button
                    type="button"
                    onClick={() => onEditProperty(layer.id, "path", createBurstPath(110, 110, 106, 46))}
                    className={smallBtnCls}
                  >
                    Burst
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {layer.kind === "text" ? (
            <div className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">Text</h3>
              <label className="flex flex-col gap-1 text-[11px] text-zinc-600 dark:text-zinc-400">
                <span>Content</span>
                <input
                  type="text"
                  aria-label="Text Content"
                  value={layer.text}
                  onChange={(e) =>
                    onUpdateLayerMeta(layer.id, (p) =>
                      p.kind === "text" ? { ...p, text: e.target.value } : p,
                    )
                  }
                  className={inputCls}
                />
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                  <span>Font Size</span>
                  <input
                    type="number"
                    aria-label="Font Size"
                    min={8}
                    max={240}
                    value={layer.fontSize}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isFinite(n) && n >= 8)
                        onUpdateLayerMeta(layer.id, (p) =>
                          p.kind === "text" ? { ...p, fontSize: n } : p,
                        );
                    }}
                    className={inputCls}
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                  <span>Weight</span>
                  <input
                    type="number"
                    aria-label="Font Weight"
                    min={100}
                    max={900}
                    step={100}
                    value={layer.fontWeight}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isFinite(n))
                        onUpdateLayerMeta(layer.id, (p) =>
                          p.kind === "text" ? { ...p, fontWeight: n } : p,
                        );
                    }}
                    className={inputCls}
                  />
                </label>
              </div>
            </div>
          ) : null}

          {layer.kind === "image" ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">Image</h3>
                <button type="button" onClick={() => onReplaceImage(layer.id)} className={smallBtnCls}>
                  Replace File
                </button>
              </div>
              <p className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                Intrinsic: {layer.intrinsicWidth}×{layer.intrinsicHeight}
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                  <span>Width</span>
                  <input
                    type="number"
                    aria-label="Image Width"
                    min={1}
                    value={layer.width}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isFinite(n) && n > 0)
                        onUpdateLayerMeta(layer.id, (p) =>
                          p.kind === "image" ? { ...p, width: n } : p,
                        );
                    }}
                    className={inputCls}
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                  <span>Height</span>
                  <input
                    type="number"
                    aria-label="Image Height"
                    min={1}
                    value={layer.height}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      if (Number.isFinite(n) && n > 0)
                        onUpdateLayerMeta(layer.id, (p) =>
                          p.kind === "image" ? { ...p, height: n } : p,
                        );
                    }}
                    className={inputCls}
                  />
                </label>
              </div>
            </div>
          ) : null}
        </div>
      )}
    </aside>
  );
}
