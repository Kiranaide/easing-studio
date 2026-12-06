import { useEffect, useId, useMemo, useRef, useState } from "react";
import { CurveEditor } from "../CurveEditor";
import { PRESETS, addPoint, flip, type Curve } from "../easing";
import {
  DEFAULT_HOVER_CARD_IMAGE_SRC,
  HOVER_CARD_EASE_OPTIONS,
  HOVER_CARD_LIMITS,
  HOVER_CARD_TRACK_META,
  HOVER_MOTION_REVEAL_TRACK_IDS,
  editorCurveToHoverCurve,
  formatCurveSummary,
  hoverCurveToEditorCurve,
  revealRelativeToGlobalTime,
  sanitizeImageUrl,
  toHoverMotionConfig,
  type HoverCardDocument,
  type HoverCardRevealTrackId,
  type HoverCardSize,
  type HoverCardTrackId,
} from "./hoverCard";
import type { HoverCardSelection } from "./hoverCardHistory";
import { curveFromSlice } from "./hoverCurveSlice";
import { sampleHoverMotion, type HoverMotionCurve } from "./hoverMotion";
import { HOVER_TRACK_THEMES } from "./HoverCardTimeline";

const ALL_TRACK_IDS: readonly HoverCardTrackId[] = [
  "growth",
  ...HOVER_MOTION_REVEAL_TRACK_IDS,
];

export interface HoverCardInspectorProps {
  doc: HoverCardDocument;
  playhead: number;
  selectedTrack: HoverCardTrackId;
  selection: HoverCardSelection;
  onSelectTrack: (track: HoverCardTrackId) => void;
  onSelect: (selection: HoverCardSelection) => void;
  onAddKeyframeAtPlayhead: () => void;
  onUpdateDiscrete: (updater: (prev: HoverCardDocument) => HoverCardDocument) => void;
  onPreviewCurve: (
    track: HoverCardTrackId,
    startKeyframeId: string,
    curve: HoverMotionCurve,
  ) => void;
  onCommitCurve: (
    track: HoverCardTrackId,
    startKeyframeId: string,
    curve: HoverMotionCurve,
  ) => void;
  onAutoKeyGrowth: (patch: Partial<HoverCardSize>) => void;
  onAutoKeyReveal: (track: HoverCardRevealTrackId, value: number) => void;
  onUpdateGrowthKeyframe: (keyframeId: string, patch: Partial<HoverCardSize>) => void;
  onUpdateRevealKeyframe: (
    track: HoverCardRevealTrackId,
    keyframeId: string,
    value: number,
  ) => void;
  onMoveKeyframeCommit: (track: HoverCardTrackId, keyframeId: string, nextAt: number) => void;
  onDeleteKeyframe: (track: HoverCardTrackId, keyframeId: string) => void;
  onReset: () => void;
}

const inputClass =
  "w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 font-mono text-xs text-zinc-900 transition-colors duration-150 placeholder:text-zinc-400 hover:border-zinc-300 focus:border-pink-500 focus:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-500/25 disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:border-zinc-700 dark:focus:border-pink-500";

const textInputClass =
  "w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs text-zinc-900 transition-colors duration-150 placeholder:text-zinc-400 hover:border-zinc-300 focus:border-pink-500 focus:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-500/25 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:border-zinc-700 dark:focus:border-pink-500";

const labelClass = "block text-[11px] font-medium text-zinc-600 dark:text-zinc-400";

const smallBtnClass =
  "inline-flex cursor-pointer items-center justify-center rounded-md border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950 focus-visible:outline-2 focus-visible:outline-pink-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800";

interface NumericFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  disabled?: boolean;
  onCommit: (next: number) => void;
}

