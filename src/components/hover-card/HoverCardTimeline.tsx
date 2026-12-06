import {
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  HOVER_CARD_LIMITS,
  HOVER_CARD_TRACK_META,
  HOVER_MOTION_REVEAL_TRACK_IDS,
  formatCurveSummary,
  revealRelativeToGlobalTime,
  type HoverCardDocument,
  type HoverCardRevealTrackId,
  type HoverCardTrackId,
} from "./hoverCard";
import type { HoverCardSelection } from "./hoverCardHistory";

export interface HoverCardTimelineProps {
  doc: HoverCardDocument;
  playhead: number;
  hoverEnabled: boolean;
  selectedTrack: HoverCardTrackId;
  selection: HoverCardSelection;
  onSelectTrack: (track: HoverCardTrackId) => void;
  onSelect: (selection: HoverCardSelection) => void;
  onScrub: (progress: number) => void;
  onPlay: () => void;
  onReverse: () => void;
  onPause: () => void;
  onResetPlayhead: () => void;
  onToggleHover: () => void;
  onAddKeyframeAtPlayhead: () => void;
  onDoubleClickTrack: (track: HoverCardTrackId, globalTime: number) => void;
  onMoveKeyframePreview: (
    baseDoc: HoverCardDocument,
    track: HoverCardTrackId,
    keyframeId: string,
    nextAt: number,
  ) => void;
  onRevealWindowPreview: (baseDoc: HoverCardDocument, start: number, end: number) => void;
  onRevealWindowCommit: (start: number, end: number) => void;
  onGestureCommit: () => void;
}

type DragState =
  | {
      kind: "reveal-start" | "reveal-end" | "reveal-move";
      pointerId: number;
      startX: number;
      trackWidth: number;
      initialStart: number;
      initialEnd: number;
      baseDoc: HoverCardDocument;
      moved: boolean;
    }
  | {
      kind: "keyframe";
      track: HoverCardTrackId;
      keyframeId: string;
      pointerId: number;
      startX: number;
      trackWidth: number;
      initialAt: number;
      baseDoc: HoverCardDocument;
      moved: boolean;
    };

const controlBtn =
  "inline-flex cursor-pointer items-center justify-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-1 text-xs font-medium text-zinc-700 transition-colors duration-150 hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-100";

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function round3(value: number): number {
  return +value.toFixed(3);
}

const REVEAL_TRACK_COLORS: Record<
  HoverCardRevealTrackId,
  { bar: string; selectedBar: string; marker: string; dot: string }
> = {
  opacity: {
    bar: "bg-sky-500/20 hover:bg-sky-500/30 dark:bg-sky-400/20 dark:hover:bg-sky-400/30",
    selectedBar: "bg-sky-500/40 ring-1 ring-sky-500 dark:bg-sky-400/35 dark:ring-sky-400",
    marker: "border-sky-600 dark:border-sky-400",
    dot: "bg-sky-600 dark:bg-sky-400",
  },
  offsetY: {
    bar: "bg-amber-500/20 hover:bg-amber-500/30 dark:bg-amber-400/20 dark:hover:bg-amber-400/30",
    selectedBar: "bg-amber-500/40 ring-1 ring-amber-500 dark:bg-amber-400/35 dark:ring-amber-400",
    marker: "border-amber-600 dark:border-amber-400",
    dot: "bg-amber-600 dark:bg-amber-400",
  },
  revealHeight: {
    bar: "bg-emerald-500/20 hover:bg-emerald-500/30 dark:bg-emerald-400/20 dark:hover:bg-emerald-400/30",
    selectedBar: "bg-emerald-500/40 ring-1 ring-emerald-500 dark:bg-emerald-400/35 dark:ring-emerald-400",
    marker: "border-emerald-600 dark:border-emerald-400",
    dot: "bg-emerald-600 dark:bg-emerald-400",
  },
  gap: {
    bar: "bg-violet-500/20 hover:bg-violet-500/30 dark:bg-violet-400/20 dark:hover:bg-violet-400/30",
    selectedBar: "bg-violet-500/40 ring-1 ring-violet-500 dark:bg-violet-400/35 dark:ring-violet-400",
    marker: "border-violet-600 dark:border-violet-400",
    dot: "bg-violet-600 dark:bg-violet-400",
  },
};

