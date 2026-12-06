import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import gsap from "gsap";
import {
  HOVER_CARD_LIMITS,
  clampNumber,
  toHoverMotionConfig,
  type HoverCardDocument,
  type HoverCardSize,
} from "./hoverCard";
import {
  createHoverMotion,
  sampleHoverMotion,
  type HoverMotionController,
} from "./hoverMotion";
import "./hoverCardStage.css";

export interface HoverCardStageProps {
  doc: HoverCardDocument;
  playhead: number;
  hoverEnabled: boolean;
  showFootprintGuide: boolean;
  progressRef: RefObject<number>;
  controllerRef: RefObject<HoverMotionController | null>;
  onProgressSync: (progress: number) => void;
  onPlayingChange?: (playing: boolean) => void;
  onSelectTrack?: (track: "growth" | "offsetY") => void;
  onResizePreview: (baseDoc: HoverCardDocument, at: number, size: HoverCardSize) => void;
  onOffsetYPreview: (baseDoc: HoverCardDocument, at: number, offsetY: number) => void;
  onGestureCommit: () => void;
}

type StageDragState =
  | {
      kind: "resize";
      axis: "width" | "height" | "both";
      pointerId: number;
      startX: number;
      startY: number;
      initialWidth: number;
      initialHeight: number;
      at: number;
      baseDoc: HoverCardDocument;
    }
  | {
      kind: "offsetY";
      pointerId: number;
      startY: number;
      initialOffsetY: number;
      at: number;
      baseDoc: HoverCardDocument;
    };

