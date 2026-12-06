import {
  HOVER_CSS_MOTION_CONTRACT,
  type HoverCssMotionController,
  type HoverCssMotionOptions,
  type HoverCssMotionTargets,
} from "./hoverCssMotionController";
import hoverCssMotionControllerRaw from "./hoverCssMotionController?raw";

export {
  HOVER_CSS_MOTION_CONTRACT,
  type HoverCssMotionController,
  type HoverCssMotionOptions,
  type HoverCssMotionTargets,
};

/**
 * Single normalized timeline sample for CSS / Tailwind v4 motion export.
 * All fields are numeric; callers provide adaptively sampled, clamped frames
 * including authored keyframes and track/window hold boundaries.
 */
export interface HoverCssMotionFrame {
  /** Normalized playhead time in [0, 1]. */
  at: number;
  /** Card width in pixels. */
  width: number;
  /** Card height in pixels. */
  height: number;
  /** Description opacity in [0, 1]. */
  opacity: number;
  /** Description vertical slide offset in pixels (translateY). */
  offsetY: number;
  /** Fraction of unconstrained natural description height in [0, 1]. */
  heightFraction: number;
  /** Gap (margin-top) in pixels between image and description. */
  gap: number;
}

export interface HoverCssMotionTimelineInput {
  /** Total timeline duration in milliseconds. */
  durationMs: number;
  /** Sorted normalized timeline samples covering [0, 1]. */
  frames: readonly HoverCssMotionFrame[];
}

export type HoverCssMotionVariant = "css" | "tailwind";

export type HoverTailwindImportMode = "standalone" | "entry" | "partial";

export interface HoverCssMotionFormatOptions {
  /** CSS selector for the animated card element. Defaults to ".hover-card". */
  cardSelector?: string;
  /** CSS selector for the animated description element. Defaults to ".hover-card__description". */
  descriptionSelector?: string;
  /** CSS `@keyframes` name for card width/height track. Defaults to "hover-card-box". */
  cardAnimationName?: string;
  /** CSS `@keyframes` name for description track. Defaults to "hover-card-description". */
  descriptionAnimationName?: string;
  /** Tailwind v4 `--animate-<token>` suffix for card. Defaults to `cardAnimationName`. */
  tailwindCardToken?: string;
  /** Tailwind v4 `--animate-<token>` suffix for description. Defaults to `descriptionAnimationName`. */
  tailwindDescriptionToken?: string;
  /**
   * Controls `@import` directives in generated Tailwind v4 CSS:
   * - `"standalone"` (default): imports `tailwindcss/theme.css` (layer(theme)) and
   *   `tailwindcss/utilities.css` (reference) so the file compiles both standalone
   *   and when imported into an app stylesheet without duplicating preflight.
   * - `"entry"`: emits `@import "tailwindcss";` for standalone Tailwind entry files.
   * - `"partial"`: omits `@import` directives for direct `@import` inside an existing
   *   Tailwind v4 stylesheet.
   */
  tailwindImportMode?: HoverTailwindImportMode;
}

export interface HoverCssMotionBundle {
  variant: HoverCssMotionVariant;
  stylesheetFilename: string;
  stylesheetSource: string;
  controllerFilename: string;
  controllerSource: string;
  contract: typeof HOVER_CSS_MOTION_CONTRACT;
}

interface NormalizedFrame {
  at: number;
  width: number;
  height: number;
  opacity: number;
  offsetY: number;
  heightFraction: number;
  gap: number;
}

interface CardTrackStop {
  percent: string;
  width: string;
  height: string;
}

interface DescriptionTrackStop {
  percent: string;
  opacity: string;
  marginTop: string;
  heightFraction: string;
  offsetY: string;
  pointerEvents: "auto" | "none";
}

interface ResolvedFormatOptions {
  cardSelector: string;
  descriptionSelector: string;
  cardAnimationName: string;
  descriptionAnimationName: string;
  tailwindCardToken: string;
  tailwindDescriptionToken: string;
  tailwindImportMode: HoverTailwindImportMode;
}