export function HoverCardTimeline({
  doc,
  playhead,
  hoverEnabled,
  selectedTrack,
  selection,
  onSelectTrack,
  onSelect,
  onScrub,
  onPlay,
  onReverse,
  onPause,
  onResetPlayhead,
  onToggleHover,
  onAddKeyframeAtPlayhead,
  onDoubleClickTrack,
  onMoveKeyframePreview,
  onRevealWindowPreview,
  onRevealWindowCommit,
  onGestureCommit,
}: HoverCardTimelineProps) {
  const growthTrackRef = useRef<HTMLDivElement | null>(null);
  const revealWindowRef = useRef<HTMLDivElement | null>(null);
  const revealTrackRefs = useRef<Record<HoverCardRevealTrackId, HTMLDivElement | null>>({
    opacity: null,
    offsetY: null,
    revealHeight: null,
    gap: null,
  });
  const dragRef = useRef<DragState | null>(null);
  const [revealTracksExpanded, setRevealTracksExpanded] = useState(true);

  const currentMs = Math.round(playhead * doc.durationMs);
  const playheadPct = Math.round(playhead * 100);
  const revealStartPct = Math.round(doc.reveal.start * 100);
  const revealEndPct = Math.round(doc.reveal.end * 100);
  const selectedTrackLabel = HOVER_CARD_TRACK_META[selectedTrack].label;

  const beginRevealWindowDrag = (
    event: ReactPointerEvent<HTMLElement>,
    kind: "reveal-start" | "reveal-end" | "reveal-move",
  ) => {
    const trackEl = revealWindowRef.current;
    if (!trackEl || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = trackEl.getBoundingClientRect();
    if (rect.width <= 0) return;

    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      kind,
      pointerId: event.pointerId,
      startX: event.clientX,
      trackWidth: rect.width,
      initialStart: doc.reveal.start,
      initialEnd: doc.reveal.end,
      baseDoc: doc,
      moved: false,
    };
  };

  const selectKeyframe = (track: HoverCardTrackId, keyframeId: string) => {
    onSelectTrack(track);
    onSelect({ kind: "keyframe", track, keyframeId });
  };

  const beginKeyframeDrag = (
    event: ReactPointerEvent<HTMLButtonElement>,
    track: HoverCardTrackId,
    keyframeId: string,
    initialAt: number,
    draggable: boolean,
  ) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    selectKeyframe(track, keyframeId);
    if (!draggable) return;

    const trackEl =
      track === "growth" ? growthTrackRef.current : revealTrackRefs.current[track];
    if (!trackEl) return;
    const rect = trackEl.getBoundingClientRect();
    if (rect.width <= 0) return;

    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      kind: "keyframe",
      track,
      keyframeId,
      pointerId: event.pointerId,
      startX: event.clientX,
      trackWidth: rect.width,
      initialAt,
      baseDoc: doc,
      moved: false,
    };
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    if (Math.abs(event.clientX - drag.startX) > 2) {
      drag.moved = true;
    }

    const deltaGlobal = (event.clientX - drag.startX) / drag.trackWidth;
    const minSpan = HOVER_CARD_LIMITS.revealMinSpan;

    if (drag.kind === "reveal-start") {
      const maxStart = Math.max(0, drag.initialEnd - minSpan);
      const nextStart = round3(Math.min(maxStart, Math.max(0, drag.initialStart + deltaGlobal)));
      onRevealWindowPreview(drag.baseDoc, nextStart, drag.initialEnd);
      return;
    }

    if (drag.kind === "reveal-end") {
      const minEnd = Math.min(1, drag.initialStart + minSpan);
      const nextEnd = round3(Math.min(1, Math.max(minEnd, drag.initialEnd + deltaGlobal)));
      onRevealWindowPreview(drag.baseDoc, drag.initialStart, nextEnd);
      return;
    }

    if (drag.kind === "reveal-move") {
      const span = drag.initialEnd - drag.initialStart;
      const clampedStart = round3(Math.min(1 - span, Math.max(0, drag.initialStart + deltaGlobal)));
      const clampedEnd = round3(clampedStart + span);
      onRevealWindowPreview(drag.baseDoc, clampedStart, clampedEnd);
      return;
    }

    if (drag.kind === "keyframe" && drag.moved) {
      if (drag.track === "growth") {
        const nextAt = clamp01(drag.initialAt + deltaGlobal);
        onMoveKeyframePreview(drag.baseDoc, "growth", drag.keyframeId, nextAt);
      } else {
        const revealSpan = Math.max(
          HOVER_CARD_LIMITS.revealMinSpan,
          drag.baseDoc.reveal.end - drag.baseDoc.reveal.start,
        );
        const deltaRel = deltaGlobal / revealSpan;
        const nextRelAt = clamp01(drag.initialAt + deltaRel);
        onMoveKeyframePreview(drag.baseDoc, drag.track, drag.keyframeId, nextRelAt);
      }
    }
  };

  const endDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const didMove = drag.moved;
    dragRef.current = null;
    if (didMove) {
      onGestureCommit();
    }
  };

  const handleTrackDoubleClick = (
    event: ReactMouseEvent<HTMLDivElement>,
    track: HoverCardTrackId,
  ) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const globalAt = clamp01((event.clientX - rect.left) / rect.width);
    onDoubleClickTrack(track, round3(globalAt));
  };

  const handleRevealStartKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 0.05 : 0.01;
    const maxStart = Math.max(0, doc.reveal.end - HOVER_CARD_LIMITS.revealMinSpan);
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      onRevealWindowCommit(round3(Math.max(0, doc.reveal.start - step)), doc.reveal.end);
    } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      onRevealWindowCommit(round3(Math.min(maxStart, doc.reveal.start + step)), doc.reveal.end);
    } else if (event.key === "Home") {
      event.preventDefault();
      onRevealWindowCommit(0, doc.reveal.end);
    } else if (event.key === "End") {
      event.preventDefault();
      onRevealWindowCommit(round3(maxStart), doc.reveal.end);
    }
  };

  const handleRevealEndKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 0.05 : 0.01;
    const minEnd = Math.min(1, doc.reveal.start + HOVER_CARD_LIMITS.revealMinSpan);
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      onRevealWindowCommit(doc.reveal.start, round3(Math.max(minEnd, doc.reveal.end - step)));
    } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      onRevealWindowCommit(doc.reveal.start, round3(Math.min(1, doc.reveal.end + step)));
    } else if (event.key === "Home") {
      event.preventDefault();
      onRevealWindowCommit(doc.reveal.start, round3(minEnd));
    } else if (event.key === "End") {
      event.preventDefault();
      onRevealWindowCommit(doc.reveal.start, 1);
    }
  };

  return (
    <section
      aria-label="Motion timeline"
      className="border-t border-zinc-200/80 bg-white px-4 py-3 dark:border-zinc-800/80 dark:bg-zinc-900"
    >
      {/* Transport + add keyframe + hover toggle */}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={onPlay} className={controlBtn} aria-label="Play hover">
            Play
          </button>
          <button type="button" onClick={onReverse} className={controlBtn} aria-label="Reverse hover">
            Reverse
          </button>
          <button type="button" onClick={onPause} className={controlBtn} aria-label="Pause">
            Pause
          </button>
          <button
            type="button"
            onClick={onResetPlayhead}
            className={controlBtn}
            aria-label="Reset playhead"
          >
            0%
          </button>
          <button
            type="button"
            onClick={() => onScrub(1)}
            className={controlBtn}
            aria-label="Jump to end"
          >
            100%
          </button>

          <button
            type="button"
            onClick={onAddKeyframeAtPlayhead}
            data-add-keyframe-track={selectedTrack}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-pink-500/40 bg-pink-500/10 px-2 py-1 text-xs font-medium text-pink-700 transition-colors duration-150 hover:bg-pink-500/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:border-pink-400/40 dark:bg-pink-500/15 dark:text-pink-300 dark:hover:bg-pink-500/25"
            title={`Insert ${selectedTrackLabel} keyframe at ${playheadPct}%`}
          >
            + Add {selectedTrackLabel} keyframe
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-pressed={hoverEnabled}
            onClick={onToggleHover}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${
              hoverEnabled
                ? "border-pink-500/40 bg-pink-500/10 text-pink-700 dark:border-pink-400/40 dark:bg-pink-500/15 dark:text-pink-300"
                : "border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${hoverEnabled ? "bg-pink-500" : "bg-zinc-400"}`}
              aria-hidden="true"
            />
            <span>{hoverEnabled ? "Hover preview" : "Scrub lock"}</span>
          </button>

          <output
            aria-label="Playhead time"
            className="min-w-[104px] rounded-md bg-zinc-100 px-2 py-1 text-right font-mono text-xs tabular-nums text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
          >
            {currentMs}ms · {playheadPct}%
          </output>
        </div>
      </div>

      {/* Master scrubbable playhead */}
      <div className="mb-2.5 flex items-center gap-3">
        <label
          htmlFor="hover-timeline-playhead"
          className="w-24 shrink-0 text-[11px] font-medium text-zinc-500 dark:text-zinc-400"
        >
          Playhead
        </label>
        <div className="relative flex-1">
          <input
            id="hover-timeline-playhead"
            type="range"
            min={0}
            max={1000}
            step={1}
            value={Math.round(playhead * 1000)}
            aria-label="Timeline playhead"
            aria-valuetext={`${playheadPct}% (${currentMs}ms of ${doc.durationMs}ms)`}
            onChange={(event) => onScrub(round3(Number(event.target.value) / 1000))}
            className="h-2 w-full cursor-pointer accent-pink-600 dark:accent-pink-500"
          />
          <div className="mt-0.5 flex justify-between font-mono text-[10px] text-zinc-400 dark:text-zinc-500">
            <span>0ms</span>
            <span>{Math.round(doc.durationMs * 0.5)}ms</span>
            <span>{doc.durationMs}ms</span>
          </div>
        </div>
      </div>

      {/* Tracks */}
      <div className="space-y-1.5">
        {/* Track 1: Growth */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onSelectTrack("growth")}
            aria-pressed={selectedTrack === "growth"}
            className={`w-24 shrink-0 cursor-pointer rounded-md px-1.5 py-1 text-left transition-colors focus-visible:outline-2 focus-visible:outline-pink-500 ${
              selectedTrack === "growth"
                ? "bg-pink-500/10 text-pink-700 dark:bg-pink-500/15 dark:text-pink-300"
                : "text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800/70"
            }`}
          >
            <div className="text-xs font-medium">Growth</div>
            <div className="font-mono text-[10px] opacity-75">{doc.growth.length} keys</div>
          </button>

          <div
            ref={growthTrackRef}
            data-timeline-track="growth"
            onDoubleClick={(e) => handleTrackDoubleClick(e, "growth")}
            className={`relative h-7 flex-1 rounded-lg border bg-zinc-100/80 dark:bg-zinc-950 ${
              selectedTrack === "growth"
                ? "border-pink-400/60 dark:border-pink-500/50"
                : "border-zinc-200 dark:border-zinc-800"
            }`}
            title="Click marker for values, click interval for curve, double-click to insert keyframe"
          >
            {/* Growth interval bars */}
            {doc.growth.slice(0, -1).map((kf, idx) => {
              const next = doc.growth[idx + 1];
              const isSelected =
                selection?.kind === "interval" &&
                selection.track === "growth" &&
                selection.startKeyframeId === kf.id;
              return (
                <button
                  key={`seg-${kf.id}`}
                  type="button"
                  aria-label={`Edit Growth interval ${Math.round(kf.at * 100)}% to ${Math.round(next.at * 100)}% curve`}
                  data-timeline-interval={`growth:${kf.id}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectTrack("growth");
                    onSelect({ kind: "interval", track: "growth", startKeyframeId: kf.id });
                  }}
                  style={{
                    left: `${kf.at * 100}%`,
                    width: `${Math.max(0, next.at - kf.at) * 100}%`,
                  }}
                  className={`absolute top-1 bottom-1 z-10 cursor-pointer rounded-sm transition-colors focus-visible:outline-2 focus-visible:outline-pink-500 ${
                    isSelected
                      ? "bg-pink-500/40 ring-1 ring-pink-500 dark:bg-pink-400/35 dark:ring-pink-400"
                      : "bg-pink-500/20 hover:bg-pink-500/30 dark:bg-pink-400/20 dark:hover:bg-pink-400/30"
                  }`}
                  title={`Curve: ${formatCurveSummary(kf.curve)}`}
                />
              );
            })}

            {/* Playhead needle */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 bottom-0 z-15 w-0.5 -translate-x-1/2 bg-zinc-900 dark:bg-white"
              style={{ left: `${playhead * 100}%` }}
            />

            {/* Growth keyframe markers */}
            {doc.growth.map((kf, idx) => {
              const isEndpoint = idx === 0 || idx === doc.growth.length - 1;
              const isSelected =
                selection?.kind === "keyframe" &&
                selection.track === "growth" &&
                selection.keyframeId === kf.id;
              return (
                <button
                  key={kf.id}
                  type="button"
                  aria-label={`Growth keyframe at ${Math.round(kf.at * 100)}% (${kf.width}×${kf.height})`}
                  onClick={() => selectKeyframe("growth", kf.id)}
                  data-timeline-keyframe={`growth:${kf.id}`}
                  onPointerDown={(e) => beginKeyframeDrag(e, "growth", kf.id, kf.at, !isEndpoint)}
                  onPointerMove={handlePointerMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  style={{ left: `${kf.at * 100}%` }}
                  className={`absolute top-1/2 z-20 flex h-4.5 w-4.5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-sm border bg-white shadow-xs transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:bg-zinc-900 ${
                    isEndpoint ? "cursor-pointer" : "cursor-ew-resize"
                  } ${
                    isSelected
                      ? "scale-115 border-pink-600 ring-2 ring-pink-500/40 dark:border-pink-400"
                      : "border-pink-600/80 hover:scale-110 dark:border-pink-400/80"
                  }`}
                  title={`${kf.width}×${kf.height} at ${Math.round(kf.at * 100)}%${isEndpoint ? " (endpoint)" : " (drag to move)"}`}
                >
                  <span
                    className={`h-2 w-2 rotate-45 ${
                      isSelected ? "bg-pink-600 dark:bg-pink-400" : "bg-pink-500/80 dark:bg-pink-400/80"
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </div>

        {/* Reveal Window Header Bar */}
        <div className="flex items-center gap-3 pt-1">
          <div className="w-24 shrink-0 px-1.5">
            <div className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
              Reveal Window
            </div>
            <div className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
              {revealStartPct}%–{revealEndPct}%
            </div>
          </div>

          <div
            ref={revealWindowRef}
            className="relative h-6 flex-1 rounded-md border border-zinc-200 bg-zinc-100/70 dark:border-zinc-800 dark:bg-zinc-950"
          >
            {/* Playhead needle */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 bottom-0 z-15 w-0.5 -translate-x-1/2 bg-zinc-900/70 dark:bg-white/70"
              style={{ left: `${playhead * 100}%` }}
            />

            {/* Draggable Reveal window body */}
            <div
              onPointerDown={(e) => beginRevealWindowDrag(e, "reveal-move")}
              onPointerMove={handlePointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              style={{
                left: `${doc.reveal.start * 100}%`,
                width: `${Math.max(0, doc.reveal.end - doc.reveal.start) * 100}%`,
              }}
              className="absolute top-0.5 bottom-0.5 z-10 cursor-grab rounded-sm border border-sky-500/50 bg-sky-500/20 active:cursor-grabbing dark:border-sky-400/50 dark:bg-sky-400/25"
              title={`Drag to translate reveal window (${revealStartPct}%–${revealEndPct}%)`}
            />

            {/* Reveal start handle */}
            <div
              role="slider"
              tabIndex={0}
              aria-label="Reveal start position"
              aria-valuemin={0}
              aria-valuemax={Math.round((doc.reveal.end - HOVER_CARD_LIMITS.revealMinSpan) * 100)}
              aria-valuenow={revealStartPct}
              aria-valuetext={`${revealStartPct}%`}
              onPointerDown={(e) => beginRevealWindowDrag(e, "reveal-start")}
              onPointerMove={handlePointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onKeyDown={handleRevealStartKeyDown}
              style={{ left: `${doc.reveal.start * 100}%` }}
              className="absolute top-1/2 z-20 flex h-5 w-2.5 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize items-center justify-center rounded-sm border border-sky-600 bg-white shadow-xs focus-visible:outline-2 focus-visible:outline-sky-500 dark:border-sky-400 dark:bg-zinc-900"
              title={`Drag reveal start (${revealStartPct}%)`}
            >
              <span className="h-2.5 w-0.5 rounded-full bg-sky-600 dark:bg-sky-400" />
            </div>

            {/* Reveal end handle */}
            <div
              role="slider"
              tabIndex={0}
              aria-label="Reveal end position"
              aria-valuemin={Math.round((doc.reveal.start + HOVER_CARD_LIMITS.revealMinSpan) * 100)}
              aria-valuemax={100}
              aria-valuenow={revealEndPct}
              aria-valuetext={`${revealEndPct}%`}
              onPointerDown={(e) => beginRevealWindowDrag(e, "reveal-end")}
              onPointerMove={handlePointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onKeyDown={handleRevealEndKeyDown}
              style={{ left: `${doc.reveal.end * 100}%` }}
              className="absolute top-1/2 z-20 flex h-5 w-2.5 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize items-center justify-center rounded-sm border border-sky-600 bg-white shadow-xs focus-visible:outline-2 focus-visible:outline-sky-500 dark:border-sky-400 dark:bg-zinc-900"
              title={`Drag reveal end (${revealEndPct}%)`}
            >
              <span className="h-2.5 w-0.5 rounded-full bg-sky-600 dark:bg-sky-400" />
            </div>
          </div>
        </div>

        <button
          type="button"
          aria-expanded={revealTracksExpanded}
          aria-controls="hover-card-description-tracks"
          onClick={() => setRevealTracksExpanded((expanded) => !expanded)}
          className="rounded px-1.5 py-0.5 text-xs font-medium text-zinc-700 focus-visible:outline-2 focus-visible:outline-pink-500 dark:text-zinc-300"
        >
          <span aria-hidden="true" className="mr-1">{revealTracksExpanded ? "▾" : "▸"}</span>
          Description reveal
        </button>
        <div id="hover-card-description-tracks" hidden={!revealTracksExpanded} className="space-y-1.5">
          {HOVER_MOTION_REVEAL_TRACK_IDS.map((trackId) => {
            const track = doc.reveal.tracks[trackId];
            const meta = HOVER_CARD_TRACK_META[trackId];
            const palette = REVEAL_TRACK_COLORS[trackId];
            const isTrackSelected = selectedTrack === trackId;

            return (
              <div key={trackId} className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onSelectTrack(trackId)}
                  aria-pressed={isTrackSelected}
                  className={`w-24 shrink-0 cursor-pointer rounded-md px-1.5 py-0.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-pink-500 ${
                    isTrackSelected
                      ? "bg-pink-500/10 text-pink-700 dark:bg-pink-500/15 dark:text-pink-300"
                      : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800/70"
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] font-medium">
                    <span>{meta.shortLabel}</span>
                    <span className="font-mono text-[10px] opacity-70">{track.length}</span>
                  </div>
                </button>

                <div
                  ref={(el) => {
                    revealTrackRefs.current[trackId] = el;
                  }}
                  data-timeline-track={trackId}
                  onDoubleClick={(e) => handleTrackDoubleClick(e, trackId)}
                  className={`relative h-6 flex-1 rounded-md border bg-zinc-100/60 dark:bg-zinc-950/90 ${
                    isTrackSelected
                      ? "border-pink-400/60 dark:border-pink-500/50"
                      : "border-zinc-200/80 dark:border-zinc-800/80"
                  }`}
                  title={`Double-click to insert ${meta.label} keyframe at clicked time`}
                >
                  {/* Active reveal window backdrop */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute top-0 bottom-0 border-x border-zinc-300/70 bg-white/70 dark:border-zinc-700/70 dark:bg-zinc-900/60"
                    style={{
                      left: `${doc.reveal.start * 100}%`,
                      width: `${Math.max(0, doc.reveal.end - doc.reveal.start) * 100}%`,
                    }}
                  />

                  {/* Interval bars */}
                  {track.slice(0, -1).map((kf, idx) => {
                    const next = track[idx + 1];
                    const gStart = revealRelativeToGlobalTime(doc.reveal, kf.at);
                    const gEnd = revealRelativeToGlobalTime(doc.reveal, next.at);
                    const isSelected =
                      selection?.kind === "interval" &&
                      selection.track === trackId &&
                      selection.startKeyframeId === kf.id;

                    return (
                      <button
                        key={`seg-${kf.id}`}
                        type="button"
                        aria-label={`Edit ${meta.label} interval curve`}
                        data-timeline-interval={`${trackId}:${kf.id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectTrack(trackId);
                          onSelect({ kind: "interval", track: trackId, startKeyframeId: kf.id });
                        }}
                        style={{
                          left: `${gStart * 100}%`,
                          width: `${Math.max(0, gEnd - gStart) * 100}%`,
                        }}
                        className={`absolute top-1 bottom-1 z-10 cursor-pointer rounded-sm transition-colors focus-visible:outline-2 focus-visible:outline-pink-500 ${
                          isSelected ? palette.selectedBar : palette.bar
                        }`}
                        title={`${meta.label} curve: ${formatCurveSummary(kf.curve)}`}
                      />
                    );
                  })}

                  {/* Playhead needle */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute top-0 bottom-0 z-15 w-0.5 -translate-x-1/2 bg-zinc-900/80 dark:bg-white/80"
                    style={{ left: `${playhead * 100}%` }}
                  />

                  {/* Keyframe markers */}
                  {track.map((kf, idx) => {
                    const isEndpoint = idx === 0 || idx === track.length - 1;
                    const globalPos = revealRelativeToGlobalTime(doc.reveal, kf.at);
                    const isSelected =
                      selection?.kind === "keyframe" &&
                      selection.track === trackId &&
                      selection.keyframeId === kf.id;
                    const valLabel =
                      trackId === "revealHeight"
                        ? `${Math.round(kf.value * 100)}%`
                        : trackId === "opacity"
                          ? kf.value.toFixed(2)
                          : `${kf.value}${meta.unit}`;

                    return (
                      <button
                        key={kf.id}
                        type="button"
                        aria-label={`${meta.label} keyframe at ${Math.round(globalPos * 100)}% (${valLabel})`}
                      onClick={() => selectKeyframe(trackId, kf.id)}
                        data-timeline-keyframe={`${trackId}:${kf.id}`}
                        onPointerDown={(e) =>
                          beginKeyframeDrag(e, trackId, kf.id, kf.at, !isEndpoint)
                        }
                        onPointerMove={handlePointerMove}
                        onPointerUp={endDrag}
                        onPointerCancel={endDrag}
                        style={{ left: `${globalPos * 100}%` }}
                        className={`absolute top-1/2 z-20 flex h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-sm border bg-white shadow-xs transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:bg-zinc-900 ${
                          isEndpoint ? "cursor-pointer" : "cursor-ew-resize"
                        } ${
                          isSelected
                            ? `scale-120 ${palette.marker} ring-2 ring-pink-500/40`
                            : `${palette.marker} hover:scale-110`
                        }`}
                        title={`${meta.label}: ${valLabel} at ${Math.round(globalPos * 100)}% (rel ${Math.round(kf.at * 100)}%)`}
                      >
                        <span className={`h-1.5 w-1.5 rotate-45 ${palette.dot}`} />
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Subtle hint footer */}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-zinc-400 dark:text-zinc-500">
        <span>
          Click marker to edit values · Click bar to edit curve · Double-click track to insert keyframe
        </span>
      </div>
    </section>
  );
}