export function HoverCardStage({
  doc,
  playhead,
  hoverEnabled,
  showFootprintGuide,
  progressRef,
  controllerRef,
  onProgressSync,
  onPlayingChange,
  onSelectTrack,
  onResizePreview,
  onOffsetYPreview,
  onGestureCommit,
}: HoverCardStageProps) {
  const cardRef = useRef<HTMLElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const descriptionRef = useRef<HTMLParagraphElement | null>(null);
  const hoverEnabledRef = useRef(hoverEnabled);
  const onProgressSyncRef = useRef(onProgressSync);
  const onPlayingChangeRef = useRef(onPlayingChange);
  const dragRef = useRef<StageDragState | null>(null);
  const [activeDrag, setActiveDrag] = useState<string | null>(null);

  hoverEnabledRef.current = hoverEnabled;
  onProgressSyncRef.current = onProgressSync;
  onPlayingChangeRef.current = onPlayingChange;

  const motionConfig = useMemo(() => toHoverMotionConfig(doc), [doc]);
  const currentSample = useMemo(
    () => sampleHoverMotion(motionConfig, playhead),
    [motionConfig, playhead],
  );

  useEffect(() => {
    const card = cardRef.current;
    const image = imageRef.current;
    const description = descriptionRef.current;
    if (!card || !image || !description) return;

    const controller = createHoverMotion(
      { card, image, description },
      motionConfig,
      {
        attachHover: hoverEnabledRef.current,
        initialProgress: progressRef.current,
      },
    );

    controllerRef.current = controller;

    let lastReported = progressRef.current;
    let lastPlaying = controller.timeline.isActive();
    onPlayingChangeRef.current?.(lastPlaying);
    const syncPlayhead = () => {
      const current = controller.getProgress();
      if (Math.abs(current - lastReported) > 0.0005) {
        lastReported = current;
        progressRef.current = current;
        onProgressSyncRef.current(current);
      }
      const playing = controller.timeline.isActive();
      if (playing !== lastPlaying) {
        lastPlaying = playing;
        onPlayingChangeRef.current?.(playing);
      }
    };

    gsap.ticker.add(syncPlayhead);

    return () => {
      gsap.ticker.remove(syncPlayhead);
      onPlayingChangeRef.current?.(false);
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
      controller.dispose();
    };
  }, [
    motionConfig,
    doc.content.description,
    doc.style.padding,
    doc.style.borderRadius,
    controllerRef,
    progressRef,
  ]);

  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller) return;
    if (hoverEnabled) {
      controller.attachHover();
    } else {
      controller.detachHover();
    }
  }, [hoverEnabled, controllerRef]);

  const startSize = doc.growth[0] ?? { width: 220, height: 220 };
  const endSize = doc.growth[doc.growth.length - 1] ?? { width: 360, height: 340 };

  const anchorStyle = {
    "--hc-start-width": `${startSize.width}px`,
    "--hc-start-height": `${startSize.height}px`,
    "--hc-padding": `${doc.style.padding}px`,
    "--hc-radius": `${doc.style.borderRadius}px`,
  } as CSSProperties;

  const beginResize = (
    event: ReactPointerEvent<HTMLButtonElement>,
    axis: "width" | "height" | "both",
  ) => {
    if (hoverEnabled || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const at = progressRef.current;
    const sampled = sampleHoverMotion(motionConfig, at);
    dragRef.current = {
      kind: "resize",
      axis,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      initialWidth: sampled.width,
      initialHeight: sampled.height,
      at,
      baseDoc: doc,
    };
    setActiveDrag(axis);
  };

  const beginDescriptionDrag = (event: ReactPointerEvent<HTMLParagraphElement>) => {
    if (hoverEnabled || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const at = progressRef.current;
    const sampled = sampleHoverMotion(motionConfig, at);
    dragRef.current = {
      kind: "offsetY",
      pointerId: event.pointerId,
      startY: event.clientY,
      initialOffsetY: sampled.offsetY,
      at,
      baseDoc: doc,
    };
    setActiveDrag("offsetY");
  };

  const handleDragMove = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    if (drag.kind === "resize") {
      // Card is centered with translate(-50%, -50%), so dragging an edge moves it symmetrically.
      const dx = (event.clientX - drag.startX) * 2;
      const dy = (event.clientY - drag.startY) * 2;
      const nextWidth =
        drag.axis === "height"
          ? Math.round(drag.initialWidth)
          : Math.round(
              clampNumber(
                drag.initialWidth + dx,
                HOVER_CARD_LIMITS.width.min,
                HOVER_CARD_LIMITS.width.max,
                drag.initialWidth,
              ),
            );
      const nextHeight =
        drag.axis === "width"
          ? Math.round(drag.initialHeight)
          : Math.round(
              clampNumber(
                drag.initialHeight + dy,
                HOVER_CARD_LIMITS.height.min,
                HOVER_CARD_LIMITS.height.max,
                drag.initialHeight,
              ),
            );
      onResizePreview(drag.baseDoc, drag.at, { width: nextWidth, height: nextHeight });
      return;
    }

    const nextOffsetY = Math.round(
      clampNumber(
        drag.initialOffsetY + (event.clientY - drag.startY),
        HOVER_CARD_LIMITS.offsetY.min,
        HOVER_CARD_LIMITS.offsetY.max,
        drag.initialOffsetY,
      ),
    );
    onOffsetYPreview(drag.baseDoc, drag.at, nextOffsetY);
  };

  const endDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragRef.current = null;
    setActiveDrag(null);
    onGestureCommit();
  };

  return (
    <div
      className="studio-stage-grid relative flex min-h-[340px] flex-1 flex-col items-center justify-center overflow-hidden bg-zinc-50/70 px-6 py-10 text-zinc-400 sm:min-h-[380px] dark:bg-zinc-950/60 dark:text-zinc-600"
      data-hover-stage="canvas"
    >
      <div className="pointer-events-none absolute top-3 left-3 flex flex-wrap items-center gap-2 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
        <span className="rounded-md border border-zinc-200/80 bg-white/85 px-2 py-0.5 font-mono backdrop-blur-xs dark:border-zinc-800 dark:bg-zinc-900/85">
          {hoverEnabled ? "Hover card to play" : "Scrub lock · drag handles or text"}
        </span>
        {!hoverEnabled ? (
          <span className="rounded-md border border-pink-500/30 bg-pink-500/10 px-2 py-0.5 font-mono text-pink-700 backdrop-blur-xs dark:text-pink-300">
            {Math.round(currentSample.width)}×{Math.round(currentSample.height)} · y {Math.round(currentSample.offsetY)}px
          </span>
        ) : null}
      </div>

      <div className="pointer-events-none absolute top-3 right-3 hidden items-center gap-1.5 font-mono text-[11px] text-zinc-500 sm:flex dark:text-zinc-400">
        <span className="rounded-md border border-zinc-200/80 bg-white/85 px-2 py-0.5 backdrop-blur-xs dark:border-zinc-800 dark:bg-zinc-900/85">
          Anchor {startSize.width}×{startSize.height}
        </span>
      </div>

      {/* Fixed surrounding layout shell proving zero layout shift on card expansion */}
      <div className="flex flex-col items-center gap-4">
        <div
          data-stage-neighbor="top"
          className="pointer-events-none select-none rounded-full border border-zinc-200/90 bg-white/80 px-2.5 py-0.5 font-mono text-[10px] tracking-wide text-zinc-500 uppercase dark:border-zinc-800 dark:bg-zinc-900/80 dark:text-zinc-400"
        >
          Fixed layout anchor
        </div>

        <div
          className={`hover-card-anchor${showFootprintGuide ? " hover-card-anchor--guide" : ""}`}
          style={anchorStyle}
          data-hover-card-anchor="true"
        >
          <article
            ref={cardRef}
            className={`hover-card${!hoverEnabled ? " hover-card--editable" : ""}`}
            tabIndex={0}
            aria-label="Hover card preview"
            data-hover-card="stage"
            onClick={() => {
              if (!hoverEnabled) onSelectTrack?.("growth");
            }}
          >
            <img
              ref={imageRef}
              className="hover-card__image"
              src={doc.content.imageSrc}
              alt={doc.content.imageAlt}
            />
            <p
              ref={descriptionRef}
              className={`hover-card__description${!hoverEnabled && currentSample.isRevealed ? " cursor-ns-resize select-none" : ""}`}
              data-stage-drag="offsetY"
              title={!hoverEnabled ? "Drag vertically to auto-key description offset Y" : undefined}
              onClick={(event) => {
                if (!hoverEnabled) {
                  event.stopPropagation();
                  onSelectTrack?.("offsetY");
                }
              }}
              onPointerDown={beginDescriptionDrag}
              onPointerMove={handleDragMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            >
              <span className="hover-card__description-inner">{doc.content.description}</span>
            </p>

            {/* Scrub-lock direct stage resize handles */}
            {!hoverEnabled ? (
              <>
                <button
                  type="button"
                  aria-label="Resize card width at playhead"
                  data-stage-resize="width"
                  onPointerDown={(e) => beginResize(e, "width")}
                  onPointerMove={handleDragMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  className={`absolute top-1/2 right-0.5 z-30 h-9 w-2 -translate-y-1/2 cursor-ew-resize rounded-full border border-white/70 bg-pink-500/85 shadow-xs transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-pink-400 ${
                    activeDrag === "width" ? "scale-115 bg-pink-400" : ""
                  }`}
                  title="Drag to auto-key card width at playhead"
                />
                <button
                  type="button"
                  aria-label="Resize card height at playhead"
                  data-stage-resize="height"
                  onPointerDown={(e) => beginResize(e, "height")}
                  onPointerMove={handleDragMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  className={`absolute bottom-0.5 left-1/2 z-30 h-2 w-9 -translate-x-1/2 cursor-ns-resize rounded-full border border-white/70 bg-pink-500/85 shadow-xs transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-pink-400 ${
                    activeDrag === "height" ? "scale-115 bg-pink-400" : ""
                  }`}
                  title="Drag to auto-key card height at playhead"
                />
                <button
                  type="button"
                  aria-label="Resize card width and height at playhead"
                  data-stage-resize="both"
                  onPointerDown={(e) => beginResize(e, "both")}
                  onPointerMove={handleDragMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  className={`absolute right-1 bottom-1 z-30 h-3.5 w-3.5 cursor-nwse-resize rounded-sm border border-white/80 bg-pink-500 shadow-xs transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-pink-400 ${
                    activeDrag === "both" ? "scale-115 bg-pink-400" : ""
                  }`}
                  title="Drag to auto-key card width and height at playhead"
                />
              </>
            ) : null}
          </article>
        </div>

        <div
          data-stage-neighbor="bottom"
          className="pointer-events-none select-none font-mono text-[11px] text-zinc-500 dark:text-zinc-400"
        >
          End {endSize.width}×{endSize.height}
        </div>
      </div>
    </div>
  );
}
