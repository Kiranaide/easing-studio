/**
 * Pure string templates for generating standalone Anime.js v4+ and Motion for React
 * hover-card motion modules. Kept as strings so the host studio app never imports
 * or depends on `animejs` or `motion`.
 */

export const HOVER_LIBRARY_SHARED_TYPES_AND_HELPERS = `export interface HoverMotionFrame {
  /** Normalized playhead time in [0, 1]. */
  at: number;
  /** Card width in pixels. */
  width: number;
  /** Card height in pixels. */
  height: number;
  /** Description opacity in [0, 1]. */
  opacity: number;
  /** Description vertical translate offset in pixels. */
  offsetY: number;
  /** Fraction of the description's current natural wrapped height in [0, 1]. */
  heightFraction: number;
  /** Top margin gap in pixels between image and description. */
  gap: number;
}

export interface HoverMotionConfig {
  /** Total timeline duration in milliseconds. */
  durationMs: number;
  /** Sorted normalized timeline frames; playback is exact at each frame and linear between frames. */
  frames: readonly HoverMotionFrame[];
  /** Optional normalized playhead threshold in [0, 1] when description reveal starts. */
  revealStart?: number;
}

export interface HoverMotionTargets {
  card: HTMLElement;
  image: HTMLElement;
  description: HTMLElement;
  /** Optional inner text wrapper measured directly for natural wrapped height without touching description clip height. */
  descriptionContent?: HTMLElement | null;
}

export interface HoverMotionOptions {
  /** Whether to attach pointer and focus-visible listeners immediately. Defaults to true. */
  attachHover?: boolean;
  /** Optional custom hover/focus target element. Defaults to targets.card. */
  hoverTarget?: HTMLElement;
  /** Initial normalized playhead position in [0, 1]. Defaults to 0. */
  initialProgress?: number;
}

export interface HoverMotionController {
  readonly library: "animejs" | "motion";
  play: () => void;
  reverse: () => void;
  pause: () => void;
  seekProgress: (progress: number) => void;
  getProgress: () => number;
  attachHover: () => () => void;
  detachHover: () => void;
  dispose: () => void;
}

interface InlineStyleSnapshot {
  card: {
    width: string;
    height: string;
    overflow: string;
    boxSizing: string;
  };
  image: {
    display: string;
  };
  description: {
    height: string;
    marginTop: string;
    opacity: string;
    transform: string;
    overflow: string;
    pointerEvents: string;
  };
}

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function clamp01(value: number, fallback = 0): number {
  return clamp(value, 0, 1, fallback);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function sanitizeFrames(frames: readonly HoverMotionFrame[]): HoverMotionFrame[] {
  if (!Array.isArray(frames) || frames.length === 0) {
    throw new Error("HoverMotionConfig.frames must contain at least one frame.");
  }

  const normalized = frames.map((frame) => ({
    at: clamp01(frame.at, 0),
    width: Number.isFinite(frame.width) ? Math.max(0, frame.width) : 0,
    height: Number.isFinite(frame.height) ? Math.max(0, frame.height) : 0,
    opacity: clamp01(frame.opacity, 0),
    offsetY: Number.isFinite(frame.offsetY) ? frame.offsetY : 0,
    heightFraction: clamp01(frame.heightFraction, 0),
    gap: Number.isFinite(frame.gap) ? Math.max(0, frame.gap) : 0,
  }));

  let sorted = true;
  for (let i = 1; i < normalized.length; i += 1) {
    if (normalized[i].at < normalized[i - 1].at) {
      sorted = false;
      break;
    }
  }
  if (!sorted) {
    normalized.sort((a, b) => a.at - b.at);
  }

  const deduped: HoverMotionFrame[] = [];
  for (const frame of normalized) {
    const prev = deduped[deduped.length - 1];
    if (prev && prev.at === frame.at) {
      deduped[deduped.length - 1] = frame;
    } else {
      deduped.push(frame);
    }
  }

  return deduped;
}

function sanitizeConfig(config: HoverMotionConfig): {
  durationMs: number;
  frames: HoverMotionFrame[];
  revealStart?: number;
} {
  const durationMs = Math.max(
    1,
    Math.round(Number.isFinite(config.durationMs) ? config.durationMs : DEFAULT_HOVER_MOTION_CONFIG.durationMs),
  );
  const frames = sanitizeFrames(config.frames);
  const revealStart =
    config.revealStart !== undefined && Number.isFinite(config.revealStart)
      ? clamp01(config.revealStart, 0)
      : undefined;

  return { durationMs, frames, revealStart };
}

export function sampleHoverFrames(frames: readonly HoverMotionFrame[], progress: number): HoverMotionFrame {
  const p = clamp01(progress, 0);
  const first = frames[0];
  const last = frames[frames.length - 1];
  if (frames.length === 1 || p <= first.at) return first;
  if (p >= last.at) return last;

  let lo = 0;
  let hi = frames.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].at <= p) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const a = frames[lo];
  const b = frames[hi];
  if (p === a.at) return a;
  if (p === b.at) return b;

  const span = b.at - a.at;
  if (span <= 0) return b;
  const t = (p - a.at) / span;

  return {
    at: p,
    width: lerp(a.width, b.width, t),
    height: lerp(a.height, b.height, t),
    opacity: lerp(a.opacity, b.opacity, t),
    offsetY: lerp(a.offsetY, b.offsetY, t),
    heightFraction: lerp(a.heightFraction, b.heightFraction, t),
    gap: lerp(a.gap, b.gap, t),
  };
}

function snapshotInlineStyles(targets: HoverMotionTargets): InlineStyleSnapshot {
  const { card, image, description } = targets;
  return {
    card: {
      width: card.style.width,
      height: card.style.height,
      overflow: card.style.overflow,
      boxSizing: card.style.boxSizing,
    },
    image: {
      display: image.style.display,
    },
    description: {
      height: description.style.height,
      marginTop: description.style.marginTop,
      opacity: description.style.opacity,
      transform: description.style.transform,
      overflow: description.style.overflow,
      pointerEvents: description.style.pointerEvents,
    },
  };
}

function restoreInlineStyles(targets: HoverMotionTargets, snapshot: InlineStyleSnapshot): void {
  const { card, image, description } = targets;
  card.style.width = snapshot.card.width;
  card.style.height = snapshot.card.height;
  card.style.overflow = snapshot.card.overflow;
  card.style.boxSizing = snapshot.card.boxSizing;

  image.style.display = snapshot.image.display;

  description.style.height = snapshot.description.height;
  description.style.marginTop = snapshot.description.marginTop;
  description.style.opacity = snapshot.description.opacity;
  description.style.transform = snapshot.description.transform;
  description.style.overflow = snapshot.description.overflow;
  description.style.pointerEvents = snapshot.description.pointerEvents;
}

function measureDescriptionNaturalHeight(
  description: HTMLElement,
  descriptionContent?: HTMLElement | null,
): number {
  if (descriptionContent) {
    const contentHeight = descriptionContent.getBoundingClientRect().height;
    if (Number.isFinite(contentHeight) && contentHeight >= 0) {
      return contentHeight;
    }
  }

  // Synchronously measure natural wrapped height at the card's current width
  // before immediately restoring the clipped animated height in the same frame.
  const previousHeight = description.style.height;
  description.style.height = "auto";
  const naturalHeight = description.getBoundingClientRect().height;
  description.style.height = previousHeight;
  return Number.isFinite(naturalHeight) && naturalHeight > 0 ? naturalHeight : 0;
}

function createFrameApplier(
  targets: HoverMotionTargets,
  frames: readonly HoverMotionFrame[],
  revealStart?: number,
): (progress: number) => void {
  const { card, image, description, descriptionContent } = targets;

  card.style.overflow = "hidden";
  card.style.boxSizing = "border-box";
  image.style.display = "block";
  description.style.overflow = "hidden";

  const revealThreshold =
    revealStart !== undefined ? Math.min(0.999, revealStart + 0.005) : 0.01;

  return (progress: number) => {
    const p = clamp01(progress, 0);
    const frame = sampleHoverFrames(frames, p);

    // Apply card width first so description text wraps at the active frame width
    // before measuring natural description height.
    card.style.width = \`\${frame.width}px\`;
    card.style.height = \`\${frame.height}px\`;

    if (frame.heightFraction <= 0) {
      description.style.height = "0px";
    } else {
      const naturalHeight = measureDescriptionNaturalHeight(description, descriptionContent);
      description.style.height = \`\${naturalHeight * frame.heightFraction}px\`;
    }

    description.style.marginTop = \`\${frame.gap}px\`;
    description.style.opacity = \`\${frame.opacity}\`;
    description.style.transform = \`translateY(\${frame.offsetY}px)\`;

    const revealed =
      frame.opacity > 0.01 &&
      frame.heightFraction > 0.01 &&
      (revealStart === undefined || p >= revealThreshold);
    description.style.pointerEvents = revealed ? "auto" : "none";
  };
}

function matchesFocusVisible(el: HTMLElement): boolean {
  try {
    return el.matches(":focus-visible");
  } catch {
    return false;
  }
}

function createHoverAttachment(
  hoverTarget: HTMLElement,
  isDisposed: () => boolean,
  onPlay: () => void,
  onReverse: () => void,
): { attachHover: () => () => void; detachHover: () => void } {
  let hoverCleanup: (() => void) | null = null;
  let isHovered = false;
  let isFocusVisible = false;

  const detachHover = () => {
    if (!hoverCleanup) return;
    hoverCleanup();
    hoverCleanup = null;
    isHovered = false;
    isFocusVisible = false;
  };

  const attachHover = (): (() => void) => {
    if (isDisposed()) return () => {};
    if (hoverCleanup) return detachHover;

    const onPointerEnter = () => {
      isHovered = true;
      onPlay();
    };

    const onPointerLeave = () => {
      isHovered = false;
      if (!isFocusVisible) {
        onReverse();
      }
    };

    const onFocusIn = () => {
      if (!matchesFocusVisible(hoverTarget)) return;
      isFocusVisible = true;
      onPlay();
    };

    const onFocusOut = (event: FocusEvent) => {
      if (event.relatedTarget instanceof Node && hoverTarget.contains(event.relatedTarget)) {
        return;
      }
      isFocusVisible = false;
      if (!isHovered) {
        onReverse();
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

  return { attachHover, detachHover };
}`;

