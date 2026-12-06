/**
 * Standalone CSS / Tailwind v4 motion controller for the Hover Card component.
 *
 * Drives paused full-length CSS `@keyframes` animations via the Web Animations API
 * (`Element.getAnimations()` + `Animation.playbackRate` / `currentTime`).
 *
 * Contains zero authored motion data (no duration, curves, or dimensions): swapping
 * only the motion stylesheet (Plain CSS or Tailwind v4 `@theme`) updates all timing
 * and keyframes without modifying this controller or the React component.
 */

export const HOVER_CSS_MOTION_CONTRACT = {
  anchorClass: "hover-card-anchor",
  cardClass: "hover-card",
  imageClass: "hover-card__image",
  descriptionClass: "hover-card__description",
  descriptionMeasureSelector:
    "[data-hover-card-description-measure], .hover-card__description-inner",
  descriptionHeightVar: "--hc-desc-height",
  cardAnimationName: "hover-card-box",
  descriptionAnimationName: "hover-card-description",
} as const;

export interface HoverCssMotionTargets {
  card: HTMLElement;
  image?: HTMLElement | null;
  description: HTMLElement;
  /**
   * Optional inner block element inside `description` whose unconstrained height
   * represents the natural wrapped text height. When omitted, the controller checks
   * for `[data-hover-card-description-measure]` or `.hover-card__description-inner`
   * and otherwise measures `description` directly.
   */
  descriptionMeasure?: HTMLElement | null;
}

export interface HoverCssMotionOptions {
  /** Whether to attach hover/focus listeners immediately. Defaults to true. */
  attachHover?: boolean;
  /** Optional custom hover target element. Defaults to `targets.card`. */
  hoverTarget?: HTMLElement;
  /** Initial normalized playhead position in [0, 1]. Defaults to 0. */
  initialProgress?: number;
  /** Expected CSS `@keyframes` name on `card`. Defaults to "hover-card-box". */
  cardAnimationName?: string;
  /** Expected CSS `@keyframes` name on `description`. Defaults to "hover-card-description". */
  descriptionAnimationName?: string;
}

export interface HoverCssMotionController {
  play: () => void;
  reverse: () => void;
  pause: () => void;
  seekProgress: (progress: number) => void;
  getProgress: () => number;
  /** Re-measures unconstrained description height and updates `--hc-desc-height`. */
  syncMeasure: () => number;
  attachHover: () => () => void;
  detachHover: () => void;
  dispose: () => void;
}

const ENDPOINT_EPSILON_MS = 0.5;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function matchesFocusVisible(el: HTMLElement): boolean {
  try {
    return el.matches(":focus-visible");
  } catch {
    return false;
  }
}

function isCssAnimation(anim: Animation): anim is CSSAnimation {
  return "animationName" in anim;
}

function findCssAnimation(el: HTMLElement, expectedName: string): CSSAnimation | null {
  if (typeof el.getAnimations !== "function") return null;
  const animations = el.getAnimations();
  for (let i = animations.length - 1; i >= 0; i -= 1) {
    const anim = animations[i];
    if (isCssAnimation(anim) && anim.animationName === expectedName) {
      return anim;
    }
  }
  return null;
}

function getAnimationDurationMs(anim: Animation): number {
  const computed = anim.effect?.getComputedTiming();
  if (
    computed &&
    typeof computed.activeDuration === "number" &&
    Number.isFinite(computed.activeDuration) &&
    computed.activeDuration > 0
  ) {
    return computed.activeDuration;
  }
  const raw = anim.effect?.getTiming().duration;
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return raw;
  }
  return 0;
}

function getAnimationTimeMs(anim: Animation, durationMs: number): number {
  const raw = anim.currentTime;
  const numeric =
    typeof raw === "number"
      ? raw
      : raw && typeof raw === "object" && "value" in raw && typeof raw.value === "number"
        ? raw.value
        : 0;
  if (!Number.isFinite(numeric)) return 0;
  return clamp(numeric, 0, durationMs);
}

