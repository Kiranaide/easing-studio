import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

export type TourPlacement = "left" | "right" | "top" | "bottom";

export type TourStep = {
  id: string;
  selector: string;
  title: string;
  description: string;
  preferredPlacement: TourPlacement;
  spotlightRadius?: number;
  spotlightPadding?: number;
};

export const TOUR_STEPS: readonly TourStep[] = [
  {
    id: "shape-curve",
    selector: '[data-tour="graph-canvas"]',
    title: "Shape the curve",
    description:
      "Drag square anchors to move keyframes and round handles to bend velocity. Pulling above 1 or below 0 creates overshoot and anticipation.",
    preferredPlacement: "left",
    spotlightRadius: 12,
    spotlightPadding: 4,
  },
  {
    id: "add-delete-points",
    selector: '[data-tour="graph-canvas"]',
    title: "Add and delete points",
    description:
      "Double-click anywhere on the graph to insert an anchor. Right-click any interior anchor to remove it.",
    preferredPlacement: "left",
    spotlightRadius: 12,
    spotlightPadding: 4,
  },
  {
    id: "presets-saved",
    selector: '[data-tour="graph-library"]',
    title: "Presets and saved curves",
    description:
      "Pick from 12 built-in examples, or switch to Saved to reuse curves stored in your browser.",
    preferredPlacement: "left",
    spotlightRadius: 10,
    spotlightPadding: 4,
  },
  {
    id: "graph-actions",
    selector: '[data-tour="graph-actions"]',
    title: "Save, import, or flip",
    description:
      "Save the current curve, import from CSS, Tailwind, Motion, GSAP, Anime.js, After Effects, or Premiere, or flip ease-in and ease-out.",
    preferredPlacement: "left",
    spotlightRadius: 10,
    spotlightPadding: 6,
  },
  {
    id: "preview-export",
    selector: '[data-tour="demo-panel"]',
    title: "Preview and export",
    description:
      "Watch live motion in Stage, scrub by hand in Scroll, or open Code to copy any of the 9 export formats.",
    preferredPlacement: "right",
    spotlightRadius: 12,
    spotlightPadding: 4,
  },
  {
    id: "tune-properties",
    selector: '[data-tour="props-panel"]',
    title: "Tune properties",
    description:
      "Switch between 12 CSS properties and 5 Text & SVG demos, set duration, and adjust tolerance.",
    preferredPlacement: "left",
    spotlightRadius: 12,
    spotlightPadding: 4,
  },
];

const TOUR_STORAGE_KEY = "easing-studio.tour-seen.v1";
const VIEWPORT_MARGIN = 12;
const POPOVER_GAP = 14;
const DEFAULT_CARD_WIDTH = 320;
const DEFAULT_CARD_HEIGHT = 200;

