import gsap from "gsap";

export interface HoverMotionSize {
  width: number;
  height: number;
}

export interface HoverMotionGrowthCheckpoint extends HoverMotionSize {
  /** Normalized playhead time in (0, 1) where the card reaches the middle checkpoint. */
  at: number;
}

export interface HoverMotionConfig {
  /** Total timeline duration in milliseconds. */
  durationMs: number;
  /** Gap in pixels between image and description once revealed. */
  gap: number;
  growth: {
    start: HoverMotionSize;
    checkpoint: HoverMotionGrowthCheckpoint;
    end: HoverMotionSize;
    easeIn: string;
    easeOut: string;
  };
  reveal: {
    /** Normalized playhead time in [0, 1) when description reveal starts. */
    start: number;
    /** Normalized playhead time in (0, 1] when description reveal finishes. */
    end: number;
    ease: string;
    /** Vertical slide-in offset in pixels at reveal start. */
    offsetY: number;
  };
}

export interface HoverMotionTargets {
  card: HTMLElement;
  image: HTMLElement;
  description: HTMLElement;
}

export interface HoverMotionOptions {
  /** Whether to attach hover/focus listeners immediately. Defaults to true. */
  attachHover?: boolean;
  /** Optional custom hover target element. Defaults to targets.card. */
  hoverTarget?: HTMLElement;
  /** Initial normalized playhead position in [0, 1]. Defaults to 0. */
  initialProgress?: number;
}

export interface HoverMotionController {
  readonly timeline: gsap.core.Timeline;
  play: () => void;
  reverse: () => void;
  pause: () => void;
  seekProgress: (progress: number) => void;
  getProgress: () => number;
  attachHover: () => () => void;
  detachHover: () => void;
  dispose: () => void;
}

// __HOVER_MOTION_CONFIG_START__
export const DEFAULT_HOVER_MOTION_CONFIG: HoverMotionConfig = {
  durationMs: 650,
  gap: 14,
  growth: {
    start: { width: 220, height: 220 },
    checkpoint: { width: 304, height: 256, at: 0.45 },
    end: { width: 360, height: 340 },
    easeIn: "power2.out",
    easeOut: "power3.out",
  },
  reveal: {
    start: 0.55,
    end: 0.95,
    ease: "power2.out",
    offsetY: 12,
  },
};
// __HOVER_MOTION_CONFIG_END__