function NumericField({
  label,
  value,
  min,
  max,
  step = 1,
  suffix,
  disabled = false,
  onCommit,
}: NumericFieldProps) {
  const id = useId();
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);
  const cancelEdit = useRef(false);

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [value, focused]);

  const commitDraft = () => {
    const parsed = Number(draft);
    if (draft.trim() !== "" && Number.isFinite(parsed)) {
      if (parsed !== value) {
        onCommit(parsed);
      }
    } else {
      setDraft(String(value));
    }
  };

  return (
    <div className="space-y-1">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type="number"
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          value={draft}
          onFocus={() => {
            cancelEdit.current = false;
            setFocused(true);
          }}
          onChange={(event) => {
            const raw = event.target.value;
            setDraft(raw);
          }}
          onBlur={() => {
            setFocused(false);
            if (!cancelEdit.current) commitDraft();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.currentTarget.blur();
            } else if (event.key === "Escape") {
              cancelEdit.current = true;
              event.currentTarget.blur();
            }
          }}
          className={suffix ? `${inputClass} pr-8` : inputClass}
        />
        {suffix ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 font-mono text-[10px] text-zinc-400 dark:text-zinc-500"
          >
            {suffix}
          </span>
        ) : null}
      </div>
    </div>
  );
}

export function HoverCardInspector({
  doc,
  playhead,
  selectedTrack,
  selection,
  onSelectTrack,
  onSelect,
  onAddKeyframeAtPlayhead,
  onUpdateDiscrete,
  onPreviewCurve,
  onCommitCurve,
  onAutoKeyGrowth,
  onAutoKeyReveal,
  onUpdateGrowthKeyframe,
  onUpdateRevealKeyframe,
  onMoveKeyframeCommit,
  onDeleteKeyframe,
  onReset,
}: HoverCardInspectorProps) {
  const imageUrlId = useId();
  const imageAltId = useId();
  const descriptionId = useId();
  const presetSelectId = useId();

  const isDefaultImage = doc.content.imageSrc === DEFAULT_HOVER_CARD_IMAGE_SRC;
  const imageUrl = isDefaultImage ? "" : doc.content.imageSrc;
  const { description, imageAlt } = doc.content;
  const [imageUrlDraft, setImageUrlDraft] = useState(imageUrl);
  const [imageUrlInvalid, setImageUrlInvalid] = useState(false);
  const [descriptionDraft, setDescriptionDraft] = useState(description);
  const [altDraft, setAltDraft] = useState(imageAlt);

  useEffect(() => {
    setImageUrlDraft(imageUrl);
    setImageUrlInvalid(false);
  }, [imageUrl]);
  useEffect(() => setDescriptionDraft(description), [description]);
  useEffect(() => setAltDraft(imageAlt), [imageAlt]);

  const commitContent = (field: keyof HoverCardDocument["content"], value: string) => {
    onUpdateDiscrete((prev) => ({ ...prev, content: { ...prev.content, [field]: value } }));
  };

  const currentSample = useMemo(
    () => sampleHoverMotion(toHoverMotionConfig(doc), playhead),
    [doc, playhead],
  );

  // Resolve active selection details
  const selectedInterval = useMemo(() => {
    if (selection?.kind !== "interval") return null;
    if (selection.track === "growth") {
      const idx = doc.growth.findIndex((kf) => kf.id === selection.startKeyframeId);
      if (idx === -1 || idx >= doc.growth.length - 1) return null;
      const startKf = doc.growth[idx];
      const endKf = doc.growth[idx + 1];
      return {
        track: "growth" as const,
        startKeyframeId: startKf.id,
        startPct: Math.round(startKf.at * 100),
        endPct: Math.round(endKf.at * 100),
        curve: startKf.curve,
        slice: startKf.slice,
      };
    }
    const track = doc.reveal.tracks[selection.track];
    const idx = track.findIndex((kf) => kf.id === selection.startKeyframeId);
    if (idx === -1 || idx >= track.length - 1) return null;
    const startKf = track[idx];
    const endKf = track[idx + 1];
    return {
      track: selection.track,
      startKeyframeId: startKf.id,
      startPct: Math.round(revealRelativeToGlobalTime(doc.reveal, startKf.at) * 100),
      endPct: Math.round(revealRelativeToGlobalTime(doc.reveal, endKf.at) * 100),
      curve: startKf.curve,
      slice: startKf.slice,
    };
  }, [doc, selection]);

  const selectedKeyframe = useMemo(() => {
    if (selection?.kind !== "keyframe") return null;
    if (selection.track === "growth") {
      const idx = doc.growth.findIndex((kf) => kf.id === selection.keyframeId);
      if (idx === -1) return null;
      const kf = doc.growth[idx];
      return {
        track: "growth" as const,
        index: idx,
        isEndpoint: idx === 0 || idx === doc.growth.length - 1,
        kf,
      };
    }
    const track = doc.reveal.tracks[selection.track];
    const idx = track.findIndex((kf) => kf.id === selection.keyframeId);
    if (idx === -1) return null;
    const kf = track[idx];
    return {
      track: selection.track,
      index: idx,
      isEndpoint: idx === 0 || idx === track.length - 1,
      kf,
    };
  }, [doc, selection]);

  const editorCurve: Curve | null = useMemo(
    () => {
      if (!selectedInterval) return null;
      return selectedInterval.slice
        ? curveFromSlice(selectedInterval.slice)
        : hoverCurveToEditorCurve(selectedInterval.curve);
    },
    [selectedInterval],
  );
  const curveEdited = useRef(false);

  const handlePresetChange = (value: string) => {
    if (!selectedInterval || !value) return;
    if (value.startsWith("gsap:")) {
      const ease = value.slice(5);
      onCommitCurve(selectedInterval.track, selectedInterval.startKeyframeId, {
        kind: "gsap",
        ease,
      });
      return;
    }
    if (value.startsWith("bezier:")) {
      const name = value.slice(7);
      const preset = PRESETS.find((p) => p.name === name);
      if (!preset) return;
      onCommitCurve(
        selectedInterval.track,
        selectedInterval.startKeyframeId,
        editorCurveToHoverCurve(preset.curve, preset.name),
      );
    }
  };

  const activeTrackId: HoverCardTrackId = selection?.track ?? selectedTrack;
  const activeTrackTheme = HOVER_TRACK_THEMES[activeTrackId];
  const activeTrackFrames =
    activeTrackId === "growth" ? doc.growth : doc.reveal.tracks[activeTrackId];

  return (
    <section
      aria-labelledby="hover-inspector-heading"
      className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
    >
      <header className="flex items-center justify-between gap-2 border-b border-zinc-200/80 px-4 py-3 dark:border-zinc-800/80">
        <h2
          id="hover-inspector-heading"
          className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100"
        >
          Inspector
        </h2>
        <button
          type="button"
          onClick={onReset}
          className="inline-flex cursor-pointer items-center rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 transition-colors duration-150 hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
        >
          Reset to defaults
        </button>
      </header>

      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        {/* Track & Keyframe Switcher (makes every Growth & Description Reveal track directly editable) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold tracking-wide text-zinc-500 uppercase dark:text-zinc-400">
              Editable Track
            </span>
            <button
              type="button"
              onClick={onAddKeyframeAtPlayhead}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-pink-500 ${activeTrackTheme.addBtn}`}
            >
              + Key at {Math.round(playhead * 100)}%
            </button>
          </div>

          <div
            role="group"
            aria-label="Select track to edit"
            className="flex flex-wrap gap-1.5"
          >
            {ALL_TRACK_IDS.map((trackId) => {
              const meta = HOVER_CARD_TRACK_META[trackId];
              const theme = HOVER_TRACK_THEMES[trackId];
              const isSelected = activeTrackId === trackId;
              return (
                <button
                  key={trackId}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => onSelectTrack(trackId)}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-pink-500 ${
                    isSelected
                      ? theme.labelActive
                      : "border-zinc-200 bg-zinc-50/80 text-zinc-600 hover:border-zinc-300 hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-950/70 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:bg-zinc-800/70 dark:hover:text-zinc-200"
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${theme.swatch}`} aria-hidden="true" />
                  <span>{meta.shortLabel}</span>
                </button>
              );
            })}
          </div>

          {/* Active track keyframes & intervals quick-pick strip */}
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-zinc-200/80 bg-zinc-50/70 p-1.5 dark:border-zinc-800/80 dark:bg-zinc-950/60">
            {activeTrackFrames.map((kf, idx) => {
              const isEndpoint = idx === 0 || idx === activeTrackFrames.length - 1;
              const globalPct =
                activeTrackId === "growth"
                  ? Math.round(kf.at * 100)
                  : Math.round(revealRelativeToGlobalTime(doc.reveal, kf.at) * 100);
              const isKfSelected =
                selection?.kind === "keyframe" &&
                selection.track === activeTrackId &&
                selection.keyframeId === kf.id;
              const isIntervalSelected =
                selection?.kind === "interval" &&
                selection.track === activeTrackId &&
                selection.startKeyframeId === kf.id;

              return (
                <div key={kf.id} className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      onSelect({ kind: "keyframe", track: activeTrackId, keyframeId: kf.id })
                    }
                    onContextMenu={(event) => {
                      event.preventDefault();
                      if (!isEndpoint) {
                        onDeleteKeyframe(activeTrackId, kf.id);
                      }
                    }}
                    title={
                      isEndpoint
                        ? `Edit endpoint keyframe at ${globalPct}%`
                        : `Edit keyframe at ${globalPct}% · right-click to delete`
                    }
                    className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-pink-500 ${
                      isKfSelected
                        ? activeTrackTheme.labelActive
                        : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700"
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rotate-45 ${activeTrackTheme.dot}`} aria-hidden="true" />
                    <span>{globalPct}%</span>
                  </button>

                  {idx < activeTrackFrames.length - 1 ? (
                    <button
                      type="button"
                      onClick={() =>
                        onSelect({
                          kind: "interval",
                          track: activeTrackId,
                          startKeyframeId: kf.id,
                        })
                      }
                      title={`Edit curve for interval ${idx + 1}`}
                      className={`cursor-pointer rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-pink-500 ${
                        isIntervalSelected
                          ? activeTrackTheme.countActive
                          : "text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-700 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                      }`}
                    >
                      curve
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>

        {/* Selected Interval Curve Editor */}
        {selectedInterval ? (
          <fieldset className={`space-y-3 rounded-xl border bg-zinc-50/60 p-3 dark:bg-zinc-950/50 ${activeTrackTheme.trackActive}`}>
            <div className="flex items-center justify-between gap-2">
              <legend className="text-xs font-semibold tracking-wide text-zinc-900 uppercase dark:text-zinc-100">
                {HOVER_CARD_TRACK_META[selectedInterval.track].label} Interval Curve
              </legend>
              <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                {selectedInterval.startPct}% → {selectedInterval.endPct}%
              </span>
            </div>

            {!editorCurve ? (
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                This interval keeps its exact motion. Choose a preset to replace it with an editable curve.
              </p>
            ) : selectedInterval.slice?.curve.kind === "gsap" ? (
              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                The graph approximates the preset for this interval. Playback keeps the original until you edit it.
              </p>
            ) : null}

            {editorCurve && (
              <div className="h-44 w-full overflow-hidden rounded-lg border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
                <CurveEditor
                  curve={editorCurve}
                  onChange={(next) => {
                    curveEdited.current = true;
                    onPreviewCurve(
                      selectedInterval.track,
                      selectedInterval.startKeyframeId,
                      editorCurveToHoverCurve(next),
                    );
                  }}
                  onCommit={(next) => {
                    if (!curveEdited.current) return;
                    curveEdited.current = false;
                    onCommitCurve(
                      selectedInterval.track,
                      selectedInterval.startKeyframeId,
                      editorCurveToHoverCurve(next),
                    );
                  }}
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              {editorCurve && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onCommitCurve(
                        selectedInterval.track,
                        selectedInterval.startKeyframeId,
                        editorCurveToHoverCurve(addPoint(editorCurve)),
                      )
                    }
                    className={smallBtnClass}
                  >
                    + Anchor
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onCommitCurve(
                        selectedInterval.track,
                        selectedInterval.startKeyframeId,
                        editorCurveToHoverCurve(flip(editorCurve)),
                      )
                    }
                    className={smallBtnClass}
                  >
                    Flip
                  </button>
                </div>
              )}

              <div className="flex items-center gap-1.5">
                <label htmlFor={presetSelectId} className="sr-only">
                  Curve preset
                </label>
                <select
                  id={presetSelectId}
                  value={
                    selectedInterval.slice
                      ? ""
                      : selectedInterval.curve?.kind === "gsap"
                      ? `gsap:${selectedInterval.curve.ease}`
                      : selectedInterval.curve?.preset
                        ? `bezier:${selectedInterval.curve.preset}`
                        : ""
                  }
                  onChange={(e) => handlePresetChange(e.target.value)}
                  className="rounded-md border border-zinc-200 bg-white px-2 py-1 text-[11px] text-zinc-800 focus:border-pink-500 focus:outline-none dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
                >
                  <option value="" disabled>
                    {selectedInterval.slice ? "Choose a preset" : formatCurveSummary(selectedInterval.curve)}
                  </option>
                  <optgroup label="Curve Presets">
                    {PRESETS.map((p) => (
                      <option key={p.name} value={`bezier:${p.name}`}>
                        {p.name}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="GSAP Presets">
                    {HOVER_CARD_EASE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={`gsap:${opt.value}`}>
                        {opt.label}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>
            </div>

            {editorCurve && <p className="text-[10px] text-zinc-500 dark:text-zinc-400">
              Double-click graph to add anchor · right-click interior anchor to delete.
              {HOVER_CARD_TRACK_META[selectedInterval.track].bounded01
                ? " Output is clamped to [0, 1] for this track."
                : " Overshoot outside [0, 1] is supported."}
            </p>}
          </fieldset>
        ) : null}

        {/* Selected Keyframe Editor */}
        {selectedKeyframe ? (
          <fieldset className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50/60 p-3 dark:border-zinc-800 dark:bg-zinc-950/50">
            <div className="flex items-center justify-between gap-2">
              <legend className="text-xs font-semibold tracking-wide text-zinc-900 uppercase dark:text-zinc-100">
                Selected {HOVER_CARD_TRACK_META[selectedKeyframe.track].label} Keyframe
              </legend>
              {!selectedKeyframe.isEndpoint ? (
                <button
                  type="button"
                  onClick={() =>
                    onDeleteKeyframe(selectedKeyframe.track, selectedKeyframe.kf.id)
                  }
                  className="cursor-pointer rounded-md border border-rose-500/35 bg-rose-500/10 px-2 py-0.5 text-[11px] font-medium text-rose-700 hover:bg-rose-500/20 focus-visible:outline-2 focus-visible:outline-rose-500 dark:text-rose-300"
                >
                  Delete keyframe
                </button>
              ) : (
                <span className="rounded bg-zinc-200/70 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                  Fixed endpoint
                </span>
              )}
            </div>

            {selectedKeyframe.track === "growth" ? (
              <div className="grid grid-cols-3 gap-2">
                <NumericField
                  label="Time"
                  value={Math.round(selectedKeyframe.kf.at * 100)}
                  min={1}
                  max={99}
                  step={1}
                  suffix="%"
                  disabled={selectedKeyframe.isEndpoint}
                  onCommit={(pct) =>
                    onMoveKeyframeCommit("growth", selectedKeyframe.kf.id, pct / 100)
                  }
                />
                <NumericField
                  label="Width"
                  value={selectedKeyframe.kf.width}
                  min={HOVER_CARD_LIMITS.width.min}
                  max={HOVER_CARD_LIMITS.width.max}
                  step={HOVER_CARD_LIMITS.width.step}
                  suffix="px"
                  onCommit={(width) =>
                    onUpdateGrowthKeyframe(selectedKeyframe.kf.id, { width })
                  }
                />
                <NumericField
                  label="Height"
                  value={selectedKeyframe.kf.height}
                  min={HOVER_CARD_LIMITS.height.min}
                  max={HOVER_CARD_LIMITS.height.max}
                  step={HOVER_CARD_LIMITS.height.step}
                  suffix="px"
                  onCommit={(height) =>
                    onUpdateGrowthKeyframe(selectedKeyframe.kf.id, { height })
                  }
                />
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <NumericField
                  label="Reveal rel. time"
                  value={Math.round(selectedKeyframe.kf.at * 100)}
                  min={1}
                  max={99}
                  step={1}
                  suffix="%"
                  disabled={selectedKeyframe.isEndpoint}
                  onCommit={(pct) =>
                    onMoveKeyframeCommit(
                      selectedKeyframe.track,
                      selectedKeyframe.kf.id,
                      pct / 100,
                    )
                  }
                />
                {selectedKeyframe.track === "revealHeight" ? (
                  <NumericField
                    label="Reveal Height"
                    value={Math.round(selectedKeyframe.kf.value * 100)}
                    min={0}
                    max={100}
                    step={1}
                    suffix="%"
                    onCommit={(pct) =>
                      onUpdateRevealKeyframe(
                        "revealHeight",
                        selectedKeyframe.kf.id,
                        pct / 100,
                      )
                    }
                  />
                ) : (
                  <NumericField
                    label={HOVER_CARD_TRACK_META[selectedKeyframe.track].label}
                    value={selectedKeyframe.kf.value}
                    min={HOVER_CARD_TRACK_META[selectedKeyframe.track].min}
                    max={HOVER_CARD_TRACK_META[selectedKeyframe.track].max}
                    step={HOVER_CARD_TRACK_META[selectedKeyframe.track].step}
                    suffix={HOVER_CARD_TRACK_META[selectedKeyframe.track].unit || undefined}
                    onCommit={(val) =>
                      onUpdateRevealKeyframe(
                        selectedKeyframe.track,
                        selectedKeyframe.kf.id,
                        val,
                      )
                    }
                  />
                )}
              </div>
            )}
          </fieldset>
        ) : null}

        {/* Current Playhead Auto-Key Values (always editable, including when description is hidden) */}
        <fieldset className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <legend className="text-xs font-semibold tracking-wide text-zinc-900 uppercase dark:text-zinc-100">
              Playhead Values ({Math.round(playhead * 100)}%)
            </legend>
            <span className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
              Edits auto-key at playhead
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <NumericField
              label="Width"
              value={Math.round(currentSample.width)}
              min={HOVER_CARD_LIMITS.width.min}
              max={HOVER_CARD_LIMITS.width.max}
              step={HOVER_CARD_LIMITS.width.step}
              suffix="px"
              onCommit={(width) => onAutoKeyGrowth({ width })}
            />
            <NumericField
              label="Height"
              value={Math.round(currentSample.height)}
              min={HOVER_CARD_LIMITS.height.min}
              max={HOVER_CARD_LIMITS.height.max}
              step={HOVER_CARD_LIMITS.height.step}
              suffix="px"
              onCommit={(height) => onAutoKeyGrowth({ height })}
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <NumericField
              label="Opacity"
              value={+currentSample.opacity.toFixed(2)}
              min={0}
              max={1}
              step={0.05}
              onCommit={(opacity) => onAutoKeyReveal("opacity", opacity)}
            />
            <NumericField
              label="Offset Y"
              value={Math.round(currentSample.offsetY)}
              min={HOVER_CARD_LIMITS.offsetY.min}
              max={HOVER_CARD_LIMITS.offsetY.max}
              step={1}
              suffix="px"
              onCommit={(offsetY) => onAutoKeyReveal("offsetY", offsetY)}
            />
            <NumericField
              label="Reveal Height"
              value={Math.round(currentSample.revealHeight * 100)}
              min={0}
              max={100}
              step={1}
              suffix="%"
              onCommit={(pct) => onAutoKeyReveal("revealHeight", pct / 100)}
            />
            <NumericField
              label="Gap"
              value={Math.round(currentSample.gap)}
              min={HOVER_CARD_LIMITS.gap.min}
              max={HOVER_CARD_LIMITS.gap.max}
              step={1}
              suffix="px"
              onCommit={(gap) => onAutoKeyReveal("gap", gap)}
            />
          </div>
        </fieldset>

        <hr className="border-zinc-200/80 dark:border-zinc-800/80" />

        {/* Timing & Reveal Window */}
        <fieldset className="space-y-3">
          <legend className="text-xs font-semibold tracking-wide text-zinc-900 uppercase dark:text-zinc-100">
            Timing &amp; Reveal Window
          </legend>

          <div className="grid grid-cols-3 gap-2">
            <NumericField
              label="Duration"
              value={doc.durationMs}
              min={HOVER_CARD_LIMITS.durationMs.min}
              max={HOVER_CARD_LIMITS.durationMs.max}
              step={HOVER_CARD_LIMITS.durationMs.step}
              suffix="ms"
              onCommit={(durationMs) =>
                onUpdateDiscrete((prev) => ({ ...prev, durationMs }))
              }
            />
            <NumericField
              label="Reveal start"
              value={Math.round(doc.reveal.start * 100)}
              min={0}
              max={95}
              step={1}
              suffix="%"
              onCommit={(pct) =>
                onUpdateDiscrete((prev) => ({
                  ...prev,
                  reveal: { ...prev.reveal, start: pct / 100 },
                }))
              }
            />
            <NumericField
              label="Reveal end"
              value={Math.round(doc.reveal.end * 100)}
              min={5}
              max={100}
              step={1}
              suffix="%"
              onCommit={(pct) =>
                onUpdateDiscrete((prev) => ({
                  ...prev,
                  reveal: { ...prev.reveal, end: pct / 100 },
                }))
              }
            />
          </div>
        </fieldset>

        <hr className="border-zinc-200/80 dark:border-zinc-800/80" />

        {/* Content */}
        <fieldset className="space-y-3">
          <legend className="text-xs font-semibold tracking-wide text-zinc-900 uppercase dark:text-zinc-100">
            Content
          </legend>

          <div className="space-y-1">
            <label htmlFor={descriptionId} className={labelClass}>
              Description
            </label>
            <textarea
              id={descriptionId}
              rows={3}
              value={descriptionDraft}
              onChange={(event) => setDescriptionDraft(event.target.value)}
              onBlur={() => commitContent("description", descriptionDraft)}
              className={`${textInputClass} resize-y`}
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor={imageUrlId} className={labelClass}>
                Image URL
              </label>
              {!isDefaultImage ? (
                <button
                  type="button"
                  onClick={() => {
                    setImageUrlDraft("");
                    setImageUrlInvalid(false);
                    commitContent("imageSrc", DEFAULT_HOVER_CARD_IMAGE_SRC);
                  }}
                  className="cursor-pointer text-[11px] font-medium text-pink-600 hover:underline dark:text-pink-400"
                >
                  Use default artwork
                </button>
              ) : null}
            </div>
            <input
              id={imageUrlId}
              type="text"
              value={imageUrlDraft}
              placeholder="Default artwork (or https://...)"
              aria-invalid={imageUrlInvalid}
              aria-describedby={imageUrlInvalid ? `${imageUrlId}-error` : undefined}
              onChange={(event) => {
                setImageUrlDraft(event.target.value);
                setImageUrlInvalid(false);
              }}
              onBlur={() => {
                const next = imageUrlDraft.trim();
                const sanitized = next ? sanitizeImageUrl(next, "") : DEFAULT_HOVER_CARD_IMAGE_SRC;
                if (!sanitized) {
                  setImageUrlInvalid(true);
                  return;
                }
                setImageUrlDraft(next);
                commitContent("imageSrc", sanitized);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
              }}
              className={textInputClass}
            />
            {imageUrlInvalid && (
              <p id={`${imageUrlId}-error`} className="text-xs text-rose-700 dark:text-rose-300">
                Enter a valid image URL or leave the field blank for the default artwork.
              </p>
            )}
          </div>

          <div className="space-y-1">
            <label htmlFor={imageAltId} className={labelClass}>
              Image alt text
            </label>
            <input
              id={imageAltId}
              type="text"
              value={altDraft}
              onChange={(event) => setAltDraft(event.target.value)}
              onBlur={() => commitContent("imageAlt", altDraft)}
              className={textInputClass}
            />
          </div>
        </fieldset>

        <hr className="border-zinc-200/80 dark:border-zinc-800/80" />

        {/* Container style */}
        <fieldset className="space-y-3">
          <legend className="text-xs font-semibold tracking-wide text-zinc-900 uppercase dark:text-zinc-100">
            Container Style
          </legend>

          <div className="grid grid-cols-2 gap-2.5">
            <NumericField
              label="Padding"
              value={doc.style.padding}
              min={HOVER_CARD_LIMITS.padding.min}
              max={HOVER_CARD_LIMITS.padding.max}
              step={HOVER_CARD_LIMITS.padding.step}
              suffix="px"
              onCommit={(padding) =>
                onUpdateDiscrete((prev) => ({ ...prev, style: { ...prev.style, padding } }))
              }
            />
            <NumericField
              label="Border radius"
              value={doc.style.borderRadius}
              min={HOVER_CARD_LIMITS.borderRadius.min}
              max={HOVER_CARD_LIMITS.borderRadius.max}
              step={HOVER_CARD_LIMITS.borderRadius.step}
              suffix="px"
              onCommit={(borderRadius) =>
                onUpdateDiscrete((prev) => ({ ...prev, style: { ...prev.style, borderRadius } }))
              }
            />
          </div>
        </fieldset>
      </div>
    </section>
  );
}