export const HOVER_LIBRARY_ANIMEJS_HEADER = `/**
 * Standalone Hover Card motion module powered by Anime.js (v4+).
 *
 * Progression is driven by an Anime.js \`createTimeline\` instance in milliseconds
 * animating a shared normalized progress value [0, 1] with linear timing. On each
 * Anime.js tick, exact caller-sampled frames are linearly interpolated and applied
 * with live natural-height measurement for the description at the current card width.
 */
import { createTimeline, type Timeline } from "animejs";`;

export const HOVER_LIBRARY_ANIMEJS_FACTORY = `export function createHoverMotion(
  targets: HoverMotionTargets,
  config: HoverMotionConfig = DEFAULT_HOVER_MOTION_CONFIG,
  options: HoverMotionOptions = {},
): HoverMotionController {
  const resolved = sanitizeConfig(config);
  const hoverTarget = options.hoverTarget ?? targets.card;
  const initialProgress = clamp01(options.initialProgress ?? 0, 0);
  const durationMs = resolved.durationMs;

  const styleSnapshot = snapshotInlineStyles(targets);
  const applyProgress = createFrameApplier(targets, resolved.frames, resolved.revealStart);

  let disposed = false;
  const state = { progress: initialProgress };

  const timeline: Timeline = createTimeline({
    autoplay: false,
  });

  timeline.add(
    state,
    {
      progress: [0, 1],
      duration: durationMs,
      ease: "linear",
      onUpdate: () => {
        if (disposed) return;
        applyProgress(state.progress);
      },
    },
    0,
  );

  // Sync Anime.js playhead to initialProgress (in milliseconds) without double-firing callbacks.
  timeline.seek(initialProgress * durationMs, true);
  state.progress = initialProgress;
  applyProgress(initialProgress);

  const getProgress = (): number => {
    if (disposed) return 0;
    return clamp01(state.progress, 0);
  };

  const seekProgress = (progress: number) => {
    if (disposed) return;
    const clamped = clamp01(progress, 0);
    // Normalize direction to forward before seeking so seek(ms) maps 1:1 to [0, 1] progress.
    if (timeline.reversed) {
      timeline.play();
    }
    timeline.pause();
    timeline.seek(clamped * durationMs, true);
    state.progress = clamped;
    applyProgress(clamped);
  };

  const play = () => {
    if (disposed) return;
    if (getProgress() >= 1) {
      seekProgress(1);
      return;
    }
    timeline.play();
  };

  const reverse = () => {
    if (disposed) return;
    if (getProgress() <= 0) {
      seekProgress(0);
      return;
    }
    timeline.reverse();
  };

  const pause = () => {
    if (disposed) return;
    timeline.pause();
  };

  const { attachHover, detachHover } = createHoverAttachment(
    hoverTarget,
    () => disposed,
    play,
    reverse,
  );

  if (options.attachHover !== false) {
    attachHover();
  }

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    detachHover();
    timeline.cancel();
    restoreInlineStyles(targets, styleSnapshot);
  };

  return {
    library: "animejs",
    play,
    reverse,
    pause,
    seekProgress,
    getProgress,
    attachHover,
    detachHover,
    dispose,
  };
}`;

