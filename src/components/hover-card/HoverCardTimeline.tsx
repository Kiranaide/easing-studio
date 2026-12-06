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
  isPlaying: boolean;
  hoverEnabled: boolean;
  selectedTrack: HoverCardTrackId;
  selection: HoverCardSelection;
  onSelectTrack: (track: HoverCardTrackId) => void;
  onSelect: (selection: HoverCardSelection) => void;
  onScrub: (progress: number) => void;
  onPlay: () => void;
  onReverse: () => void;
  onPause: () => void;
  onTogglePlayPause: () => void;
  onResetPlayhead: () => void;
  onToggleHover: () => void;
  onAddKeyframeAtPlayhead: () => void;
  onDoubleClickTrack: (track: HoverCardTrackId, globalTime: number) => void;
  onDeleteKeyframe: (track: HoverCardTrackId, keyframeId: string) => void;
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
      kind: "scrub";
      pointerId: number;
      trackLeft: number;
      trackWidth: number;
    }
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

interface TrackTheme {
  swatch: string;
  labelActive: string;
  countActive: string;
  trackActive: string;
  addBtn: string;
  bar: string;
  selectedBar: string;
  marker: string;
  selectedRing: string;
  dot: string;
}

export const HOVER_TRACK_THEMES: Record<HoverCardTrackId, TrackTheme> = {
  growth: {
    swatch: "bg-pink-500 dark:bg-pink-400",
    labelActive:
      "border-pink-500/35 bg-pink-500/10 text-pink-700 dark:border-pink-400/35 dark:bg-pink-500/15 dark:text-pink-200",
    countActive: "bg-pink-500/15 text-pink-700 dark:bg-pink-400/20 dark:text-pink-200",
    trackActive: "border-pink-400/60 dark:border-pink-500/45",
    addBtn:
      "border-pink-500/40 bg-pink-500/10 text-pink-700 hover:bg-pink-500/20 dark:border-pink-400/40 dark:bg-pink-500/15 dark:text-pink-200 dark:hover:bg-pink-500/25",
    bar: "bg-pink-500/20 hover:bg-pink-500/30 dark:bg-pink-400/20 dark:hover:bg-pink-400/30",
    selectedBar:
      "bg-pink-500/38 ring-1 ring-pink-500 dark:bg-pink-400/32 dark:ring-pink-400",
    marker: "border-pink-600/85 dark:border-pink-400/85",
    selectedRing: "ring-2 ring-pink-500/40 dark:ring-pink-400/45",
    dot: "bg-pink-600 dark:bg-pink-400",
  },
  opacity: {
    swatch: "bg-sky-500 dark:bg-sky-400",
    labelActive:
      "border-sky-500/35 bg-sky-500/10 text-sky-700 dark:border-sky-400/35 dark:bg-sky-500/15 dark:text-sky-200",
    countActive: "bg-sky-500/15 text-sky-700 dark:bg-sky-400/20 dark:text-sky-200",
    trackActive: "border-sky-400/60 dark:border-sky-500/45",
    addBtn:
      "border-sky-500/40 bg-sky-500/10 text-sky-700 hover:bg-sky-500/20 dark:border-sky-400/40 dark:bg-sky-500/15 dark:text-sky-200 dark:hover:bg-sky-500/25",
    bar: "bg-sky-500/20 hover:bg-sky-500/30 dark:bg-sky-400/20 dark:hover:bg-sky-400/30",
    selectedBar:
      "bg-sky-500/38 ring-1 ring-sky-500 dark:bg-sky-400/32 dark:ring-sky-400",
    marker: "border-sky-600/85 dark:border-sky-400/85",
    selectedRing: "ring-2 ring-sky-500/40 dark:ring-sky-400/45",
    dot: "bg-sky-600 dark:bg-sky-400",
  },
  offsetY: {
    swatch: "bg-amber-500 dark:bg-amber-400",
    labelActive:
      "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:border-amber-400/35 dark:bg-amber-500/15 dark:text-amber-200",
    countActive: "bg-amber-500/15 text-amber-800 dark:bg-amber-400/20 dark:text-amber-200",
    trackActive: "border-amber-400/60 dark:border-amber-500/45",
    addBtn:
      "border-amber-500/40 bg-amber-500/10 text-amber-800 hover:bg-amber-500/20 dark:border-amber-400/40 dark:bg-amber-500/15 dark:text-amber-200 dark:hover:bg-amber-500/25",
    bar: "bg-amber-500/20 hover:bg-amber-500/30 dark:bg-amber-400/20 dark:hover:bg-amber-400/30",
    selectedBar:
      "bg-amber-500/38 ring-1 ring-amber-500 dark:bg-amber-400/32 dark:ring-amber-400",
    marker: "border-amber-600/85 dark:border-amber-400/85",
    selectedRing: "ring-2 ring-amber-500/40 dark:ring-amber-400/45",
    dot: "bg-amber-600 dark:bg-amber-400",
  },
  revealHeight: {
    swatch: "bg-emerald-500 dark:bg-emerald-400",
    labelActive:
      "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:border-emerald-400/35 dark:bg-emerald-500/15 dark:text-emerald-200",
    countActive:
      "bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-200",
    trackActive: "border-emerald-400/60 dark:border-emerald-500/45",
    addBtn:
      "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:border-emerald-400/40 dark:bg-emerald-500/15 dark:text-emerald-200 dark:hover:bg-emerald-500/25",
    bar: "bg-emerald-500/20 hover:bg-emerald-500/30 dark:bg-emerald-400/20 dark:hover:bg-emerald-400/30",
    selectedBar:
      "bg-emerald-500/38 ring-1 ring-emerald-500 dark:bg-emerald-400/32 dark:ring-emerald-400",
    marker: "border-emerald-600/85 dark:border-emerald-400/85",
    selectedRing: "ring-2 ring-emerald-500/40 dark:ring-emerald-400/45",
    dot: "bg-emerald-600 dark:bg-emerald-400",
  },
  gap: {
    swatch: "bg-violet-500 dark:bg-violet-400",
    labelActive:
      "border-violet-500/35 bg-violet-500/10 text-violet-700 dark:border-violet-400/35 dark:bg-violet-500/15 dark:text-violet-200",
    countActive:
      "bg-violet-500/15 text-violet-700 dark:bg-violet-400/20 dark:text-violet-200",
    trackActive: "border-violet-400/60 dark:border-violet-500/45",
    addBtn:
      "border-violet-500/40 bg-violet-500/10 text-violet-700 hover:bg-violet-500/20 dark:border-violet-400/40 dark:bg-violet-500/15 dark:text-violet-200 dark:hover:bg-violet-500/25",
    bar: "bg-violet-500/20 hover:bg-violet-500/30 dark:bg-violet-400/20 dark:hover:bg-violet-400/30",
    selectedBar:
      "bg-violet-500/38 ring-1 ring-violet-500 dark:bg-violet-400/32 dark:ring-violet-400",
    marker: "border-violet-600/85 dark:border-violet-400/85",
    selectedRing: "ring-2 ring-violet-500/40 dark:ring-violet-400/45",
    dot: "bg-violet-600 dark:bg-violet-400",
  },
};

