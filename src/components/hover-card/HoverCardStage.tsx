import { useEffect, useMemo, useRef, type CSSProperties, type RefObject } from "react";
import gsap from "gsap";
import { toHoverMotionConfig, type HoverCardDocument } from "./hoverCard";
import { createHoverMotion, type HoverMotionController } from "./hoverMotion";
import "./hoverCardStage.css";

export interface HoverCardStageProps {
  doc: HoverCardDocument;
  hoverEnabled: boolean;
  showFootprintGuide: boolean;
  progressRef: RefObject<number>;
  controllerRef: RefObject<HoverMotionController | null>;
  onProgressSync: (progress: number) => void;
}

export function HoverCardStage({
  doc,
  hoverEnabled,
  showFootprintGuide,
  progressRef,
  controllerRef,
  onProgressSync,
}: HoverCardStageProps) {
  const cardRef = useRef<HTMLElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const descriptionRef = useRef<HTMLParagraphElement | null>(null);
  const hoverEnabledRef = useRef(hoverEnabled);
  const onProgressSyncRef = useRef(onProgressSync);

  hoverEnabledRef.current = hoverEnabled;
  onProgressSyncRef.current = onProgressSync;

  const motionConfig = useMemo(() => toHoverMotionConfig(doc), [doc]);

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
    const syncPlayhead = () => {
      const current = controller.getProgress();
      if (Math.abs(current - lastReported) > 0.0005) {
        lastReported = current;
        progressRef.current = current;
        onProgressSyncRef.current(current);
      }
    };

    gsap.ticker.add(syncPlayhead);

    return () => {
      gsap.ticker.remove(syncPlayhead);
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

  const anchorStyle = {
    "--hc-start-width": `${doc.growth.start.width}px`,
    "--hc-start-height": `${doc.growth.start.height}px`,
    "--hc-padding": `${doc.style.padding}px`,
    "--hc-radius": `${doc.style.borderRadius}px`,
  } as CSSProperties;

  return (
    <div
      className="studio-stage-grid relative flex min-h-[360px] flex-1 flex-col items-center justify-center overflow-hidden bg-zinc-50/70 px-6 py-10 text-zinc-400 sm:min-h-[420px] dark:bg-zinc-950/60 dark:text-zinc-600"
      data-hover-stage="canvas"
    >
      <div className="pointer-events-none absolute top-3 left-3 flex items-center gap-2 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
        <span className="rounded-md border border-zinc-200/80 bg-white/85 px-2 py-0.5 font-mono backdrop-blur-xs dark:border-zinc-800 dark:bg-zinc-900/85">
          {hoverEnabled ? "Hover card to play" : "Scrub lock"}
        </span>
      </div>

      <div className="pointer-events-none absolute top-3 right-3 hidden items-center gap-1.5 text-[11px] font-mono text-zinc-500 sm:flex dark:text-zinc-400">
        <span className="rounded-md border border-zinc-200/80 bg-white/85 px-2 py-0.5 backdrop-blur-xs dark:border-zinc-800 dark:bg-zinc-900/85">
          Anchor {doc.growth.start.width}×{doc.growth.start.height}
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
            className="hover-card"
            tabIndex={0}
            aria-label="Hover card preview"
            data-hover-card="stage"
          >
            <img
              ref={imageRef}
              className="hover-card__image"
              src={doc.content.imageSrc}
              alt={doc.content.imageAlt}
            />
            <p ref={descriptionRef} className="hover-card__description">
              {doc.content.description}
            </p>
          </article>
        </div>

        <div
          data-stage-neighbor="bottom"
          className="pointer-events-none select-none font-mono text-[11px] text-zinc-500 dark:text-zinc-400"
        >
          End {doc.growth.end.width}×{doc.growth.end.height}
        </div>
      </div>
    </div>
  );
}
