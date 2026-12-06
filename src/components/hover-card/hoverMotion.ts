import gsap from "gsap";
// __HOVER_MOTION_SAMPLER_IMPORT_START__
import {
  sampleHoverMotion,
  sanitizeHoverMotionConfig,
  type HoverMotionConfig,
} from "./hoverMotionSampler";
export * from "./hoverMotionSampler";
// __HOVER_MOTION_SAMPLER_IMPORT_END__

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
  growth: [
    {
      id: "g-start",
      at: 0,
      width: 220,
      height: 220,
      curve: { kind: "gsap", ease: "power2.out" },
    },
    {
      id: "g-mid",
      at: 0.45,
      width: 304,
      height: 256,
      curve: { kind: "gsap", ease: "power3.out" },
    },
    {
      id: "g-end",
      at: 1,
      width: 360,
      height: 340,
    },
  ],
  reveal: {
    start: 0.55,
    end: 0.95,
    tracks: {
      opacity: [
        {
          id: "opacity-start",
          at: 0,
          value: 0,
          curve: { kind: "gsap", ease: "power2.out" },
        },
        {
          id: "opacity-end",
          at: 1,
          value: 1,
        },
      ],
      offsetY: [
        {
          id: "offsetY-start",
          at: 0,
          value: 12,
          curve: { kind: "gsap", ease: "power2.out" },
        },
        {
          id: "offsetY-end",
          at: 1,
          value: 0,
        },
      ],
      revealHeight: [
        {
          id: "revealHeight-start",
          at: 0,
          value: 0,
          curve: { kind: "gsap", ease: "power2.out" },
        },
        {
          id: "revealHeight-end",
          at: 1,
          value: 1,
        },
      ],
      gap: [
        {
          id: "gap-start",
          at: 0,
          value: 0,
          curve: { kind: "gsap", ease: "power2.out" },
        },
        {
          id: "gap-end",
          at: 1,
          value: 14,
        },
      ],
    },
  },
};
// __HOVER_MOTION_CONFIG_END__

function clampProgress(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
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
  const resolved = sanitizeHoverMotionConfig(config);
  const hoverTarget = options.hoverTarget ?? card;
  const initialProgress = clampProgress(options.initialProgress ?? 0);
  const durationSec = resolved.durationMs / 1000;

  const parsedEaseCache = new Map<string, (u: number) => number>();
  const gsapFallbackEval = (ease: string, u: number): number => {
    let fn = parsedEaseCache.get(ease);
    if (!fn) {
      try {
        const parsed = gsap.parseEase(ease);
        fn = typeof parsed === "function" ? parsed : (v: number) => v;
      } catch {
        fn = (v: number) => v;
      }
      parsedEaseCache.set(ease, fn);
    }
    return fn(u);
  };

  let disposed = false;
  let timeline!: gsap.core.Timeline;
  const proxy = { progress: initialProgress };
  const descriptionContent = description.querySelector<HTMLElement>(".hover-card__description-inner");
  const originalCardWidth = card.style.width;
  const originalCardHeight = card.style.height;
  const originalDescriptionStyles = {
    height: description.style.height,
    marginTop: description.style.marginTop,
    opacity: description.style.opacity,
    transform: description.style.transform,
    pointerEvents: description.style.pointerEvents,
  };
  let measuredWidth = -1;
  let naturalHeight = 0;

  const measureDescription = () => {
    if (descriptionContent) return descriptionContent.scrollHeight;
    const width = description.clientWidth;
    if (width !== measuredWidth) {
      // Older exports place the text directly in the animated paragraph.
      description.style.height = "0px";
      naturalHeight = description.scrollHeight;
      measuredWidth = width;
    }
    return naturalHeight;
  };

  const applySample = (progress: number) => {
    const sample = sampleHoverMotion(resolved, progress, gsapFallbackEval);
    card.style.width = `${+sample.width.toFixed(2)}px`;
    card.style.height = `${+sample.height.toFixed(2)}px`;

    const revealedHeight = sample.revealHeight * measureDescription();

    description.style.height = `${+revealedHeight.toFixed(2)}px`;
    description.style.marginTop = `${+sample.gap.toFixed(2)}px`;
    description.style.opacity = `${+sample.opacity.toFixed(4)}`;
    description.style.transform = `translate3d(0, ${+sample.offsetY.toFixed(2)}px, 0)`;
    description.style.pointerEvents = sample.isRevealed ? "auto" : "none";
  };

  const ctx = gsap.context(() => {
    gsap.set(card, {
      overflow: "hidden",
      boxSizing: "border-box",
    });

    gsap.set(image, {
      display: "block",
    });

    gsap.set(description, {
      overflow: "hidden",
    });

    timeline = gsap.timeline({
      paused: true,
      onUpdate: () => {
        applySample(proxy.progress);
      },
    });

    timeline.fromTo(
      proxy,
      { progress: 0 },
      {
        progress: 1,
        duration: durationSec,
        ease: "none",
      },
      0,
    );
  });

  timeline.progress(initialProgress);
  proxy.progress = initialProgress;
  applySample(initialProgress);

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
    const clamped = clampProgress(progress);
    timeline.pause();
    timeline.progress(clamped);
    proxy.progress = clamped;
    applySample(clamped);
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

  if (options.attachHover !== false) {
    attachHover();
  }

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    detachHover();
    ctx.revert();
    card.style.width = originalCardWidth;
    card.style.height = originalCardHeight;
    Object.assign(description.style, originalDescriptionStyles);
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