const MIN_DURATION_MS = 150;
const MAX_DURATION_MS = 5000;
const MIN_DIMENSION_PX = 120;
const MAX_DIMENSION_PX = 720;
const MIN_CHECKPOINT_AT = 0.05;
const MAX_CHECKPOINT_AT = 0.95;
const MIN_REVEAL_SPAN = 0.05;
const MAX_GAP_PX = 40;
const MAX_OFFSET_Y_PX = 48;

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function normalizeEase(value: string, fallback: string): string {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

function sanitizeMotionConfig(config: HoverMotionConfig): HoverMotionConfig {
  const durationMs = Math.round(
    clamp(config.durationMs, MIN_DURATION_MS, MAX_DURATION_MS, DEFAULT_HOVER_MOTION_CONFIG.durationMs),
  );
  const gap = Math.round(clamp(config.gap, 0, MAX_GAP_PX, DEFAULT_HOVER_MOTION_CONFIG.gap));

  const startWidth = Math.round(
    clamp(config.growth.start.width, MIN_DIMENSION_PX, MAX_DIMENSION_PX, DEFAULT_HOVER_MOTION_CONFIG.growth.start.width),
  );
  const startHeight = Math.round(
    clamp(
      config.growth.start.height,
      MIN_DIMENSION_PX,
      MAX_DIMENSION_PX,
      DEFAULT_HOVER_MOTION_CONFIG.growth.start.height,
    ),
  );
  const checkpointWidth = Math.round(
    clamp(
      config.growth.checkpoint.width,
      MIN_DIMENSION_PX,
      MAX_DIMENSION_PX,
      DEFAULT_HOVER_MOTION_CONFIG.growth.checkpoint.width,
    ),
  );
  const checkpointHeight = Math.round(
    clamp(
      config.growth.checkpoint.height,
      MIN_DIMENSION_PX,
      MAX_DIMENSION_PX,
      DEFAULT_HOVER_MOTION_CONFIG.growth.checkpoint.height,
    ),
  );
  const checkpointAt = +clamp(
    config.growth.checkpoint.at,
    MIN_CHECKPOINT_AT,
    MAX_CHECKPOINT_AT,
    DEFAULT_HOVER_MOTION_CONFIG.growth.checkpoint.at,
  ).toFixed(3);
  const endWidth = Math.round(
    clamp(config.growth.end.width, MIN_DIMENSION_PX, MAX_DIMENSION_PX, DEFAULT_HOVER_MOTION_CONFIG.growth.end.width),
  );
  const endHeight = Math.round(
    clamp(config.growth.end.height, MIN_DIMENSION_PX, MAX_DIMENSION_PX, DEFAULT_HOVER_MOTION_CONFIG.growth.end.height),
  );

  const revealStart = +clamp(
    config.reveal.start,
    0,
    1 - MIN_REVEAL_SPAN,
    DEFAULT_HOVER_MOTION_CONFIG.reveal.start,
  ).toFixed(3);
  const revealEnd = +clamp(
    config.reveal.end,
    Math.min(1, revealStart + MIN_REVEAL_SPAN),
    1,
    Math.max(revealStart + MIN_REVEAL_SPAN, DEFAULT_HOVER_MOTION_CONFIG.reveal.end),
  ).toFixed(3);
  const offsetY = Math.round(
    clamp(config.reveal.offsetY, 0, MAX_OFFSET_Y_PX, DEFAULT_HOVER_MOTION_CONFIG.reveal.offsetY),
  );

  return {
    durationMs,
    gap,
    growth: {
      start: { width: startWidth, height: startHeight },
      checkpoint: { width: checkpointWidth, height: checkpointHeight, at: checkpointAt },
      end: { width: endWidth, height: endHeight },
      easeIn: normalizeEase(config.growth.easeIn, DEFAULT_HOVER_MOTION_CONFIG.growth.easeIn),
      easeOut: normalizeEase(config.growth.easeOut, DEFAULT_HOVER_MOTION_CONFIG.growth.easeOut),
    },
    reveal: {
      start: revealStart,
      end: revealEnd,
      ease: normalizeEase(config.reveal.ease, DEFAULT_HOVER_MOTION_CONFIG.reveal.ease),
      offsetY,
    },
  };
}

function matchesFocusVisible(el: HTMLElement): boolean {
  try {
    return el.matches(":focus-visible");
  } catch {
    return false;
  }
}

export function createHoverMotion(
  targets: HoverMotionTargets,
  config: HoverMotionConfig = DEFAULT_HOVER_MOTION_CONFIG,
  options: HoverMotionOptions = {},
): HoverMotionController {
  const { card, image, description } = targets;
  const resolved = sanitizeMotionConfig(config);
  const hoverTarget = options.hoverTarget ?? card;
  const initialProgress = clamp(options.initialProgress ?? 0, 0, 1, 0);

  const durationSec = resolved.durationMs / 1000;
  const seg1Duration = durationSec * resolved.growth.checkpoint.at;
  const seg2Duration = durationSec * (1 - resolved.growth.checkpoint.at);
  const revealStartSec = durationSec * resolved.reveal.start;
  const revealDuration = durationSec * (resolved.reveal.end - resolved.reveal.start);

  let disposed = false;
  let timeline!: gsap.core.Timeline;

  const syncDescriptionInteractivity = () => {
    const revealed = timeline.progress() > resolved.reveal.start + 0.01;
    description.style.pointerEvents = revealed ? "auto" : "none";
  };

  const ctx = gsap.context(() => {
    // Establish deterministic rest state before constructing tweens so initial paint
    // and rapid reversals to progress 0 never flash description content.
    gsap.set(card, {
      width: resolved.growth.start.width,
      height: resolved.growth.start.height,
      overflow: "hidden",
      boxSizing: "border-box",
    });

    gsap.set(image, {
      display: "block",
    });

    gsap.set(description, {
      height: 0,
      marginTop: 0,
      opacity: 0,
      y: resolved.reveal.offsetY,
      overflow: "hidden",
      pointerEvents: "none",
    });

    timeline = gsap.timeline({
      paused: true,
      onUpdate: syncDescriptionInteractivity,
    });

    timeline.to(
      card,
      {
        width: resolved.growth.checkpoint.width,
        height: resolved.growth.checkpoint.height,
        duration: seg1Duration,
        ease: resolved.growth.easeIn,
      },
      0,
    );

    timeline.to(
      card,
      {
        width: resolved.growth.end.width,
        height: resolved.growth.end.height,
        duration: seg2Duration,
        ease: resolved.growth.easeOut,
      },
      seg1Duration,
    );

    timeline.fromTo(
      description,
      {
        height: 0,
        marginTop: 0,
        opacity: 0,
        y: resolved.reveal.offsetY,
      },
      {
        height: "auto",
        marginTop: resolved.gap,
        opacity: 1,
        y: 0,
        duration: revealDuration,
        ease: resolved.reveal.ease,
        immediateRender: false,
      },
      revealStartSec,
    );
  });

  if (initialProgress > 0) {
    timeline.progress(initialProgress);
  }
  syncDescriptionInteractivity();

  let hoverCleanup: (() => void) | null = null;
  let isHovered = false;
  let isFocusVisible = false;

  const play = () => {
    if (disposed) return;
    timeline.play();
  };

  const reverse = () => {
    if (disposed) return;
    timeline.reverse();
  };

  const pause = () => {
    if (disposed) return;
    timeline.pause();
  };

  const seekProgress = (progress: number) => {
    if (disposed) return;
    const clamped = clamp(progress, 0, 1, 0);
    timeline.pause();
    timeline.progress(clamped);
    syncDescriptionInteractivity();
  };

  const getProgress = (): number => {
    if (disposed) return 0;
    return timeline.progress();
  };

  const detachHover = () => {
    if (!hoverCleanup) return;
    hoverCleanup();
    hoverCleanup = null;
    isHovered = false;
    isFocusVisible = false;
  };

  const attachHover = (): (() => void) => {
    if (disposed) return () => {};
    if (hoverCleanup) return detachHover;

    const onPointerEnter = () => {
      isHovered = true;
      play();
    };

    const onPointerLeave = () => {
      isHovered = false;
      if (!isFocusVisible) {
        reverse();
      }
    };

    const onFocusIn = () => {
      if (!matchesFocusVisible(hoverTarget)) return;
      isFocusVisible = true;
      play();
    };

    const onFocusOut = (event: FocusEvent) => {
      if (event.relatedTarget instanceof Node && hoverTarget.contains(event.relatedTarget)) {
        return;
      }
      isFocusVisible = false;
      if (!isHovered) {
        reverse();
      }
    };

    hoverTarget.addEventListener("pointerenter", onPointerEnter);
    hoverTarget.addEventListener("pointerleave", onPointerLeave);
    hoverTarget.addEventListener("focusin", onFocusIn);
    hoverTarget.addEventListener("focusout", onFocusOut);

    hoverCleanup = () => {
      hoverTarget.removeEventListener("pointerenter", onPointerEnter);
      hoverTarget.removeEventListener("pointerleave", onPointerLeave);
      hoverTarget.removeEventListener("focusin", onFocusIn);
      hoverTarget.removeEventListener("focusout", onFocusOut);
    };

    return detachHover;
  };

  if (options.attachHover !== false) {
    attachHover();
  }

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    detachHover();
    ctx.revert();
  };

  return {
    timeline,
    play,
    reverse,
    pause,
    seekProgress,
    getProgress,
    attachHover,
    detachHover,
    dispose,
  };
}