const DEFAULT_DURATION_MS = 650;
const POINTER_EVENTS_REVEAL_THRESHOLD = 0.01;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function formatNumber(value: number, maxDecimals: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  const fixed = safe.toFixed(maxDecimals);
  const trimmed = fixed.replace(/\.?0+$/, "");
  return trimmed === "-0" ? "0" : trimmed;
}

function formatPercent(at: number): string {
  return `${formatNumber(clamp(at, 0, 1) * 100, 3)}%`;
}

function formatPx(value: number): string {
  return `${formatNumber(value, 2)}px`;
}

function formatUnitless(value: number): string {
  return formatNumber(value, 4);
}

function sanitizeDurationMs(durationMs: number): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return DEFAULT_DURATION_MS;
  }
  return Math.max(1, Math.round(durationMs));
}

function resolveOptions(options: HoverCssMotionFormatOptions = {}): ResolvedFormatOptions {
  const cardAnimationName =
    options.cardAnimationName?.trim() || HOVER_CSS_MOTION_CONTRACT.cardAnimationName;
  const descriptionAnimationName =
    options.descriptionAnimationName?.trim() ||
    HOVER_CSS_MOTION_CONTRACT.descriptionAnimationName;

  return {
    cardSelector: options.cardSelector?.trim() || `.${HOVER_CSS_MOTION_CONTRACT.cardClass}`,
    descriptionSelector:
      options.descriptionSelector?.trim() || `.${HOVER_CSS_MOTION_CONTRACT.descriptionClass}`,
    cardAnimationName,
    descriptionAnimationName,
    tailwindCardToken: options.tailwindCardToken?.trim() || cardAnimationName,
    tailwindDescriptionToken:
      options.tailwindDescriptionToken?.trim() || descriptionAnimationName,
    tailwindImportMode: options.tailwindImportMode ?? "standalone",
  };
}

function normalizeFrames(frames: readonly HoverCssMotionFrame[]): NormalizedFrame[] {
  if (frames.length === 0) {
    throw new Error("HoverCssMotionTimelineInput.frames must contain at least one frame.");
  }

  const normalized = frames
    .map((frame, index) => ({
      index,
      frame: {
        at: clamp(frame.at, 0, 1),
        width: Number.isFinite(frame.width) ? Math.max(0, frame.width) : 0,
        height: Number.isFinite(frame.height) ? Math.max(0, frame.height) : 0,
        opacity: clamp(frame.opacity, 0, 1),
        offsetY: Number.isFinite(frame.offsetY) ? frame.offsetY : 0,
        heightFraction: clamp(frame.heightFraction, 0, 1),
        gap: Number.isFinite(frame.gap) ? Math.max(0, frame.gap) : 0,
      },
    }))
    .sort((a, b) => a.frame.at - b.frame.at || a.index - b.index)
    .map((entry) => entry.frame);

  if (normalized[0].at > 0) {
    normalized.unshift({ ...normalized[0], at: 0 });
  }
  if (normalized[normalized.length - 1].at < 1) {
    normalized.push({ ...normalized[normalized.length - 1], at: 1 });
  }

  return normalized;
}

function collapseDuplicatePercents<T extends { percent: string }>(stops: readonly T[]): T[] {
  const deduped: T[] = [];
  for (const stop of stops) {
    if (deduped.length > 0 && deduped[deduped.length - 1].percent === stop.percent) {
      deduped[deduped.length - 1] = stop;
    } else {
      deduped.push(stop);
    }
  }
  return deduped;
}

function pruneInteriorHoldStops<T>(
  stops: readonly T[],
  isEqual: (a: T, b: T) => boolean,
): T[] {
  if (stops.length <= 2) return [...stops];
  const result: T[] = [stops[0]];
  for (let i = 1; i < stops.length - 1; i += 1) {
    const prev = result[result.length - 1];
    const curr = stops[i];
    const next = stops[i + 1];
    if (isEqual(prev, curr) && isEqual(curr, next)) {
      continue;
    }
    result.push(curr);
  }
  result.push(stops[stops.length - 1]);
  return result;
}