export const HOVER_LIBRARY_MOTION_HEADER = `/**
 * Standalone Hover Card motion module powered by Motion for React (\`motion/react\`).
 *
 * Progression is driven by Motion's \`motionValue\` and \`animate()\` in seconds
 * animating a shared normalized progress value [0, 1] with linear timing. On each
 * Motion value update, exact caller-sampled frames are linearly interpolated and
 * applied with live natural-height measurement for the description at the current card width.
 */
import { animate, motionValue, type AnimationPlaybackControls } from "motion/react";`;

export const HOVER_LIBRARY_MOTION_FACTORY = `export function createHoverMotion(
  targets: HoverMotionTargets,
  config: HoverMotionConfig = DEFAULT_HOVER_MOTION_CONFIG,
  options: HoverMotionOptions = {},
): HoverMotionController {
  const resolved = sanitizeConfig(config);
  const hoverTarget = options.hoverTarget ?? targets.card;
  const initialProgress = clamp01(options.initialProgress ?? 0, 0);
  const durationSec = resolved.durationMs / 1000;

  const styleSnapshot = snapshotInlineStyles(targets);
  const applyProgress = createFrameApplier(targets, resolved.frames, resolved.revealStart);

  let disposed = false;
  const progressValue = motionValue(initialProgress);
  let activeAnimation: AnimationPlaybackControls | null = null;

  const unsubscribeProgress = progressValue.on("change", (latest) => {
    if (disposed) return;
    applyProgress(clamp01(latest, 0));
  });

  applyProgress(initialProgress);

  const stopActiveAnimation = () => {
    if (!activeAnimation) return;
    activeAnimation.stop();
    activeAnimation = null;
  };

  const getProgress = (): number => {
    if (disposed) return 0;
    return clamp01(progressValue.get(), 0);
  };

  const seekProgress = (progress: number) => {
    if (disposed) return;
    const clamped = clamp01(progress, 0);
    stopActiveAnimation();
    progressValue.jump(clamped);
    applyProgress(clamped);
  };

  const play = () => {
    if (disposed) return;
    const current = getProgress();
    stopActiveAnimation();
    if (current >= 1) {
      progressValue.jump(1);
      applyProgress(1);
      return;
    }
    const remainingSec = (1 - current) * durationSec;
    activeAnimation = animate(progressValue, 1, {
      duration: remainingSec,
      ease: "linear",
    });
  };

  const reverse = () => {
    if (disposed) return;
    const current = getProgress();
    stopActiveAnimation();
    if (current <= 0) {
      progressValue.jump(0);
      applyProgress(0);
      return;
    }
    const remainingSec = current * durationSec;
    activeAnimation = animate(progressValue, 0, {
      duration: remainingSec,
      ease: "linear",
    });
  };

  const pause = () => {
    if (disposed) return;
    if (!activeAnimation) return;
    activeAnimation.pause();
    const current = getProgress();
    stopActiveAnimation();
    progressValue.jump(current);
    applyProgress(current);
  };

  const { attachHover, detachHover } = createHoverAttachment(
    hoverTarget,
    () => disposed,
    play,
    reverse,
  );

  if (options.attachHover !== false) {
    attachHover();
  }

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    detachHover();
    stopActiveAnimation();
    unsubscribeProgress();
    restoreInlineStyles(targets, styleSnapshot);
  };

  return {
    library: "motion",
    play,
    reverse,
    pause,
    seekProgress,
    getProgress,
    attachHover,
    detachHover,
    dispose,
  };
}`;