export function createHoverCssMotion(
  targets: HoverCssMotionTargets,
  options: HoverCssMotionOptions = {},
): HoverCssMotionController {
  const { card, description } = targets;
  const hoverTarget = options.hoverTarget ?? card;
  const cardAnimationName =
    options.cardAnimationName ?? HOVER_CSS_MOTION_CONTRACT.cardAnimationName;
  const descriptionAnimationName =
    options.descriptionAnimationName ?? HOVER_CSS_MOTION_CONTRACT.descriptionAnimationName;
  const initialProgress = clamp(options.initialProgress ?? 0, 0, 1);

  let disposed = false;
  let hoverCleanup: (() => void) | null = null;
  let isHovered = false;
  let isFocusVisible = false;
  let rafId: number | null = null;
  let lastMeasuredWidth = -1;
  let lastMeasuredHeight = -1;

  const resolveMeasureTarget = (): HTMLElement | null => {
    if (targets.descriptionMeasure) return targets.descriptionMeasure;
    return description.querySelector<HTMLElement>(
      HOVER_CSS_MOTION_CONTRACT.descriptionMeasureSelector,
    );
  };

  const getManagedAnimations = (): CSSAnimation[] => {
    const result: CSSAnimation[] = [];
    const cardAnim = findCssAnimation(card, cardAnimationName);
    if (cardAnim) result.push(cardAnim);
    const descAnim = findCssAnimation(description, descriptionAnimationName);
    if (descAnim) result.push(descAnim);
    return result;
  };

  const getPrimaryDurationMs = (anims: readonly CSSAnimation[]): number => {
    for (const anim of anims) {
      const duration = getAnimationDurationMs(anim);
      if (duration > 0) return duration;
    }
    return 0;
  };

  const getPrimaryTimeMs = (anims: readonly CSSAnimation[], durationMs: number): number => {
    if (anims.length === 0 || durationMs <= 0) return 0;
    return getAnimationTimeMs(anims[0], durationMs);
  };

  const measureDescriptionHeight = (force: boolean): number => {
    if (disposed) return 0;

    const currentWidth = description.clientWidth;
    if (!force && lastMeasuredHeight >= 0 && Math.abs(currentWidth - lastMeasuredWidth) < 0.5) {
      return lastMeasuredHeight;
    }

    let measured = 0;
    const inner = resolveMeasureTarget();

    if (inner) {
      measured = Math.max(inner.scrollHeight, inner.getBoundingClientRect().height);
    } else if (description.clientHeight <= 1) {
      measured = description.scrollHeight;
    } else {
      const prevHeight = description.style.getPropertyValue("height");
      const prevPriority = description.style.getPropertyPriority("height");
      description.style.setProperty("height", "0px", "important");
      measured = description.scrollHeight;
      if (prevHeight) {
        description.style.setProperty("height", prevHeight, prevPriority);
      } else {
        description.style.removeProperty("height");
      }
    }

    const rounded = Math.max(0, Math.ceil(measured));
    lastMeasuredWidth = currentWidth;
    if (rounded !== lastMeasuredHeight) {
      lastMeasuredHeight = rounded;
      description.style.setProperty(
        HOVER_CSS_MOTION_CONTRACT.descriptionHeightVar,
        `${rounded}px`,
      );
    }
    return rounded;
  };

  const stopMeasureLoop = () => {
    if (rafId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(rafId);
    }
    rafId = null;
  };

  const tickMeasureLoop = () => {
    rafId = null;
    if (disposed) return;

    measureDescriptionHeight(false);

    const anims = getManagedAnimations();
    const isRunning = anims.some((anim) => anim.playState === "running");
    if (isRunning && typeof requestAnimationFrame === "function") {
      rafId = requestAnimationFrame(tickMeasureLoop);
    }
  };

  const startMeasureLoop = () => {
    if (disposed || rafId !== null || typeof requestAnimationFrame !== "function") return;
    rafId = requestAnimationFrame(tickMeasureLoop);
  };

  const syncMeasure = (): number => measureDescriptionHeight(true);

  const play = () => {
    if (disposed) return;
    const anims = getManagedAnimations();
    if (anims.length === 0) return;
    const duration = getPrimaryDurationMs(anims);
    if (duration <= 0) return;

    const current = getPrimaryTimeMs(anims, duration);
    measureDescriptionHeight(true);

    // Guard upper endpoint: calling WAAPI play() at 100% would rewind to 0%.
    if (current >= duration - ENDPOINT_EPSILON_MS) {
      for (const anim of anims) {
        anim.playbackRate = 1;
        anim.currentTime = duration;
        anim.pause();
      }
      stopMeasureLoop();
      return;
    }

    for (const anim of anims) {
      anim.playbackRate = 1;
      anim.currentTime = current;
      anim.play();
    }
    startMeasureLoop();
  };

  const reverse = () => {
    if (disposed) return;
    const anims = getManagedAnimations();
    if (anims.length === 0) return;
    const duration = getPrimaryDurationMs(anims);
    if (duration <= 0) return;

    const current = getPrimaryTimeMs(anims, duration);
    measureDescriptionHeight(true);

    // Guard lower endpoint: calling WAAPI play() with playbackRate < 0 at 0% would jump to 100%.
    if (current <= ENDPOINT_EPSILON_MS) {
      for (const anim of anims) {
        anim.playbackRate = 1;
        anim.currentTime = 0;
        anim.pause();
      }
      stopMeasureLoop();
      return;
    }

    for (const anim of anims) {
      anim.playbackRate = -1;
      anim.currentTime = current;
      anim.play();
    }
    startMeasureLoop();
  };

  const pause = () => {
    if (disposed) return;
    const anims = getManagedAnimations();
    const duration = getPrimaryDurationMs(anims);
    const current = duration > 0 ? getPrimaryTimeMs(anims, duration) : 0;

    for (const anim of anims) {
      anim.pause();
      if (duration > 0) {
        anim.currentTime = current;
      }
    }
    stopMeasureLoop();
  };

  const seekProgress = (progress: number) => {
    if (disposed) return;
    const clamped = clamp(progress, 0, 1);
    const anims = getManagedAnimations();
    const duration = getPrimaryDurationMs(anims);

    stopMeasureLoop();
    if (duration > 0) {
      const targetTime = clamped * duration;
      for (const anim of anims) {
        anim.pause();
        anim.playbackRate = 1;
        anim.currentTime = targetTime;
      }
    }
    measureDescriptionHeight(true);
  };

  const getProgress = (): number => {
    if (disposed) return 0;
    const anims = getManagedAnimations();
    if (anims.length === 0) return 0;
    const duration = getPrimaryDurationMs(anims);
    if (duration <= 0) return 0;
    return clamp(getPrimaryTimeMs(anims, duration) / duration, 0, 1);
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

    const onFocusIn = (event: FocusEvent) => {
      if (!(event.target instanceof HTMLElement) || !matchesFocusVisible(event.target)) return;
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

  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver !== "undefined") {
    const inner = resolveMeasureTarget();
    resizeObserver = new ResizeObserver(() => {
      if (!disposed) {
        measureDescriptionHeight(inner !== null);
      }
    });
    resizeObserver.observe(inner ?? description);
  }

  // Establish deterministic initial state matching `initialProgress`.
  seekProgress(initialProgress);

  if (options.attachHover !== false) {
    attachHover();
  }

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    detachHover();
    stopMeasureLoop();
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }

    // Reset animations cleanly to rest state without calling `cancel()`,
    // preserving live CSSAnimation instances across React StrictMode remounts.
    const anims = getManagedAnimations();
    for (const anim of anims) {
      anim.pause();
      anim.playbackRate = 1;
      anim.currentTime = 0;
    }
    description.style.removeProperty(HOVER_CSS_MOTION_CONTRACT.descriptionHeightVar);
  };

  return {
    play,
    reverse,
    pause,
    seekProgress,
    getProgress,
    syncMeasure,
    attachHover,
    detachHover,
    dispose,
  };
}