function buildCardTrackStops(frames: readonly NormalizedFrame[]): CardTrackStop[] {
  const raw = frames.map<CardTrackStop>((frame) => ({
    percent: formatPercent(frame.at),
    width: formatPx(frame.width),
    height: formatPx(frame.height),
  }));
  const deduped = collapseDuplicatePercents(raw);
  return pruneInteriorHoldStops(
    deduped,
    (a, b) => a.width === b.width && a.height === b.height,
  );
}

function buildDescriptionTrackStops(
  frames: readonly NormalizedFrame[],
): DescriptionTrackStop[] {
  const raw = frames.map<DescriptionTrackStop>((frame) => ({
    percent: formatPercent(frame.at),
    opacity: formatUnitless(frame.opacity),
    marginTop: formatPx(frame.gap),
    heightFraction: formatUnitless(frame.heightFraction),
    offsetY: formatPx(frame.offsetY),
    pointerEvents:
      frame.opacity > POINTER_EVENTS_REVEAL_THRESHOLD ||
      frame.heightFraction > POINTER_EVENTS_REVEAL_THRESHOLD
        ? "auto"
        : "none",
  }));
  const deduped = collapseDuplicatePercents(raw);
  return pruneInteriorHoldStops(
    deduped,
    (a, b) =>
      a.opacity === b.opacity &&
      a.marginTop === b.marginTop &&
      a.heightFraction === b.heightFraction &&
      a.offsetY === b.offsetY &&
      a.pointerEvents === b.pointerEvents,
  );
}

function renderCardKeyframes(
  name: string,
  stops: readonly CardTrackStop[],
  indent: string,
): string[] {
  const lines: string[] = [`${indent}@keyframes ${name} {`];
  for (const stop of stops) {
    lines.push(`${indent}  ${stop.percent} {`);
    lines.push(`${indent}    width: ${stop.width};`);
    lines.push(`${indent}    height: ${stop.height};`);
    lines.push(`${indent}  }`);
  }
  lines.push(`${indent}}`);
  return lines;
}

function renderDescriptionKeyframes(
  name: string,
  stops: readonly DescriptionTrackStop[],
  indent: string,
): string[] {
  const descHeightVar = HOVER_CSS_MOTION_CONTRACT.descriptionHeightVar;
  const lines: string[] = [`${indent}@keyframes ${name} {`];
  for (const stop of stops) {
    lines.push(`${indent}  ${stop.percent} {`);
    lines.push(`${indent}    opacity: ${stop.opacity};`);
    lines.push(`${indent}    margin-top: ${stop.marginTop};`);
    lines.push(
      `${indent}    height: calc(var(${descHeightVar}, 0px) * ${stop.heightFraction});`,
    );
    lines.push(`${indent}    transform: translateY(${stop.offsetY});`);
    lines.push(`${indent}    pointer-events: ${stop.pointerEvents};`);
    lines.push(`${indent}  }`);
  }
  lines.push(`${indent}}`);
  return lines;
}

/**
 * Generates a standalone Plain CSS motion stylesheet containing full-length
 * `@keyframes` and initially paused `animation` declarations for the card and
 * description tracks.
 */
export function generateHoverCssMotionStylesheet(
  input: HoverCssMotionTimelineInput,
  options?: HoverCssMotionFormatOptions,
): string {
  const durationMs = sanitizeDurationMs(input.durationMs);
  const frames = normalizeFrames(input.frames);
  const resolved = resolveOptions(options);

  const cardStops = buildCardTrackStops(frames);
  const descriptionStops = buildDescriptionTrackStops(frames);

  return [
    "/*",
    " * Hover Card Motion Stylesheet (Plain CSS @keyframes)",
    " * Swap this file to replace duration, curves, or keyframes without modifying",
    " * the HoverCard component or hoverCardCssMotion.ts controller.",
    " */",
    "",
    ...renderCardKeyframes(resolved.cardAnimationName, cardStops, ""),
    "",
    ...renderDescriptionKeyframes(resolved.descriptionAnimationName, descriptionStops, ""),
    "",
    `${resolved.cardSelector} {`,
    `  animation: ${resolved.cardAnimationName} ${durationMs}ms linear both paused;`,
    "}",
    "",
    `${resolved.descriptionSelector} {`,
    `  animation: ${resolved.descriptionAnimationName} ${durationMs}ms linear both paused;`,
    "}",
    "",
  ].join("\n");
}

