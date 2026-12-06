import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_HOVER_CARD_DOCUMENT,
  HOVER_CARD_TRACK_META,
  deleteGrowthKeyframe,
  deleteRevealKeyframe,
  globalTimeToRevealRelative,
  insertGrowthKeyframeAt,
  insertRevealKeyframeAt,
  moveGrowthKeyframe,
  moveRevealKeyframe,
  normalizeHoverCardDocument,
  updateGrowthKeyframeValue,
  updateIntervalCurve,
  updateRevealKeyframeValue,
  updateRevealWindow,
  upsertGrowthKeyframeAt,
  upsertRevealKeyframeAt,
  type HoverCardDocument,
  type HoverCardRevealTrackId,
  type HoverCardSize,
  type HoverCardTrackId,
} from "./hoverCard";
import {
  commitDiscreteChange,
  commitGesture,
  createHoverCardHistory,
  getActiveDocument,
  previewGesture,
  reconcileSelection,
  redoHistory,
  undoHistory,
  type HoverCardHistoryState,
  type HoverCardSelection,
} from "./hoverCardHistory";
import type { HoverCardExportFormat } from "./hoverExport";
import { HoverCardInspector } from "./HoverCardInspector";
import { HoverCardStage } from "./HoverCardStage";
import {
  clearHoverCardDocument,
  loadHoverCardDocument,
  saveHoverCardDocument,
} from "./hoverCardStorage";
import { HoverCardTimeline } from "./HoverCardTimeline";
import type { HoverMotionController, HoverMotionCurve } from "./hoverMotion";

const HoverCardExportPanel = lazy(() =>
  import("./HoverCardExportPanel").then(({ HoverCardExportPanel }) => ({ default: HoverCardExportPanel })),
);

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function findIntervalForTrack(
  doc: HoverCardDocument,
  track: HoverCardTrackId,
  playhead: number,
): HoverCardSelection {
  if (track === "growth") {
    let segIdx = 0;
    for (let i = 0; i < doc.growth.length - 1; i++) {
      if (playhead >= doc.growth[i].at && playhead <= doc.growth[i + 1].at) {
        segIdx = i;
        break;
      }
    }
    return {
      kind: "interval",
      track: "growth",
      startKeyframeId: doc.growth[segIdx]?.id ?? doc.growth[0].id,
    };
  }
  const frames = doc.reveal.tracks[track];
  const relAt = globalTimeToRevealRelative(doc.reveal, playhead);
  let segIdx = 0;
  for (let i = 0; i < frames.length - 1; i++) {
    if (relAt >= frames[i].at && relAt <= frames[i + 1].at) {
      segIdx = i;
      break;
    }
  }
  return {
    kind: "interval",
    track,
    startKeyframeId: frames[segIdx]?.id ?? frames[0].id,
  };
}