const segmentBtn =
  "inline-flex cursor-pointer items-center justify-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-zinc-700 transition-colors duration-150 hover:bg-white hover:text-zinc-950 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-pink-500 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100";

const kbdClass =
  "rounded border border-zinc-200 bg-zinc-100 px-1 py-0.5 font-mono text-[9px] font-medium text-zinc-600 dark:border-zinc-700/80 dark:bg-zinc-800/80 dark:text-zinc-300";

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function round3(value: number): number {
  return +value.toFixed(3);
}

export function HoverCardTimeline({
  doc,
  playhead,
  isPlaying,
  hoverEnabled,
  selectedTrack,
  selection,
  onSelectTrack,
  onSelect,
  onScrub,
  onReverse,
  onTogglePlayPause,
  onResetPlayhead,
  onToggleHover,
  onAddKeyframeAtPlayhead,
  onDoubleClickTrack,
  onDeleteKeyframe,
  onMoveKeyframePreview,
  onRevealWindowPreview,
  onRevealWindowCommit,
  onGestureCommit,
}: HoverCardTimelineProps) {
  const scrubberRef = useRef<HTMLDivElement | null>(null);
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
  const selectedTheme = HOVER_TRACK_THEMES[selectedTrack];
  const isAtEnd = !isPlaying && playhead >= 0.999;

  const beginScrub = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rail = scrubberRef.current;
    if (!rail || event.button !== 0) return;
    event.preventDefault();
    const rect = rail.getBoundingClientRect();
    if (rect.width <= 0) return;

    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      kind: "scrub",
      pointerId: event.pointerId,
      trackLeft: rect.left,
      trackWidth: rect.width,
    };
    onScrub(round3(clamp01((event.clientX - rect.left) / rect.width)));
  };

  const handleScrubKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 0.05 : 0.01;
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      onScrub(round3(clamp01(playhead - step)));
    } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      onScrub(round3(clamp01(playhead + step)));
    } else if (event.key === "Home") {
      event.preventDefault();
      onScrub(0);
    } else if (event.key === "End") {
      event.preventDefault();
      onScrub(1);
    }
  };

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

  const handleKeyframeContextMenu = (
    event: ReactMouseEvent<HTMLButtonElement>,
    track: HoverCardTrackId,
    keyframeId: string,
    isEndpoint: boolean,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isEndpoint) {
      onDeleteKeyframe(track, keyframeId);
    }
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

    if (drag.kind === "scrub") {
      onScrub(round3(clamp01((event.clientX - drag.trackLeft) / drag.trackWidth)));
      return;
    }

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
    const shouldCommit = drag.kind !== "scrub" && drag.moved;
    dragRef.current = null;
    if (shouldCommit) {
      onGestureCommit();
    }
  };

  const handleTrackDoubleClick = (
    event: ReactMouseEvent<HTMLDivElement>,
    track: HoverCardTrackId,
  ) => {
    const rail = track === "growth" ? growthTrackRef.current : revealTrackRefs.current[track];
    if (!rail) return;
    const rect = rail.getBoundingClientRect();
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

  const growthTheme = HOVER_TRACK_THEMES.growth;

  return (
    <section
      aria-label="Motion timeline"
      className="border-t border-zinc-200/80 bg-white px-4 py-3 dark:border-zinc-800/80 dark:bg-zinc-900"
    >
      {/* Toolbar: grouped transport + contextual add keyframe + mode & timecode */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {/* Segmented transport controls */}
          <div
            role="group"
            aria-label="Playback transport"
            className="inline-flex items-center gap-0.5 rounded-lg border border-zinc-200 bg-zinc-100/80 p-0.5 dark:border-zinc-800 dark:bg-zinc-950"
          >
            <button
              type="button"
              onClick={onTogglePlayPause}
              aria-label={isPlaying ? "Pause (Space)" : isAtEnd ? "Replay hover (Space)" : "Play hover (Space)"}
              title={isPlaying ? "Pause (Space)" : isAtEnd ? "Replay from 0% (Space)" : "Play (Space)"}
              className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-pink-500 ${
                isPlaying
                  ? "bg-pink-600 text-white shadow-xs hover:bg-pink-700 dark:bg-pink-500 dark:text-zinc-950 dark:hover:bg-pink-400"
                  : "bg-white text-zinc-900 shadow-xs hover:bg-zinc-50 dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700/80"
              }`}
            >
              {isPlaying ? (
                <svg className="h-3 w-3" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                  <rect x="2" y="1.5" width="3" height="9" rx="0.75" />
                  <rect x="7" y="1.5" width="3" height="9" rx="0.75" />
                </svg>
              ) : (
                <svg className="h-3 w-3" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                  <path d="M2.5 1.8a.6.6 0 0 1 .9-.52l7 4.2a.6.6 0 0 1 0 1.04l-7 4.2a.6.6 0 0 1-.9-.52V1.8Z" />
                </svg>
              )}
              <span>{isPlaying ? "Pause" : isAtEnd ? "Replay" : "Play"}</span>
            </button>

            <button
              type="button"
              onClick={onReverse}
              className={segmentBtn}
              aria-label="Reverse hover"
              title="Play in reverse"
            >
              <svg className="h-3 w-3" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                <path d="M9.5 1.8a.6.6 0 0 0-.9-.52l-7 4.2a.6.6 0 0 0 0 1.04l7 4.2a.6.6 0 0 0 .9-.52V1.8Z" />
              </svg>
              <span>Reverse</span>
            </button>

            <span
              aria-hidden="true"
              className="mx-0.5 h-3.5 w-px bg-zinc-200 dark:bg-zinc-800"
            />

            <button
              type="button"
              onClick={onResetPlayhead}
              className={`${segmentBtn} font-mono text-[11px]`}
              aria-label="Jump to 0%"
              title="Jump to start (0%)"
            >
              0%
            </button>
            <button
              type="button"
              onClick={() => onScrub(1)}
              className={`${segmentBtn} font-mono text-[11px]`}
              aria-label="Jump to 100%"
              title="Jump to end (100%)"
            >
              100%
            </button>
          </div>

          <button
            type="button"
            onClick={onAddKeyframeAtPlayhead}
            data-add-keyframe-track={selectedTrack}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${selectedTheme.addBtn}`}
            title={`Insert ${selectedTrackLabel} keyframe at ${playheadPct}%`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${selectedTheme.swatch}`} aria-hidden="true" />
            <span>+ Add {selectedTrackLabel} key</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-pressed={hoverEnabled}
            onClick={onToggleHover}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${
              hoverEnabled
                ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/15 dark:border-emerald-400/35 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/20"
                : "border-zinc-200 bg-zinc-100/80 text-zinc-700 hover:bg-zinc-200/70 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:bg-zinc-800/80"
            }`}
            title={hoverEnabled ? "Switch to Scrub lock to drag handles on stage" : "Switch to Hover preview"}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                hoverEnabled ? "bg-emerald-500 dark:bg-emerald-400" : "bg-zinc-400 dark:bg-zinc-500"
              }`}
              aria-hidden="true"
            />
            <span>{hoverEnabled ? "Hover preview" : "Scrub lock"}</span>
          </button>

          <output
            aria-label="Playhead time"
            className="min-w-[106px] rounded-lg border border-zinc-200/80 bg-zinc-100/80 px-2.5 py-1 text-right font-mono text-xs tabular-nums text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200"
          >
            {currentMs}ms · {playheadPct}%
          </output>
        </div>
      </div>

      {/* Unified timeline lanes */}
      <div className="space-y-2">
        {/* Row 0: Pixel-aligned Playhead Ruler */}
        <div className="flex items-center gap-3">
          <div className="flex w-28 shrink-0 items-center justify-between px-2 sm:w-32">
            <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
              Playhead
            </span>
          </div>

          <div className="flex-1 px-2.5">
            <div
              ref={scrubberRef}
              role="slider"
              tabIndex={0}
              aria-label="Timeline playhead"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={playheadPct}
              aria-valuetext={`${playheadPct}% (${currentMs}ms of ${doc.durationMs}ms)`}
              onPointerDown={beginScrub}
              onPointerMove={handlePointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onKeyDown={handleScrubKeyDown}
              className="group relative flex h-5 cursor-ew-resize touch-none items-center select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500"
            >
              {/* Ruler track rail */}
              <div className="relative h-1.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-800">
                <div
                  className="absolute top-0 bottom-0 left-0 rounded-full bg-pink-500/80 dark:bg-pink-400/80"
                  style={{ width: `${playhead * 100}%` }}
                />
              </div>

              {/* Scrubber thumb */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-pink-600 shadow-sm transition-transform group-hover:scale-110 dark:border-zinc-900 dark:bg-pink-400"
                style={{ left: `${playhead * 100}%` }}
              />
            </div>

            <div className="mt-0.5 flex justify-between font-mono text-[10px] tabular-nums text-zinc-400 dark:text-zinc-500">
              <span>0ms</span>
              <span>{Math.round(doc.durationMs * 0.5)}ms</span>
              <span>{doc.durationMs}ms</span>
            </div>
          </div>
        </div>

        {/* Row 1: Growth Track */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onSelectTrack("growth")}
            aria-pressed={selectedTrack === "growth"}
            className={`flex h-7 w-28 shrink-0 cursor-pointer items-center justify-between gap-1.5 rounded-lg border px-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-pink-500 sm:w-32 ${
              selectedTrack === "growth"
                ? growthTheme.labelActive
                : "border-transparent text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800/70"
            }`}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <span className={`h-2 w-2 shrink-0 rounded-full ${growthTheme.swatch}`} aria-hidden="true" />
              <span className="truncate text-xs font-medium">Growth</span>
            </span>
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                selectedTrack === "growth"
                  ? growthTheme.countActive
                  : "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400"
              }`}
            >
              {doc.growth.length}
            </span>
          </button>

          <div
            data-timeline-track="growth"
            onDoubleClick={(e) => handleTrackDoubleClick(e, "growth")}
            className={`relative h-7 flex-1 rounded-lg border bg-zinc-100/80 px-2.5 transition-colors dark:bg-zinc-950 ${
              selectedTrack === "growth"
                ? growthTheme.trackActive
                : "border-zinc-200 dark:border-zinc-800"
            }`}
            title="Click keyframe to edit values, click interval to edit curve, double-click to add, right-click keyframe to delete"
          >
            <div ref={growthTrackRef} className="relative h-full w-full">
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
                      isSelected ? growthTheme.selectedBar : growthTheme.bar
                    }`}
                    title={`Curve: ${formatCurveSummary(kf.curve)}`}
                  />
                );
              })}

              {/* Playhead needle */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-0 bottom-0 z-15 w-0.5 -translate-x-1/2 bg-zinc-900/80 dark:bg-white/80"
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
                    onContextMenu={(e) =>
                      handleKeyframeContextMenu(e, "growth", kf.id, isEndpoint)
                    }
                    data-timeline-keyframe={`growth:${kf.id}`}
                    onPointerDown={(e) => beginKeyframeDrag(e, "growth", kf.id, kf.at, !isEndpoint)}
                    onPointerMove={handlePointerMove}
                    onPointerUp={endDrag}
                    onPointerCancel={endDrag}
                    style={{ left: `${kf.at * 100}%` }}
                    className={`absolute top-1/2 z-20 flex h-4 w-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-sm border bg-white shadow-xs transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:bg-zinc-900 ${
                      isEndpoint ? "cursor-pointer" : "cursor-ew-resize"
                    } ${
                      isSelected
                        ? `scale-115 ${growthTheme.marker} ${growthTheme.selectedRing}`
                        : `${growthTheme.marker} hover:scale-110`
                    }`}
                    title={`${kf.width}×${kf.height} at ${Math.round(kf.at * 100)}%${isEndpoint ? " (fixed endpoint)" : " (drag to move · right-click to delete)"}`}
                  >
                    <span className={`h-1.5 w-1.5 rotate-45 ${growthTheme.dot}`} />
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Grouped Description Reveal Section */}
        <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/60 p-2 dark:border-zinc-800/80 dark:bg-zinc-950/45">
          {/* Section header + Reveal Window bar on consistent grid */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-expanded={revealTracksExpanded}
              aria-controls="hover-card-description-tracks"
              onClick={() => setRevealTracksExpanded((expanded) => !expanded)}
              className="flex h-7 w-28 shrink-0 cursor-pointer items-center justify-between gap-1 rounded-lg px-2 text-left text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-200/60 focus-visible:outline-2 focus-visible:outline-pink-500 sm:w-32 dark:text-zinc-200 dark:hover:bg-zinc-800/70"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <svg
                  className={`h-3 w-3 shrink-0 text-zinc-500 transition-transform duration-150 dark:text-zinc-400 ${
                    revealTracksExpanded ? "rotate-90" : ""
                  }`}
                  viewBox="0 0 12 12"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path d="M4.2 2.4a.6.6 0 0 1 .95-.48l4.1 3.1a.6.6 0 0 1 0 .96l-4.1 3.1a.6.6 0 0 1-.95-.48V2.4Z" />
                </svg>
                <span className="truncate">Reveal</span>
              </span>
              <span className="rounded bg-sky-500/12 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-sky-700 dark:bg-sky-400/15 dark:text-sky-300">
                {revealStartPct}–{revealEndPct}%
              </span>
            </button>

            <div className="relative h-7 flex-1 rounded-lg border border-zinc-200/90 bg-zinc-100/80 px-2.5 dark:border-zinc-800 dark:bg-zinc-950">
              <div ref={revealWindowRef} className="relative h-full w-full">
                {/* Playhead needle */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 bottom-0 z-15 w-0.5 -translate-x-1/2 bg-zinc-900/75 dark:bg-white/75"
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
                  className="absolute top-1 bottom-1 z-10 cursor-grab rounded-sm border border-sky-500/50 bg-sky-500/18 transition-colors hover:bg-sky-500/25 active:cursor-grabbing dark:border-sky-400/50 dark:bg-sky-400/20 dark:hover:bg-sky-400/28"
                  title={`Drag to move description reveal window (${revealStartPct}%–${revealEndPct}%)`}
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
                  aria-valuemin={Math.round(
                    (doc.reveal.start + HOVER_CARD_LIMITS.revealMinSpan) * 100,
                  )}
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
          </div>

          {/* 4 Description Reveal sub-tracks */}
          <div
            id="hover-card-description-tracks"
            hidden={!revealTracksExpanded}
            className="mt-1.5 space-y-1.5 border-t border-zinc-200/70 pt-1.5 dark:border-zinc-800/70"
          >
            {HOVER_MOTION_REVEAL_TRACK_IDS.map((trackId) => {
              const track = doc.reveal.tracks[trackId];
              const meta = HOVER_CARD_TRACK_META[trackId];
              const theme = HOVER_TRACK_THEMES[trackId];
              const isTrackSelected = selectedTrack === trackId;

              return (
                <div key={trackId} className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onSelectTrack(trackId)}
                    aria-pressed={isTrackSelected}
                    className={`flex h-7 w-28 shrink-0 cursor-pointer items-center justify-between gap-1.5 rounded-lg border px-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-pink-500 sm:w-32 ${
                      isTrackSelected
                        ? theme.labelActive
                        : "border-transparent text-zinc-600 hover:bg-zinc-200/55 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800/70 dark:hover:text-zinc-200"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${theme.swatch}`}
                        aria-hidden="true"
                      />
                      <span className="truncate text-xs font-medium">{meta.shortLabel}</span>
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                        isTrackSelected
                          ? theme.countActive
                          : "bg-zinc-200/70 text-zinc-500 dark:bg-zinc-800/90 dark:text-zinc-400"
                      }`}
                    >
                      {track.length}
                    </span>
                  </button>

                  <div
                    data-timeline-track={trackId}
                    onDoubleClick={(e) => handleTrackDoubleClick(e, trackId)}
                    className={`relative h-7 flex-1 rounded-lg border bg-white/80 px-2.5 transition-colors dark:bg-zinc-950/90 ${
                      isTrackSelected
                        ? theme.trackActive
                        : "border-zinc-200/80 dark:border-zinc-800/80"
                    }`}
                    title={`Click to edit ${meta.label}, double-click to add keyframe, right-click keyframe to delete`}
                  >
                    <div
                      ref={(el) => {
                        revealTrackRefs.current[trackId] = el;
                      }}
                      className="relative h-full w-full"
                    >
                      {/* Active reveal window backdrop */}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute top-0 bottom-0 border-x border-zinc-300/70 bg-zinc-100/70 dark:border-zinc-700/70 dark:bg-zinc-900/65"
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
                              isSelected ? theme.selectedBar : theme.bar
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
                            onContextMenu={(e) =>
                              handleKeyframeContextMenu(e, trackId, kf.id, isEndpoint)
                            }
                            data-timeline-keyframe={`${trackId}:${kf.id}`}
                            onPointerDown={(e) =>
                              beginKeyframeDrag(e, trackId, kf.id, kf.at, !isEndpoint)
                            }
                            onPointerMove={handlePointerMove}
                            onPointerUp={endDrag}
                            onPointerCancel={endDrag}
                            style={{ left: `${globalPos * 100}%` }}
                            className={`absolute top-1/2 z-20 flex h-4 w-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-sm border bg-white shadow-xs transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:bg-zinc-900 ${
                              isEndpoint ? "cursor-pointer" : "cursor-ew-resize"
                            } ${
                              isSelected
                                ? `scale-115 ${theme.marker} ${theme.selectedRing}`
                                : `${theme.marker} hover:scale-110`
                            }`}
                            title={`${meta.label}: ${valLabel} at ${Math.round(globalPos * 100)}% (rel ${Math.round(kf.at * 100)}%)${isEndpoint ? " (fixed endpoint)" : " · drag to move · right-click to delete"}`}
                          >
                            <span className={`h-1.5 w-1.5 rotate-45 ${theme.dot}`} />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Shortcut hint footer */}
      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-zinc-500 dark:text-zinc-400">
        <span className="inline-flex items-center gap-1">
          <kbd className={kbdClass}>Click</kbd> edit key or curve
        </span>
        <span className="inline-flex items-center gap-1">
          <kbd className={kbdClass}>Double-click</kbd> add key
        </span>
        <span className="inline-flex items-center gap-1">
          <kbd className={kbdClass}>Right-click</kbd> delete key
        </span>
        <span className="inline-flex items-center gap-1">
          <kbd className={kbdClass}>Space</kbd> play / pause
        </span>
      </div>
    </section>
  );
}
