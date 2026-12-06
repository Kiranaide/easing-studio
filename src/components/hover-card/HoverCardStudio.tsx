import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_HOVER_CARD_DOCUMENT,
  normalizeHoverCardDocument,
  type HoverCardDocument,
} from "./hoverCard";
import { exportHoverCard } from "./hoverExport";
import {
  HoverCardExportPanel,
  copyTextToClipboard,
} from "./HoverCardExportPanel";
import { HoverCardInspector } from "./HoverCardInspector";
import { HoverCardStage } from "./HoverCardStage";
import {
  clearHoverCardDocument,
  loadHoverCardDocument,
  saveHoverCardDocument,
} from "./hoverCardStorage";
import { HoverCardTimeline } from "./HoverCardTimeline";
import type { HoverMotionController } from "./hoverMotion";

export function HoverCardStudio() {
  const [doc, setDoc] = useState<HoverCardDocument>(() => loadHoverCardDocument());
  const [panelView, setPanelView] = useState<"stage" | "export">("stage");
  const [playhead, setPlayhead] = useState(0);
  const [hoverEnabled, setHoverEnabled] = useState(true);
  const [showFootprintGuide, setShowFootprintGuide] = useState(true);
  const [quickCopied, setQuickCopied] = useState(false);
  const [liveStatus, setLiveStatus] = useState("");

  const progressRef = useRef(0);
  const controllerRef = useRef<HoverMotionController | null>(null);

  useEffect(() => {
    saveHoverCardDocument(doc);
  }, [doc]);

  const exportBundle = useMemo(() => exportHoverCard(doc), [doc]);

  const updateDoc = useCallback((updater: (prev: HoverCardDocument) => HoverCardDocument) => {
    setDoc((prev) => normalizeHoverCardDocument(updater(prev)));
  }, []);

  const handleResetDocument = useCallback(() => {
    clearHoverCardDocument();
    const defaults = normalizeHoverCardDocument(DEFAULT_HOVER_CARD_DOCUMENT);
    setDoc(defaults);
    setLiveStatus("Reset hover card to defaults");
  }, []);

  const handleScrub = useCallback((nextProgress: number) => {
    const clamped = Math.min(1, Math.max(0, nextProgress));
    progressRef.current = clamped;
    setPlayhead(clamped);
    controllerRef.current?.seekProgress(clamped);
  }, []);

  const handlePlay = useCallback(() => {
    controllerRef.current?.play();
  }, []);

  const handleReverse = useCallback(() => {
    controllerRef.current?.reverse();
  }, []);

  const handlePause = useCallback(() => {
    controllerRef.current?.pause();
  }, []);

  const handleResetPlayhead = useCallback(() => {
    handleScrub(0);
  }, [handleScrub]);

  const handleQuickCopyMotion = useCallback(async () => {
    const ok = await copyTextToClipboard(exportBundle.motionFile.content);
    if (ok) {
      setQuickCopied(true);
      setLiveStatus("Copied hoverCardMotion.ts");
      window.setTimeout(() => setQuickCopied(false), 1600);
    } else {
      setLiveStatus("Could not copy hoverCardMotion.ts");
    }
  }, [exportBundle.motionFile.content]);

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
                  {quickCopied ? "Copied motion TS" : "Copy motion TS"}
                </button>
              </div>
            </header>

            {panelView === "stage" ? (
              <>
                <HoverCardStage
                  doc={doc}
                  hoverEnabled={hoverEnabled}
                  showFootprintGuide={showFootprintGuide}
                  progressRef={progressRef}
                  controllerRef={controllerRef}
                  onProgressSync={setPlayhead}
                />
                <HoverCardTimeline
                  doc={doc}
                  playhead={playhead}
                  hoverEnabled={hoverEnabled}
                  onScrub={handleScrub}
                  onPlay={handlePlay}
                  onReverse={handleReverse}
                  onPause={handlePause}
                  onResetPlayhead={handleResetPlayhead}
                  onToggleHover={() => setHoverEnabled((prev) => !prev)}
                  onChangeCheckpointAt={(at) =>
                    updateDoc((prev) => ({
                      ...prev,
                      growth: { ...prev.growth, checkpoint: { ...prev.growth.checkpoint, at } },
                    }))
                  }
                  onChangeRevealRange={(start, end) =>
                    updateDoc((prev) => ({
                      ...prev,
                      reveal: { ...prev.reveal, start, end },
                    }))
                  }
                />
              </>
            ) : (
              <HoverCardExportPanel bundle={exportBundle} onStatus={setLiveStatus} />
            )}
          </section>

          {/* RIGHT COLUMN: INSPECTOR */}
          <HoverCardInspector
            doc={doc}
            onUpdate={updateDoc}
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