export function hasSeenTour(): boolean {
  try {
    return window.localStorage.getItem(TOUR_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function markTourSeen(): void {
  try {
    window.localStorage.setItem(TOUR_STORAGE_KEY, "1");
  } catch {
    // Ignore quota/storage errors in private browsing modes.
  }
}

type SpotlightRect = {
  left: number;
  top: number;
  width: number;
  height: number;
  radius: number;
};

type PopoverPos = {
  left: number;
  top: number;
};

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

function computePopoverPosition(
  spotlight: SpotlightRect | null,
  preferred: TourPlacement,
  cardWidth: number,
  cardHeight: number,
  vw: number,
  vh: number,
): PopoverPos {
  const maxLeft = Math.max(VIEWPORT_MARGIN, vw - VIEWPORT_MARGIN - cardWidth);
  const maxTop = Math.max(VIEWPORT_MARGIN, vh - VIEWPORT_MARGIN - cardHeight);

  if (!spotlight) {
    return {
      left: clamp((vw - cardWidth) / 2, VIEWPORT_MARGIN, maxLeft),
      top: clamp((vh - cardHeight) / 2, VIEWPORT_MARGIN, maxTop),
    };
  }

  const spotRight = spotlight.left + spotlight.width;
  const spotBottom = spotlight.top + spotlight.height;
  const spotCenterX = spotlight.left + spotlight.width / 2;
  const spotCenterY = spotlight.top + spotlight.height / 2;

  const isNarrow = vw < 1024;
  const order: TourPlacement[] = isNarrow
    ? ["bottom", "top", "left", "right"]
    : preferred === "right"
      ? ["right", "bottom", "top", "left"]
      : preferred === "left"
        ? ["left", "bottom", "top", "right"]
        : preferred === "top"
          ? ["top", "bottom", "left", "right"]
          : ["bottom", "top", "left", "right"];

  for (const side of order) {
    if (side === "left" && spotlight.left - POPOVER_GAP - cardWidth >= VIEWPORT_MARGIN) {
      return {
        left: spotlight.left - POPOVER_GAP - cardWidth,
        top: clamp(spotCenterY - cardHeight / 2, VIEWPORT_MARGIN, maxTop),
      };
    }
    if (side === "right" && spotRight + POPOVER_GAP + cardWidth <= vw - VIEWPORT_MARGIN) {
      return {
        left: spotRight + POPOVER_GAP,
        top: clamp(spotCenterY - cardHeight / 2, VIEWPORT_MARGIN, maxTop),
      };
    }
    if (side === "bottom" && spotBottom + POPOVER_GAP + cardHeight <= vh - VIEWPORT_MARGIN) {
      return {
        left: clamp(spotCenterX - cardWidth / 2, VIEWPORT_MARGIN, maxLeft),
        top: spotBottom + POPOVER_GAP,
      };
    }
    if (side === "top" && spotlight.top - POPOVER_GAP - cardHeight >= VIEWPORT_MARGIN) {
      return {
        left: clamp(spotCenterX - cardWidth / 2, VIEWPORT_MARGIN, maxLeft),
        top: spotlight.top - POPOVER_GAP - cardHeight,
      };
    }
  }

  // Fallback when the highlighted target fills most of the viewport: anchor cleanly near the bottom.
  return {
    left: clamp(spotCenterX - cardWidth / 2, VIEWPORT_MARGIN, maxLeft),
    top: maxTop,
  };
}

function CloseIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="m4.25 4.25 7.5 7.5m0-7.5-7.5 7.5"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
      />
    </svg>
  );
}

function ArrowLeftIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M10.25 3.75 6 8l4.25 4.25"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ArrowRightIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M5.75 3.75 10 8l-4.25 4.25"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M3.5 8.5 6.5 11.5 12.5 4.75"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

type GraphTourProps = {
  open: boolean;
  onClose: () => void;
};

export function GraphTour({ open, onClose }: GraphTourProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [motionReady, setMotionReady] = useState(false);
  const [spotlight, setSpotlight] = useState<SpotlightRect | null>(null);
  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== "undefined" ? window.innerWidth : 1280,
    height: typeof window !== "undefined" ? window.innerHeight : 800,
  }));
  const [cardSize, setCardSize] = useState({ width: DEFAULT_CARD_WIDTH, height: DEFAULT_CARD_HEIGHT });

  const popoverRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const rawId = useId();
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const maskId = `tour-mask-${safeId}`;
  const titleId = `tour-title-${safeId}`;
  const descId = `tour-desc-${safeId}`;

  const step = TOUR_STEPS[stepIndex] ?? TOUR_STEPS[0];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === TOUR_STEPS.length - 1;

  const handleDismiss = useCallback(() => {
    markTourSeen();
    onClose();
  }, [onClose]);

  const goToStep = useCallback((nextIndex: number) => {
    setStepIndex((prev) => {
      const clamped = clamp(nextIndex, 0, TOUR_STEPS.length - 1);
      if (clamped !== prev) setDirection(clamped > prev ? 1 : -1);
      return clamped;
    });
  }, []);

  const handleNext = useCallback(() => {
    if (stepIndex >= TOUR_STEPS.length - 1) {
      handleDismiss();
    } else {
      goToStep(stepIndex + 1);
    }
  }, [stepIndex, handleDismiss, goToStep]);

  const handleBack = useCallback(() => {
    goToStep(stepIndex - 1);
  }, [stepIndex, goToStep]);

  // Reset to step 0 when closed and manage focus restoration while open.
  useEffect(() => {
    if (!open) {
      setStepIndex(0);
      setDirection(1);
      setMotionReady(false);
      return;
    }
    const active = document.activeElement;
    previousFocusRef.current =
      active instanceof HTMLElement && active !== document.body ? active : null;

    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      popoverRef.current?.focus({ preventScroll: true });
      raf2 = window.requestAnimationFrame(() => {
        setMotionReady(true);
      });
    });

    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
      const prev = previousFocusRef.current;
      if (prev && prev.isConnected) {
        prev.focus({ preventScroll: true });
      }
      previousFocusRef.current = null;
    };
  }, [open]);

  // Measure target element & keep spotlight synced on resize/scroll.
  useLayoutEffect(() => {
    if (!open) return;

    const target = document.querySelector<HTMLElement>(step.selector);

    const measure = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      setViewport((prev) => (prev.width === vw && prev.height === vh ? prev : { width: vw, height: vh }));

      const el = document.querySelector<HTMLElement>(step.selector);
      if (!el) {
        setSpotlight(null);
        return;
      }

      const rect = el.getBoundingClientRect();
      const pad = step.spotlightPadding ?? 4;
      const left = clamp(rect.left - pad, 0, vw);
      const top = clamp(rect.top - pad, 0, vh);
      const right = clamp(rect.right + pad, 0, vw);
      const bottom = clamp(rect.bottom + pad, 0, vh);
      const width = Math.max(0, right - left);
      const height = Math.max(0, bottom - top);

      if (width === 0 || height === 0) {
        setSpotlight(null);
        return;
      }

      setSpotlight({
        left,
        top,
        width,
        height,
        radius: step.spotlightRadius ?? 12,
      });
    };

    if (target) {
      const rect = target.getBoundingClientRect();
      const outOfView =
        rect.top < VIEWPORT_MARGIN ||
        rect.bottom > window.innerHeight - VIEWPORT_MARGIN ||
        rect.left < VIEWPORT_MARGIN ||
        rect.right > window.innerWidth - VIEWPORT_MARGIN;

      if (outOfView) {
        const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        target.scrollIntoView({
          block: rect.height > window.innerHeight * 0.7 ? "start" : "center",
          inline: "nearest",
          behavior: reducedMotion ? "auto" : "smooth",
        });
      }
    }

    measure();

    let rafId = 0;
    const scheduleMeasure = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        measure();
      });
    };

    window.addEventListener("resize", scheduleMeasure, { passive: true });
    window.addEventListener("scroll", scheduleMeasure, { capture: true, passive: true });

    const ro =
      typeof ResizeObserver !== "undefined" && target ? new ResizeObserver(scheduleMeasure) : null;
    if (ro && target) ro.observe(target);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", scheduleMeasure);
      window.removeEventListener("scroll", scheduleMeasure, { capture: true });
      ro?.disconnect();
    };
  }, [open, step]);

  // Track rendered popover size so viewport clamping stays exact.
  useLayoutEffect(() => {
    if (!open) return;
    const node = popoverRef.current;
    if (!node) return;

    const updateSize = () => {
      const rect = node.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setCardSize((prev) =>
          Math.abs(prev.width - rect.width) < 0.5 && Math.abs(prev.height - rect.height) < 0.5
            ? prev
            : { width: rect.width, height: rect.height },
        );
      }
    };

    updateSize();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateSize) : null;
    ro?.observe(node);
    return () => ro?.disconnect();
  }, [open, stepIndex]);

  // Keyboard navigation: Escape closes, ArrowRight advances/finishes, ArrowLeft goes back, Tab traps inside card.
  useEffect(() => {
    if (!open) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        handleDismiss();
        return;
      }

      if (e.key === "Tab" && popoverRef.current) {
        const focusables = Array.from(
          popoverRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusables.length > 0) {
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (e.shiftKey && (document.activeElement === first || document.activeElement === popoverRef.current)) {
            e.preventDefault();
            last.focus();
            return;
          }
          if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
            return;
          }
        }
      }

      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (e.key === "ArrowRight") {
        e.preventDefault();
        handleNext();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        handleBack();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, handleDismiss, handleNext, handleBack]);

  if (!open) return null;

  const popoverPos = computePopoverPosition(
    spotlight,
    step.preferredPlacement,
    cardSize.width,
    cardSize.height,
    viewport.width,
    viewport.height,
  );

  return (
    <div className="tour-overlay-enter pointer-events-none fixed inset-0 z-50">
      {/* Dimmed backdrop with synchronized SVG cutout mask and spotlight ring */}
      <svg
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 h-full w-full"
        width={viewport.width}
        height={viewport.height}
      >
        <defs>
          <mask id={maskId}>
            <rect width="100%" height="100%" fill="white" />
            {spotlight ? (
              <rect
                x={spotlight.left}
                y={spotlight.top}
                width={spotlight.width}
                height={spotlight.height}
                rx={spotlight.radius}
                ry={spotlight.radius}
                fill="black"
                className={motionReady ? "tour-spotlight-rect" : undefined}
              />
            ) : null}
          </mask>
        </defs>
        <rect
          width="100%"
          height="100%"
          mask={`url(#${maskId})`}
          className="fill-zinc-950/55 dark:fill-zinc-950/75"
        />
        {spotlight ? (
          <>
            <rect
              x={spotlight.left - 2}
              y={spotlight.top - 2}
              width={spotlight.width + 4}
              height={spotlight.height + 4}
              rx={spotlight.radius + 2}
              ry={spotlight.radius + 2}
              fill="none"
              strokeWidth={4}
              className={`stroke-pink-500/18 dark:stroke-pink-400/20 ${motionReady ? "tour-spotlight-rect" : ""}`}
            />
            <rect
              x={spotlight.left}
              y={spotlight.top}
              width={spotlight.width}
              height={spotlight.height}
              rx={spotlight.radius}
              ry={spotlight.radius}
              fill="none"
              strokeWidth={2}
              className={`stroke-pink-500/90 dark:stroke-pink-400/90 ${motionReady ? "tour-spotlight-rect" : ""}`}
            />
          </>
        ) : null}
      </svg>

      {/* Dimmed backdrop click targets (keeps spotlight target crisp and interactive) */}
      {spotlight ? (
        <>
          <div
            aria-hidden="true"
            onClick={handleDismiss}
            className="pointer-events-auto fixed left-0 right-0 top-0"
            style={{ height: spotlight.top }}
          />
          <div
            aria-hidden="true"
            onClick={handleDismiss}
            className="pointer-events-auto fixed bottom-0 left-0 right-0"
            style={{ top: spotlight.top + spotlight.height }}
          />
          <div
            aria-hidden="true"
            onClick={handleDismiss}
            className="pointer-events-auto fixed left-0"
            style={{
              top: spotlight.top,
              height: spotlight.height,
              width: spotlight.left,
            }}
          />
          <div
            aria-hidden="true"
            onClick={handleDismiss}
            className="pointer-events-auto fixed right-0"
            style={{
              top: spotlight.top,
              height: spotlight.height,
              left: spotlight.left + spotlight.width,
            }}
          />
        </>
      ) : (
        <div
          aria-hidden="true"
          onClick={handleDismiss}
          className="pointer-events-auto fixed inset-0"
        />
      )}

      {/* Tour popover dialog */}
      <div
        ref={popoverRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        className={`pointer-events-auto fixed left-0 top-0 w-[320px] max-w-[calc(100vw-24px)] rounded-xl border border-zinc-200 bg-white p-4 shadow-xl outline-none will-change-transform dark:border-zinc-800 dark:bg-zinc-900 ${
          motionReady ? "tour-popover-glide" : ""
        }`}
        style={{
          transform: `translate3d(${Math.round(popoverPos.left)}px, ${Math.round(popoverPos.top)}px, 0)`,
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center rounded-md bg-pink-50 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-pink-700 dark:bg-pink-500/15 dark:text-pink-300">
            {stepIndex + 1} / {TOUR_STEPS.length}
          </span>
          <button
            type="button"
            aria-label="Close tour"
            onClick={handleDismiss}
            className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-zinc-500 transition-colors duration-150 hover:bg-zinc-100 hover:text-zinc-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            <CloseIcon />
          </button>
        </div>

        <div
          key={step.id}
          className={
            motionReady
              ? direction > 0
                ? "tour-step-enter-next"
                : "tour-step-enter-prev"
              : undefined
          }
        >
          <h2
            id={titleId}
            className="mt-2.5 text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100"
          >
            {step.title}
          </h2>

          <p
            id={descId}
            className="mt-1.5 text-[13px] leading-relaxed text-zinc-600 dark:text-zinc-400"
          >
            {step.description}
          </p>
        </div>

        <div className="mt-4 flex items-center justify-between gap-3 border-t border-zinc-200/80 pt-3 dark:border-zinc-800/80">
          <div className="flex items-center gap-1.5" role="group" aria-label="Tour steps">
            {TOUR_STEPS.map((item, idx) => {
              const active = idx === stepIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-label={`Step ${idx + 1}: ${item.title}`}
                  aria-current={active ? "step" : undefined}
                  onClick={() => goToStep(idx)}
                  className={`h-1.5 cursor-pointer rounded-full transition-[width,background-color] duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${
                    active
                      ? "w-4 bg-pink-600 dark:bg-pink-500"
                      : "w-1.5 bg-zinc-200 hover:bg-zinc-400 dark:bg-zinc-700 dark:hover:bg-zinc-500"
                  }`}
                />
              );
            })}
          </div>

          <div className="flex items-center gap-1.5">
            {isFirst ? (
              <button
                type="button"
                onClick={handleDismiss}
                className="inline-flex cursor-pointer items-center rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors duration-150 hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800/80 dark:hover:text-zinc-100"
              >
                Skip
              </button>
            ) : (
              <button
                type="button"
                onClick={handleBack}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors duration-150 hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800/80 dark:hover:text-zinc-100"
              >
                <ArrowLeftIcon />
                <span>Back</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleNext}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-pink-600 px-3 py-1.5 text-xs font-medium text-white transition-colors duration-150 hover:bg-pink-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:bg-pink-500 dark:text-zinc-950 dark:hover:bg-pink-400"
            >
              <span>{isLast ? "Done" : "Next"}</span>
              {isLast ? <CheckIcon /> : <ArrowRightIcon />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
