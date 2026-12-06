import { useRef, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { HOVER_CARD_LIMITS, type HoverCardDocument } from "./hoverCard";

export interface HoverCardTimelineProps {
  doc: HoverCardDocument;
  playhead: number;
  hoverEnabled: boolean;
  onScrub: (progress: number) => void;
  onPlay: () => void;
  onReverse: () => void;
  onPause: () => void;
  onResetPlayhead: () => void;
  onToggleHover: () => void;
  onChangeCheckpointAt: (at: number) => void;
  onChangeRevealRange: (start: number, end: number) => void;
}

type DragMode = "checkpoint" | "reveal-start" | "reveal-end" | "reveal-move";

interface DragState {
  mode: DragMode;
  pointerId: number;
  startX: number;
  trackWidth: number;
  initialStart: number;
  initialEnd: number;
  initialAt: number;
}

const controlBtn =
  "inline-flex cursor-pointer items-center justify-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-1 text-xs font-medium text-zinc-700 transition-colors duration-150 hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-100";

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function round3(value: number): number {
  return +value.toFixed(3);
}

export function HoverCardTimeline({
  doc,
  playhead,
  hoverEnabled,
  onScrub,
  onPlay,
  onReverse,
  onPause,
  onResetPlayhead,
  onToggleHover,
  onChangeCheckpointAt,
  onChangeRevealRange,
}: HoverCardTimelineProps) {
  const growthTrackRef = useRef<HTMLDivElement | null>(null);
  const revealTrackRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragState | null>(null);

  const currentMs = Math.round(playhead * doc.durationMs);
  const playheadPct = Math.round(playhead * 100);
  const checkpointPct = Math.round(doc.growth.checkpoint.at * 100);
  const revealStartPct = Math.round(doc.reveal.start * 100);
  const revealEndPct = Math.round(doc.reveal.end * 100);

  const beginDrag = (
    event: ReactPointerEvent<HTMLElement>,
    mode: DragMode,
    trackEl: HTMLDivElement | null,
  ) => {
    if (!trackEl) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = trackEl.getBoundingClientRect();
    if (rect.width <= 0) return;

    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      mode,
      pointerId: event.pointerId,
      startX: event.clientX,
      trackWidth: rect.width,
      initialStart: doc.reveal.start,
      initialEnd: doc.reveal.end,
      initialAt: doc.growth.checkpoint.at,
    };
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const delta = (event.clientX - drag.startX) / drag.trackWidth;
    const minSpan = HOVER_CARD_LIMITS.revealMinSpan;

    if (drag.mode === "checkpoint") {
      const next = round3(
        Math.min(
          HOVER_CARD_LIMITS.checkpointAt.max,
          Math.max(HOVER_CARD_LIMITS.checkpointAt.min, drag.initialAt + delta),
        ),
      );
      onChangeCheckpointAt(next);
      return;
    }

    if (drag.mode === "reveal-start") {
      const maxStart = Math.max(0, drag.initialEnd - minSpan);
      const nextStart = round3(Math.min(maxStart, Math.max(0, drag.initialStart + delta)));
      onChangeRevealRange(nextStart, drag.initialEnd);
      return;
    }

    if (drag.mode === "reveal-end") {
      const minEnd = Math.min(1, drag.initialStart + minSpan);
      const nextEnd = round3(Math.min(1, Math.max(minEnd, drag.initialEnd + delta)));
      onChangeRevealRange(drag.initialStart, nextEnd);
      return;
    }

    if (drag.mode === "reveal-move") {
      const span = drag.initialEnd - drag.initialStart;
      const clampedStart = round3(Math.min(1 - span, Math.max(0, drag.initialStart + delta)));
      const clampedEnd = round3(clampedStart + span);
      onChangeRevealRange(clampedStart, clampedEnd);
    }
  };

  const endDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragRef.current = null;
  };

  const handleTrackClickScrub = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const next = clamp01((event.clientX - rect.left) / rect.width);
    onScrub(round3(next));
  };

  const handleCheckpointKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 0.05 : 0.01;
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      onChangeCheckpointAt(
        round3(Math.max(HOVER_CARD_LIMITS.checkpointAt.min, doc.growth.checkpoint.at - step)),
      );
    } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      onChangeCheckpointAt(
        round3(Math.min(HOVER_CARD_LIMITS.checkpointAt.max, doc.growth.checkpoint.at + step)),
      );
    } else if (event.key === "Home") {
      event.preventDefault();
      onChangeCheckpointAt(HOVER_CARD_LIMITS.checkpointAt.min);
    } else if (event.key === "End") {
      event.preventDefault();
      onChangeCheckpointAt(HOVER_CARD_LIMITS.checkpointAt.max);
    }
  };

  const handleRevealStartKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 0.05 : 0.01;
    const maxStart = Math.max(0, doc.reveal.end - HOVER_CARD_LIMITS.revealMinSpan);
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      onChangeRevealRange(round3(Math.max(0, doc.reveal.start - step)), doc.reveal.end);
    } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      onChangeRevealRange(round3(Math.min(maxStart, doc.reveal.start + step)), doc.reveal.end);
    } else if (event.key === "Home") {
      event.preventDefault();
      onChangeRevealRange(0, doc.reveal.end);
    } else if (event.key === "End") {
      event.preventDefault();
      onChangeRevealRange(round3(maxStart), doc.reveal.end);
    }
  };

  const handleRevealEndKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 0.05 : 0.01;
    const minEnd = Math.min(1, doc.reveal.start + HOVER_CARD_LIMITS.revealMinSpan);
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      onChangeRevealRange(doc.reveal.start, round3(Math.max(minEnd, doc.reveal.end - step)));
    } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      onChangeRevealRange(doc.reveal.start, round3(Math.min(1, doc.reveal.end + step)));
    } else if (event.key === "Home") {
      event.preventDefault();
      onChangeRevealRange(doc.reveal.start, round3(minEnd));
    } else if (event.key === "End") {
      event.preventDefault();
      onChangeRevealRange(doc.reveal.start, 1);
    }
  };

  return (
    <section
      aria-label="Motion timeline"
      className="border-t border-zinc-200/80 bg-white px-4 py-3 dark:border-zinc-800/80 dark:bg-zinc-900"
    >
      {/* Transport + quick jump bar */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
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
            onClick={() => onScrub(doc.growth.checkpoint.at)}
            className={controlBtn}
            aria-label="Jump to midpoint"
          >
            Mid ({checkpointPct}%)
          </button>
          <button
            type="button"
            onClick={() => onScrub(1)}
            className={controlBtn}
            aria-label="Jump to end"
          >
            100%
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
            <span>Hover preview</span>
          </button>

          <output
            aria-label="Playhead time"
            className="min-w-[110px] rounded-md bg-zinc-100 px-2 py-1 text-right font-mono text-xs tabular-nums text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
          >
            {currentMs}ms · {playheadPct}%
          </output>
        </div>
      </div>

      {/* Master scrubbable playhead */}
      <div className="mb-3 flex items-center gap-3">
        <label
          htmlFor="hover-timeline-playhead"
          className="w-20 shrink-0 text-[11px] font-medium text-zinc-500 dark:text-zinc-400"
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

      {/* Independent dual tracks */}
      <div className="space-y-2.5">
        {/* Track 1: Growth */}
        <div className="flex items-center gap-3">
          <div className="w-20 shrink-0">
            <div className="text-xs font-medium text-zinc-800 dark:text-zinc-200">Growth</div>
            <div className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
              Mid {checkpointPct}%
            </div>
          </div>

          <div
            ref={growthTrackRef}
            onPointerDown={handleTrackClickScrub}
            className="relative h-8 flex-1 cursor-crosshair rounded-lg border border-zinc-200 bg-zinc-100/80 dark:border-zinc-800 dark:bg-zinc-950"
          >
            {/* Segment 1: Start -> Checkpoint */}
            <div
              className="pointer-events-none absolute top-1 bottom-1 left-0 rounded-l-md bg-pink-500/20 dark:bg-pink-500/25"
              style={{ width: `${doc.growth.checkpoint.at * 100}%` }}
            />
            {/* Segment 2: Checkpoint -> End */}
            <div
              className="pointer-events-none absolute top-1 right-0 bottom-1 rounded-r-md bg-pink-600/30 dark:bg-pink-400/25"
              style={{ left: `${doc.growth.checkpoint.at * 100}%` }}
            />

            {/* Playhead needle */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 bottom-0 z-10 w-0.5 -translate-x-1/2 bg-zinc-900 dark:bg-white"
              style={{ left: `${playhead * 100}%` }}
            />

            {/* Draggable Checkpoint handle */}
            <div
              role="slider"
              tabIndex={0}
              aria-label="Growth checkpoint position"
              aria-valuemin={Math.round(HOVER_CARD_LIMITS.checkpointAt.min * 100)}
              aria-valuemax={Math.round(HOVER_CARD_LIMITS.checkpointAt.max * 100)}
              aria-valuenow={checkpointPct}
              aria-valuetext={`${checkpointPct}%`}
              onPointerDown={(e) => beginDrag(e, "checkpoint", growthTrackRef.current)}
              onPointerMove={handlePointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onKeyDown={handleCheckpointKeyDown}
              style={{ left: `${doc.growth.checkpoint.at * 100}%` }}
              className="absolute top-1/2 z-20 flex h-6 w-3.5 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize items-center justify-center rounded-sm border border-pink-600 bg-white shadow-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:border-pink-400 dark:bg-zinc-900"
              title={`Drag midpoint (${checkpointPct}%)`}
            >
              <span className="h-3 w-0.5 rounded-full bg-pink-600 dark:bg-pink-400" />
            </div>
          </div>
        </div>

        {/* Track 2: Reveal */}
        <div className="flex items-center gap-3">
          <div className="w-20 shrink-0">
            <div className="text-xs font-medium text-zinc-800 dark:text-zinc-200">Reveal</div>
            <div className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
              {revealStartPct}%–{revealEndPct}%
            </div>
          </div>

          <div
            ref={revealTrackRef}
            onPointerDown={handleTrackClickScrub}
            className="relative h-8 flex-1 cursor-crosshair rounded-lg border border-zinc-200 bg-zinc-100/80 dark:border-zinc-800 dark:bg-zinc-950"
          >
            {/* Playhead needle */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 bottom-0 z-10 w-0.5 -translate-x-1/2 bg-zinc-900 dark:bg-white"
              style={{ left: `${playhead * 100}%` }}
            />

            {/* Draggable Reveal window */}
            <div
              onPointerDown={(e) => beginDrag(e, "reveal-move", revealTrackRef.current)}
              onPointerMove={handlePointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              style={{
                left: `${doc.reveal.start * 100}%`,
                width: `${Math.max(0, doc.reveal.end - doc.reveal.start) * 100}%`,
              }}
              className="absolute top-1 bottom-1 z-10 cursor-grab rounded-md border border-sky-500/50 bg-sky-500/20 active:cursor-grabbing dark:border-sky-400/50 dark:bg-sky-400/25"
              title={`Drag to shift reveal window (${revealStartPct}%–${revealEndPct}%)`}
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
              onPointerDown={(e) => beginDrag(e, "reveal-start", revealTrackRef.current)}
              onPointerMove={handlePointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onKeyDown={handleRevealStartKeyDown}
              style={{ left: `${doc.reveal.start * 100}%` }}
              className="absolute top-1/2 z-20 flex h-6 w-3 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize items-center justify-center rounded-sm border border-sky-600 bg-white shadow-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 dark:border-sky-400 dark:bg-zinc-900"
              title={`Drag reveal start (${revealStartPct}%)`}
            >
              <span className="h-3 w-0.5 rounded-full bg-sky-600 dark:bg-sky-400" />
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
              onPointerDown={(e) => beginDrag(e, "reveal-end", revealTrackRef.current)}
              onPointerMove={handlePointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onKeyDown={handleRevealEndKeyDown}
              style={{ left: `${doc.reveal.end * 100}%` }}
              className="absolute top-1/2 z-20 flex h-6 w-3 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize items-center justify-center rounded-sm border border-sky-600 bg-white shadow-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 dark:border-sky-400 dark:bg-zinc-900"
              title={`Drag reveal end (${revealEndPct}%)`}
            >
              <span className="h-3 w-0.5 rounded-full bg-sky-600 dark:bg-sky-400" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