export function HoverCardStudio() {
  const [history, setHistory] = useState<HoverCardHistoryState>(() =>
    createHoverCardHistory(loadHoverCardDocument()),
  );
  const [panelView, setPanelView] = useState<"stage" | "export">("stage");
  const [exportFormat, setExportFormat] = useState<HoverCardExportFormat>("gsap");
  const [playhead, setPlayhead] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [hoverEnabled, setHoverEnabled] = useState(true);
  const [showFootprintGuide, setShowFootprintGuide] = useState(true);
  const [selectedTrack, setSelectedTrack] = useState<HoverCardTrackId>("growth");
  const [selection, setSelection] = useState<HoverCardSelection>(() => ({
    kind: "interval",
    track: "growth",
    startKeyframeId: "g-start",
  }));
  const [quickCopied, setQuickCopied] = useState(false);
  const [liveStatus, setLiveStatus] = useState("");

  const progressRef = useRef(0);
  const controllerRef = useRef<HoverMotionController | null>(null);
  const gestureBaseRef = useRef<HoverCardDocument | null>(null);

  const doc = getActiveDocument(history);
  const effectiveSelection = useMemo(
    () => reconcileSelection(doc, selection),
    [doc, selection],
  );

  // Persist committed document state
  useEffect(() => {
    saveHoverCardDocument(history.present);
  }, [history.present]);

  const handleScrub = useCallback((nextProgress: number) => {
    const clamped = Math.min(1, Math.max(0, nextProgress));
    progressRef.current = clamped;
    setPlayhead(clamped);
    controllerRef.current?.seekProgress(clamped);
  }, []);

  const handlePlay = useCallback(() => {
    const controller = controllerRef.current;
    if (!controller) return;
    if (controller.getProgress() >= 0.999) {
      handleScrub(0);
    }
    controller.play();
    setIsPlaying(true);
  }, [handleScrub]);

  const handleReverse = useCallback(() => {
    const controller = controllerRef.current;
    if (!controller) return;
    if (controller.getProgress() <= 0.001) {
      handleScrub(1);
    }
    controller.reverse();
    setIsPlaying(true);
  }, [handleScrub]);

  const handlePause = useCallback(() => {
    controllerRef.current?.pause();
    setIsPlaying(false);
  }, []);

  const handleTogglePlayPause = useCallback(() => {
    const controller = controllerRef.current;
    if (!controller) return;
    if (controller.timeline.isActive()) {
      controller.pause();
      setIsPlaying(false);
      setLiveStatus("Paused hover animation");
      return;
    }
    if (controller.getProgress() >= 0.999) {
      handleScrub(0);
      controller.play();
      setIsPlaying(true);
      setLiveStatus("Replaying hover animation");
      return;
    }
    controller.play();
    setIsPlaying(true);
    setLiveStatus("Playing hover animation");
  }, [handleScrub]);

  const handleSelectTrack = useCallback(
    (track: HoverCardTrackId) => {
      setSelectedTrack(track);
      setSelection((prev) =>
        prev && prev.track === track
          ? prev
          : findIntervalForTrack(doc, track, progressRef.current),
      );
    },
    [doc],
  );

  const handleResetPlayhead = useCallback(() => {
    handleScrub(0);
  }, [handleScrub]);

  const handleUndo = useCallback(() => {
    setHistory((prev) => {
      if (prev.past.length === 0) return prev;
      setLiveStatus("Undid last change");
      return undoHistory(prev);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setHistory((prev) => {
      if (prev.future.length === 0) return prev;
      setLiveStatus("Redid change");
      return redoHistory(prev);
    });
  }, []);

  const handleUpdateDiscrete = useCallback(
    (updater: (prev: HoverCardDocument) => HoverCardDocument) => {
      setHistory((prev) => commitDiscreteChange(prev, updater(prev.present)));
    },
    [],
  );

  const handleResetDocument = useCallback(() => {
    clearHoverCardDocument();
    const defaults = normalizeHoverCardDocument(DEFAULT_HOVER_CARD_DOCUMENT);
    setHistory((prev) => commitDiscreteChange(prev, defaults));
    setSelectedTrack("growth");
    setSelection({ kind: "interval", track: "growth", startKeyframeId: defaults.growth[0].id });
    setLiveStatus("Reset hover card to defaults");
  }, []);

  // Stage direct manipulation handlers (gesture-grouped undo)
  const handleResizePreview = useCallback(
    (baseDoc: HoverCardDocument, at: number, size: HoverCardSize) => {
      const result = upsertGrowthKeyframeAt(baseDoc, at, size);
      setHistory((prev) => previewGesture(prev, result.doc));
      setSelectedTrack("growth");
      setSelection({ kind: "keyframe", track: "growth", keyframeId: result.keyframeId });
    },
    [],
  );

  const handleOffsetYPreview = useCallback(
    (baseDoc: HoverCardDocument, at: number, offsetY: number) => {
      const result = upsertRevealKeyframeAt(baseDoc, "offsetY", at, offsetY);
      setHistory((prev) => previewGesture(prev, result.doc));
      setSelectedTrack("offsetY");
      setSelection({ kind: "keyframe", track: "offsetY", keyframeId: result.keyframeId });
    },
    [],
  );

  const handleGestureCommit = useCallback(() => {
    gestureBaseRef.current = null;
    setHistory((prev) => commitGesture(prev));
  }, []);

  // Timeline keyframe & reveal window handlers
  const handleAddKeyframeAtPlayhead = useCallback(() => {
    const at = progressRef.current;
    setHistory((prev) => {
      const result =
        selectedTrack === "growth"
          ? insertGrowthKeyframeAt(prev.present, at)
          : insertRevealKeyframeAt(prev.present, selectedTrack, at, { isRelative: false });
      setSelection({ kind: "keyframe", track: selectedTrack, keyframeId: result.keyframeId });
      setLiveStatus(
        result.inserted
          ? `Added ${HOVER_CARD_TRACK_META[selectedTrack].label} keyframe`
          : `Selected existing ${HOVER_CARD_TRACK_META[selectedTrack].label} keyframe`,
      );
      return result.inserted ? commitDiscreteChange(prev, result.doc) : prev;
    });
  }, [selectedTrack]);

  const handleDoubleClickTrack = useCallback(
    (track: HoverCardTrackId, globalTime: number) => {
      setSelectedTrack(track);
      handleScrub(globalTime);
      setHistory((prev) => {
        const result =
          track === "growth"
            ? insertGrowthKeyframeAt(prev.present, globalTime)
            : insertRevealKeyframeAt(prev.present, track, globalTime, { isRelative: false });
        setSelection({ kind: "keyframe", track, keyframeId: result.keyframeId });
        setLiveStatus(
          result.inserted
            ? `Inserted ${HOVER_CARD_TRACK_META[track].label} keyframe at ${Math.round(globalTime * 100)}%`
            : `Selected ${HOVER_CARD_TRACK_META[track].label} keyframe`,
        );
        return result.inserted ? commitDiscreteChange(prev, result.doc) : prev;
      });
    },
    [handleScrub],
  );

  const handleMoveKeyframePreview = useCallback(
    (
      baseDoc: HoverCardDocument,
      track: HoverCardTrackId,
      keyframeId: string,
      nextAt: number,
    ) => {
      const nextDoc =
        track === "growth"
          ? moveGrowthKeyframe(baseDoc, keyframeId, nextAt)
          : moveRevealKeyframe(baseDoc, track, keyframeId, nextAt);
      setHistory((prev) => previewGesture(prev, nextDoc));
    },
    [],
  );

  const handleMoveKeyframeCommit = useCallback(
    (track: HoverCardTrackId, keyframeId: string, nextAt: number) => {
      setHistory((prev) => {
        const nextDoc =
          track === "growth"
            ? moveGrowthKeyframe(prev.present, keyframeId, nextAt)
            : moveRevealKeyframe(prev.present, track, keyframeId, nextAt);
        return commitDiscreteChange(prev, nextDoc);
      });
    },
    [],
  );

  const handleRevealWindowPreview = useCallback(
    (baseDoc: HoverCardDocument, start: number, end: number) => {
      setHistory((prev) => previewGesture(prev, updateRevealWindow(baseDoc, start, end)));
    },
    [],
  );

  const handleRevealWindowCommit = useCallback((start: number, end: number) => {
    setHistory((prev) => commitDiscreteChange(prev, updateRevealWindow(prev.present, start, end)));
  }, []);

  // Inspector curve & value handlers
  const handlePreviewCurve = useCallback(
    (track: HoverCardTrackId, startKeyframeId: string, curve: HoverMotionCurve) => {
      setHistory((prev) => {
        const base = gestureBaseRef.current ?? prev.present;
        gestureBaseRef.current = base;
        return previewGesture(prev, updateIntervalCurve(base, track, startKeyframeId, curve));
      });
    },
    [],
  );

  const handleCommitCurve = useCallback(
    (track: HoverCardTrackId, startKeyframeId: string, curve: HoverMotionCurve) => {
      setHistory((prev) => {
        const base = gestureBaseRef.current ?? prev.present;
        gestureBaseRef.current = null;
        return commitGesture(prev, updateIntervalCurve(base, track, startKeyframeId, curve));
      });
    },
    [],
  );

  const handleAutoKeyGrowth = useCallback((patch: Partial<HoverCardSize>) => {
    const at = progressRef.current;
    setHistory((prev) => {
      const result = upsertGrowthKeyframeAt(prev.present, at, patch);
      setSelectedTrack("growth");
      setSelection({ kind: "keyframe", track: "growth", keyframeId: result.keyframeId });
      return commitDiscreteChange(prev, result.doc);
    });
  }, []);

  const handleAutoKeyReveal = useCallback((track: HoverCardRevealTrackId, value: number) => {
    const at = progressRef.current;
    setHistory((prev) => {
      const result = upsertRevealKeyframeAt(prev.present, track, at, value);
      setSelectedTrack(track);
      setSelection({ kind: "keyframe", track, keyframeId: result.keyframeId });
      return commitDiscreteChange(prev, result.doc);
    });
  }, []);

  const handleUpdateGrowthKeyframe = useCallback(
    (keyframeId: string, patch: Partial<HoverCardSize>) => {
      setHistory((prev) =>
        commitDiscreteChange(prev, updateGrowthKeyframeValue(prev.present, keyframeId, patch)),
      );
    },
    [],
  );

  const handleUpdateRevealKeyframe = useCallback(
    (track: HoverCardRevealTrackId, keyframeId: string, value: number) => {
      setHistory((prev) =>
        commitDiscreteChange(
          prev,
          updateRevealKeyframeValue(prev.present, track, keyframeId, value),
        ),
      );
    },
    [],
  );

  const handleDeleteKeyframe = useCallback(
    (track: HoverCardTrackId, keyframeId: string) => {
      const frames = track === "growth" ? doc.growth : doc.reveal.tracks[track];
      const index = frames.findIndex(({ id }) => id === keyframeId);
      if (index <= 0 || index === frames.length - 1) return;
      const fallbackStartId = frames[index - 1]?.id ?? frames[0].id;
      setHistory((prev) => {
        const nextDoc =
          track === "growth"
            ? deleteGrowthKeyframe(prev.present, keyframeId)
            : deleteRevealKeyframe(prev.present, track, keyframeId);
        return commitDiscreteChange(prev, nextDoc);
      });
      setSelectedTrack(track);
      setSelection({ kind: "interval", track, startKeyframeId: fallbackStartId });
      setLiveStatus(`Deleted ${HOVER_CARD_TRACK_META[track].label} keyframe`);
    },
    [doc],
  );

  // Global keyboard shortcuts: Space (play/pause/replay), Undo (Ctrl/Cmd+Z), Redo (Ctrl/Cmd+Shift+Z / Ctrl+Y), Delete selected interior keyframe
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isEditableElement(event.target)) return;

      const isMod = event.ctrlKey || event.metaKey;
      if (
        panelView === "stage" &&
        !isMod &&
        !event.altKey &&
        (event.code === "Space" || event.key === " ")
      ) {
        event.preventDefault();
        if (!event.repeat) {
          handleTogglePlayPause();
        }
        return;
      }
      if (isMod && event.key.toLowerCase() === "z" && !event.shiftKey) {
        event.preventDefault();
        handleUndo();
        return;
      }
      if (
        (isMod && event.key.toLowerCase() === "z" && event.shiftKey) ||
        (event.ctrlKey && event.key.toLowerCase() === "y")
      ) {
        event.preventDefault();
        handleRedo();
        return;
      }
      if (
        (event.key === "Delete" || event.key === "Backspace") &&
        effectiveSelection?.kind === "keyframe"
      ) {
        event.preventDefault();
        handleDeleteKeyframe(effectiveSelection.track, effectiveSelection.keyframeId);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    effectiveSelection,
    handleDeleteKeyframe,
    handleRedo,
    handleTogglePlayPause,
    handleUndo,
    panelView,
  ]);

  const handleQuickCopyMotion = useCallback(async () => {
    const [{ exportHoverCard }, { copyTextToClipboard }] = await Promise.all([
      import("./hoverExport"),
      import("./HoverCardExportPanel"),
    ]);
    const { motionFile } = exportHoverCard(doc, exportFormat);
    const ok = await copyTextToClipboard(motionFile.content);
    if (ok) {
      setQuickCopied(true);
      setLiveStatus(`Copied ${motionFile.filename}`);
      window.setTimeout(() => setQuickCopied(false), 1600);
    } else {
      setLiveStatus(`Could not copy ${motionFile.filename}`);
    }
  }, [doc, exportFormat]);

  return (
    <main className="min-h-0 flex-1 p-3 sm:p-4 lg:overflow-hidden">
      <div className="mx-auto h-full max-w-[1440px] rounded-2xl border border-zinc-200/90 bg-zinc-50/75 p-2.5 shadow-xs sm:p-3 dark:border-zinc-800/90 dark:bg-zinc-900/40">
        <div className="grid h-full grid-cols-1 gap-2.5 sm:gap-3 lg:grid-cols-[minmax(0,1.45fr)_minmax(380px,1fr)]">
          {/* LEFT COLUMN: STAGE + TIMELINE or EXPORT */}
          <section
            aria-labelledby="hover-stage-heading"
            className="flex min-h-[520px] flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900 lg:min-h-0"
          >
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200/80 px-4 py-3 dark:border-zinc-800/80">
              <div className="flex items-center gap-2.5">
                <h1
                  id="hover-stage-heading"
                  className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100"
                >
                  Hover Card
                </h1>
                <span className="rounded-md bg-zinc-100 px-2 py-0.5 font-mono text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                  {doc.durationMs}ms
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handleUndo}
                    disabled={history.past.length === 0}
                    aria-label="Undo"
                    title="Undo (Ctrl+Z)"
                    className="inline-flex cursor-pointer items-center rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    Undo
                  </button>
                  <button
                    type="button"
                    onClick={handleRedo}
                    disabled={history.future.length === 0}
                    aria-label="Redo"
                    title="Redo (Ctrl+Shift+Z)"
                    className="inline-flex cursor-pointer items-center rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    Redo
                  </button>
                </div>

                <div
                  className="inline-flex rounded-lg border border-zinc-200 bg-zinc-100/80 p-0.5 dark:border-zinc-800 dark:bg-zinc-950"
                  role="tablist"
                  aria-label="Hover card view"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={panelView === "stage"}
                    onClick={() => setPanelView("stage")}
                    className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${
                      panelView === "stage"
                        ? "bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                        : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                    }`}
                  >
                    Stage
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={panelView === "export"}
                    onClick={() => setPanelView("export")}
                    className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${
                      panelView === "export"
                        ? "bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                        : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                    }`}
                  >
                    Export
                  </button>
                </div>

                {panelView === "stage" ? (
                  <button
                    type="button"
                    aria-pressed={showFootprintGuide}
                    onClick={() => setShowFootprintGuide((v) => !v)}
                    className={`inline-flex cursor-pointer items-center rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${
                      showFootprintGuide
                        ? "border-zinc-300 bg-zinc-100 text-zinc-900 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100"
                        : "border-zinc-200 bg-white text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400"
                    }`}
                  >
                    Anchor guide
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={handleQuickCopyMotion}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-pink-600 px-3 py-1.5 text-xs font-medium text-white transition-colors duration-150 hover:bg-pink-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:bg-pink-500 dark:text-zinc-950 dark:hover:bg-pink-400"
                >
                  {quickCopied ? "Copied motion" : "Copy motion"}
                </button>
              </div>
            </header>

            {panelView === "stage" ? (
              <>
                <HoverCardStage
                  doc={doc}
                  playhead={playhead}
                  hoverEnabled={hoverEnabled}
                  showFootprintGuide={showFootprintGuide}
                  progressRef={progressRef}
                  controllerRef={controllerRef}
                  onProgressSync={setPlayhead}
                  onPlayingChange={setIsPlaying}
                  onSelectTrack={handleSelectTrack}
                  onResizePreview={handleResizePreview}
                  onOffsetYPreview={handleOffsetYPreview}
                  onGestureCommit={handleGestureCommit}
                />
                <HoverCardTimeline
                  doc={doc}
                  playhead={playhead}
                  isPlaying={isPlaying}
                  hoverEnabled={hoverEnabled}
                  selectedTrack={selectedTrack}
                  selection={effectiveSelection}
                  onSelectTrack={handleSelectTrack}
                  onSelect={setSelection}
                  onScrub={handleScrub}
                  onPlay={handlePlay}
                  onReverse={handleReverse}
                  onPause={handlePause}
                  onTogglePlayPause={handleTogglePlayPause}
                  onResetPlayhead={handleResetPlayhead}
                  onToggleHover={() => setHoverEnabled((prev) => !prev)}
                  onAddKeyframeAtPlayhead={handleAddKeyframeAtPlayhead}
                  onDoubleClickTrack={handleDoubleClickTrack}
                  onDeleteKeyframe={handleDeleteKeyframe}
                  onMoveKeyframePreview={handleMoveKeyframePreview}
                  onRevealWindowPreview={handleRevealWindowPreview}
                  onRevealWindowCommit={handleRevealWindowCommit}
                  onGestureCommit={handleGestureCommit}
                />
              </>
            ) : (
              <Suspense fallback={<p role="status" className="p-4 text-xs">Loading export…</p>}>
                <HoverCardExportPanel
                  doc={doc}
                  format={exportFormat}
                  onFormatChange={setExportFormat}
                  onStatus={setLiveStatus}
                />
              </Suspense>
            )}
          </section>

          {/* RIGHT COLUMN: INSPECTOR */}
          <HoverCardInspector
            doc={doc}
            playhead={playhead}
            selectedTrack={selectedTrack}
            selection={effectiveSelection}
            onSelectTrack={handleSelectTrack}
            onSelect={setSelection}
            onAddKeyframeAtPlayhead={handleAddKeyframeAtPlayhead}
            onUpdateDiscrete={handleUpdateDiscrete}
            onPreviewCurve={handlePreviewCurve}
            onCommitCurve={handleCommitCurve}
            onAutoKeyGrowth={handleAutoKeyGrowth}
            onAutoKeyReveal={handleAutoKeyReveal}
            onUpdateGrowthKeyframe={handleUpdateGrowthKeyframe}
            onUpdateRevealKeyframe={handleUpdateRevealKeyframe}
            onMoveKeyframeCommit={handleMoveKeyframeCommit}
            onDeleteKeyframe={handleDeleteKeyframe}
            onReset={handleResetDocument}
          />
        </div>
      </div>

      <div className="sr-only" role="status" aria-live="polite">
        {liveStatus}
      </div>
    </main>
  );
}

export default HoverCardStudio;