/**
 * Generates a Tailwind CSS v4 motion stylesheet defining `@theme static`
 * `--animate-*` tokens and nested `@keyframes`, wired to the fixed Hover Card
 * class contract via `@layer components` + `@apply` so tokens and keyframes
 * survive Tailwind v4 compiler extraction.
 */
export function generateHoverTailwindMotionStylesheet(
  input: HoverCssMotionTimelineInput,
  options?: HoverCssMotionFormatOptions,
): string {
  const durationMs = sanitizeDurationMs(input.durationMs);
  const frames = normalizeFrames(input.frames);
  const resolved = resolveOptions(options);

  const cardStops = buildCardTrackStops(frames);
  const descriptionStops = buildDescriptionTrackStops(frames);

  const importLines: string[] = [];
  if (resolved.tailwindImportMode === "standalone") {
    importLines.push(
      '@import "tailwindcss/theme.css" layer(theme);',
      '@import "tailwindcss/utilities.css" layer(utilities) reference;',
      "",
    );
  } else if (resolved.tailwindImportMode === "entry") {
    importLines.push('@import "tailwindcss";', "");
  }

  return [
    "/*",
    " * Hover Card Motion Stylesheet (Tailwind CSS v4 @theme)",
    " * Defines Tailwind v4 --animate-* tokens and @keyframes wired via @layer components",
    " * so animations survive compiler extraction and can be swapped without modifying",
    " * the HoverCard component or hoverCardCssMotion.ts controller.",
    " *",
    ` * Utility classes: animate-${resolved.tailwindCardToken}, animate-${resolved.tailwindDescriptionToken}`,
    " */",
    "",
    ...importLines,
    "@theme static {",
    `  --animate-${resolved.tailwindCardToken}: ${resolved.cardAnimationName} ${durationMs}ms linear both paused;`,
    `  --animate-${resolved.tailwindDescriptionToken}: ${resolved.descriptionAnimationName} ${durationMs}ms linear both paused;`,
    "",
    ...renderCardKeyframes(resolved.cardAnimationName, cardStops, "  "),
    "",
    ...renderDescriptionKeyframes(resolved.descriptionAnimationName, descriptionStops, "  "),
    "}",
    "",
    "@layer components {",
    `  ${resolved.cardSelector} {`,
    `    @apply animate-${resolved.tailwindCardToken};`,
    "  }",
    "",
    `  ${resolved.descriptionSelector} {`,
    `    @apply animate-${resolved.tailwindDescriptionToken};`,
    "  }",
    "}",
    "",
  ].join("\n");
}

/**
 * Returns the standalone TypeScript source for the motion-data-free WAAPI
 * controller that drives both Plain CSS and Tailwind v4 motion stylesheets.
 */
export function generateHoverCssMotionControllerSource(): string {
  return hoverCssMotionControllerRaw.replace(/\r\n/g, "\n");
}

/**
 * Convenience helper returning both the replaceable motion stylesheet and the
 * stable standalone TypeScript controller source for a given export variant.
 */
export function generateHoverCssMotionBundle(
  input: HoverCssMotionTimelineInput,
  variant: HoverCssMotionVariant,
  options?: HoverCssMotionFormatOptions,
): HoverCssMotionBundle {
  const stylesheetSource =
    variant === "tailwind"
      ? generateHoverTailwindMotionStylesheet(input, options)
      : generateHoverCssMotionStylesheet(input, options);

  return {
    variant,
    stylesheetFilename:
      variant === "tailwind" ? "HoverCardMotion.tailwind.css" : "HoverCardMotion.css",
    stylesheetSource,
    controllerFilename: "hoverCardCssMotion.ts",
    controllerSource: generateHoverCssMotionControllerSource(),
    contract: HOVER_CSS_MOTION_CONTRACT,
  };
}
