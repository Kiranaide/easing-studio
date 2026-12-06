import gsap from "gsap";
import {
  normalizeHoverCardDocument,
  toHoverMotionConfig,
  type HoverCardDocument,
} from "./hoverCard";
import type { HoverMotionConfig } from "./hoverMotion";
import hoverMotionRaw from "./hoverMotion?raw";
import hoverMotionSamplerRaw from "./hoverMotionSampler?raw";
import { generateHoverCssMotionBundle } from "./hoverCssMotionExport";
import { generateHoverLibraryMotionSource, type HoverLibraryMotionTarget } from "./hoverLibraryMotionExport";
import { sampleHoverMotion, type HoverMotionCurve } from "./hoverMotionSampler";
import { sampleHoverExportFrames } from "./sampleHoverExportFrames";

export type HoverCardExportTargetId = "component" | "styles" | "motion" | "controller";
export type HoverCardExportFormat = "gsap" | "css" | "tailwind" | HoverLibraryMotionTarget;

export const HOVER_CARD_EXPORT_FORMATS: { id: HoverCardExportFormat; label: string }[] = [
  { id: "gsap", label: "GSAP" },
  { id: "css", label: "CSS keyframes" },
  { id: "tailwind", label: "Tailwind v4" },
  { id: "animejs", label: "Anime.js v5" },
  { id: "motion", label: "Motion for React" },
];

export type HoverCardExportLanguage = "tsx" | "css" | "ts";

export interface HoverCardExportTargetMeta {
  id: HoverCardExportTargetId;
  label: string;
  filename: string;
  language: HoverCardExportLanguage;
  description: string;
}

export interface HoverCardExportFile extends HoverCardExportTargetMeta {
  content: string;
}

export interface HoverCardExportBundle {
  files: HoverCardExportFile[];
  motionFile: HoverCardExportFile;
}

export const HOVER_CARD_EXPORT_TARGETS: readonly [
  HoverCardExportTargetMeta,
  HoverCardExportTargetMeta,
  HoverCardExportTargetMeta,
] = [
  {
    id: "component",
    label: "HoverCard.tsx",
    filename: "HoverCard.tsx",
    language: "tsx",
    description: "Runnable React component that mounts and disposes the shared GSAP motion module.",
  },
  {
    id: "styles",
    label: "HoverCard.css",
    filename: "HoverCard.css",
    language: "css",
    description: "Fixed-footprint centered card layout and rest-state styles matching runtime progress 0.",
  },
  {
    id: "motion",
    label: "hoverCardMotion.ts",
    filename: "hoverCardMotion.ts",
    language: "ts",
    description:
      "Self-contained GSAP motion module with embedded sampler math and authored tracks, replaceable without touching JSX or CSS.",
  },
] as const;

const SAMPLER_IMPORT_START_MARKER = "// __HOVER_MOTION_SAMPLER_IMPORT_START__";
const SAMPLER_IMPORT_END_MARKER = "// __HOVER_MOTION_SAMPLER_IMPORT_END__";
const CONFIG_START_MARKER = "// __HOVER_MOTION_CONFIG_START__";
const CONFIG_END_MARKER = "// __HOVER_MOTION_CONFIG_END__";

function toTsStringLiteral(value: string): string {
  return JSON.stringify(value)
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029")
    .replace(/<\//g, "<\\/");
}

function replaceMarkerBlock(
  source: string,
  startMarker: string,
  endMarker: string,
  replacement: string,
  label: string,
): string {
  const startIdx = source.indexOf(startMarker);
  const endIdx = source.indexOf(endMarker);
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    throw new Error(`hoverMotion.ts is missing ${label} substitution markers.`);
  }
  const before = source.slice(0, startIdx);
  const after = source.slice(endIdx + endMarker.length);
  return `${before}${replacement}${after}`;
}

export function formatMotionConfigBlock(config: HoverMotionConfig): string {
  const serialized = JSON.stringify(config, null, 2)
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029")
    .replace(/<\//g, "<\\/");
  return `export const DEFAULT_HOVER_MOTION_CONFIG: HoverMotionConfig = ${serialized};`;
}

export function assembleHoverCardMotionSource(
  config: HoverMotionConfig,
  motionSource: string,
  samplerSource: string,
): string {
  const normalizedMotion = motionSource.replace(/\r\n/g, "\n");
  const normalizedSampler = samplerSource.replace(/\r\n/g, "\n").trimEnd();

  const withSampler = replaceMarkerBlock(
    normalizedMotion,
    SAMPLER_IMPORT_START_MARKER,
    SAMPLER_IMPORT_END_MARKER,
    normalizedSampler,
    "sampler import",
  );

  return replaceMarkerBlock(
    withSampler,
    CONFIG_START_MARKER,
    CONFIG_END_MARKER,
    formatMotionConfigBlock(config),
    "config",
  );
}

interface ComponentMotion {
  module: string;
  create: string;
  stylesheet?: string;
}

export function generateHoverCardComponentSource(
  doc: HoverCardDocument,
  motion?: ComponentMotion,
): string {
  const normalized = normalizeHoverCardDocument(doc);
  const imageSrcLiteral = toTsStringLiteral(normalized.content.imageSrc);
  const imageAltLiteral = toTsStringLiteral(normalized.content.imageAlt);
  const descriptionLiteral = toTsStringLiteral(normalized.content.description);

  return [
    'import { useEffect, useRef } from "react";',
    'import "./HoverCard.css";',
    ...(motion
      ? [
          ...(motion.stylesheet ? [`import "./${motion.stylesheet}";`] : []),
          `import { ${motion.create} } from "./${motion.module}";`,
        ]
      : [
          'import { createHoverMotion, DEFAULT_HOVER_MOTION_CONFIG, type HoverMotionConfig } from "./hoverCardMotion";',
        ]),
    "",
    "export interface HoverCardProps {",
    "  imageSrc?: string;",
    "  imageAlt?: string;",
    "  description?: string;",
    ...(!motion ? ["  motionConfig?: HoverMotionConfig;"] : []),
    "  className?: string;",
    "}",
    "",
    `const DEFAULT_IMAGE_SRC = ${imageSrcLiteral};`,
    `const DEFAULT_IMAGE_ALT = ${imageAltLiteral};`,
    `const DEFAULT_DESCRIPTION = ${descriptionLiteral};`,
    "",
    "export function HoverCard({",
    "  imageSrc = DEFAULT_IMAGE_SRC,",
    "  imageAlt = DEFAULT_IMAGE_ALT,",
    "  description = DEFAULT_DESCRIPTION,",
    ...(!motion ? ["  motionConfig = DEFAULT_HOVER_MOTION_CONFIG,"] : []),
    "  className,",
    "}: HoverCardProps) {",
    "  const cardRef = useRef<HTMLElement | null>(null);",
    "  const imageRef = useRef<HTMLImageElement | null>(null);",
    "  const descriptionRef = useRef<HTMLParagraphElement | null>(null);",
    "",
    "  useEffect(() => {",
    "    const card = cardRef.current;",
    "    const image = imageRef.current;",
    "    const desc = descriptionRef.current;",
    "    if (!card || !image || !desc) return;",
    "",
    motion
      ? `    const controller = ${motion.create}({ card, image, description: desc });`
      : "    const controller = createHoverMotion({ card, image, description: desc }, motionConfig);",
    "",
    "    return () => {",
    "      controller.dispose();",
    "    };",
    motion ? "  }, [description]);" : "  }, [description, motionConfig]);",
    "",
    '  const anchorClassName = className ? `hover-card-anchor ${className}` : "hover-card-anchor";',
    "",
    "  return (",
    "    <div className={anchorClassName}>",
    '      <article ref={cardRef} className="hover-card" tabIndex={0}>',
    "        <img",
    "          ref={imageRef}",
    '          className="hover-card__image"',
    "          src={imageSrc}",
    "          alt={imageAlt}",
    "        />",
    '        <p ref={descriptionRef} className="hover-card__description">',
    '          <span className="hover-card__description-inner">{description}</span>',
    "        </p>",
    "      </article>",
    "    </div>",
    "  );",
    "}",
    "",
    "export default HoverCard;",
    "",
  ].join("\n");
}

export function generateHoverCardCssSource(doc: HoverCardDocument): string {
  const normalized = normalizeHoverCardDocument(doc);
  const start = normalized.growth[0] ?? { width: 220, height: 220 };
  const { padding, borderRadius } = normalized.style;

  return [
    ".hover-card-anchor {",
    `  --hc-start-width: ${start.width}px;`,
    `  --hc-start-height: ${start.height}px;`,
    `  --hc-padding: ${padding}px;`,
    `  --hc-radius: ${borderRadius}px;`,
    "  position: relative;",
    "  display: inline-block;",
    "  flex: 0 0 auto;",
    "  width: var(--hc-start-width);",
    "  height: var(--hc-start-height);",
    "  vertical-align: middle;",
    "}",
    "",
    ".hover-card {",
    "  position: absolute;",
    "  top: 50%;",
    "  left: 50%;",
    "  transform: translate(-50%, -50%);",
    "  width: var(--hc-start-width);",
    "  height: var(--hc-start-height);",
    "  box-sizing: border-box;",
    "  display: flex;",
    "  flex-direction: column;",
    "  padding: var(--hc-padding);",
    "  border-radius: var(--hc-radius);",
    "  overflow: hidden;",
    "  background: #141418;",
    "  color: #f4f4f5;",
    "  border: 1px solid rgba(255, 255, 255, 0.12);",
    "  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.28);",
    "  cursor: pointer;",
    "  z-index: 1;",
    "  outline: none;",
    "}",
    "",
    ".hover-card:hover,",
    ".hover-card:focus-within {",
    "  z-index: 10;",
    "}",
    "",
    ".hover-card:focus-visible {",
    "  box-shadow: 0 0 0 2px #ec4899, 0 14px 36px rgba(0, 0, 0, 0.28);",
    "}",
    "",
    ".hover-card__image {",
    "  display: block;",
    "  width: 100%;",
    "  flex: 1 1 0%;",
    "  min-height: 0;",
    "  object-fit: cover;",
    "  border-radius: max(0px, calc(var(--hc-radius) - var(--hc-padding) * 0.45));",
    "  user-select: none;",
    "  pointer-events: none;",
    "}",
    "",
    ".hover-card__description {",
    "  flex: 0 0 auto;",
    "  margin: 0;",
    "  height: 0;",
    "  margin-top: 0;",
    "  opacity: 0;",
    "  overflow: hidden;",
    "  pointer-events: none;",
    '  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;',
    "  font-size: 0.875rem;",
    "  line-height: 1.45;",
    "  color: rgba(244, 244, 245, 0.88);",
    "}",
    "",
    ".hover-card__description-inner { display: block; }",
    "",
  ].join("\n");
}

export function generateHoverCardMotionSource(doc: HoverCardDocument): string {
  const config = toHoverMotionConfig(doc);
  return assembleHoverCardMotionSource(config, hoverMotionRaw, hoverMotionSamplerRaw);
}

function sampleHoverCardExport(config: HoverMotionConfig) {
  const times: number[] = [];
  type TimingKey = { at: number; curve?: HoverMotionCurve; slice?: { curve: HoverMotionCurve; u0: number; u1: number } };
  const addTrackTimes = (track: readonly TimingKey[], start: number, end: number) => {
    for (const [index, key] of track.entries()) {
      const at = start + key.at * (end - start);
      times.push(at);
      const next = track[index + 1];
      const curve = key.slice?.curve ?? key.curve;
      if (!next || curve?.kind !== "bezier") continue;
      const from = key.slice?.u0 ?? 0;
      const to = key.slice?.u1 ?? 1;
      const span = (next.at - key.at) * (end - start);
      for (const point of curve.points) {
        if (point.x > from && point.x < to) {
          times.push(at + (point.x - from) / (to - from) * span);
        }
      }
    }
  };
  addTrackTimes(config.growth, 0, 1);
  for (const track of Object.values(config.reveal.tracks)) {
    addTrackTimes(track, config.reveal.start, config.reveal.end);
  }
  const eases = new Map<string, (progress: number) => number>();
  const fallback = (ease: string, progress: number) => {
    const fn = eases.get(ease) ?? gsap.parseEase(ease);
    if (typeof fn !== "function") return progress;
    eases.set(ease, fn);
    return fn(progress);
  };
  return {
    durationMs: config.durationMs,
    frames: sampleHoverExportFrames((at) => {
      const { width, height, opacity, offsetY, revealHeight, gap } = sampleHoverMotion(config, at, fallback);
      return { width, height, opacity, offsetY, heightFraction: revealHeight, gap };
    }, times),
  };
}

export function exportHoverCard(
  doc: HoverCardDocument,
  format: HoverCardExportFormat = "gsap",
): HoverCardExportBundle {
  const normalized = normalizeHoverCardDocument(doc);
  const [componentMeta, stylesMeta, motionMeta] = HOVER_CARD_EXPORT_TARGETS;

  const timeline = format === "gsap" ? null : sampleHoverCardExport(toHoverMotionConfig(normalized));
  const cssMotion = (format === "css" || format === "tailwind") && timeline
    ? generateHoverCssMotionBundle(timeline, format)
    : undefined;
  const componentFile: HoverCardExportFile = {
    ...componentMeta,
    description: "React component with hover and keyboard-focus playback.",
    content: generateHoverCardComponentSource(normalized, cssMotion && {
      module: cssMotion.controllerFilename.replace(/\.ts$/, ""),
      create: "createHoverCssMotion",
      stylesheet: cssMotion.stylesheetFilename,
    }),
  };
  const stylesFile: HoverCardExportFile = {
    ...stylesMeta,
    content: generateHoverCardCssSource(normalized),
  };

  if (!cssMotion) {
    const library = format === "animejs" || format === "motion" ? format : null;
    const description = library === "animejs"
      ? "Standalone Anime.js v5 motion module. Install animejs@^5 to play the card."
      : library === "motion"
        ? "Standalone motion module. Install motion to play the card with Motion for React."
        : motionMeta.description;
    const content = library && timeline
      ? generateHoverLibraryMotionSource(library, timeline)
      : generateHoverCardMotionSource(normalized);
    const motionFile = { ...motionMeta, description, content };
    return { files: [componentFile, stylesFile, motionFile], motionFile };
  }
  const motionFile: HoverCardExportFile = {
    id: "motion",
    label: cssMotion.stylesheetFilename,
    filename: cssMotion.stylesheetFilename,
    language: "css",
    description: format === "tailwind"
      ? "Tailwind v4 animation tokens and keyframes. Compile this stylesheet with Tailwind v4."
      : "CSS keyframes for card growth and description reveal.",
    content: cssMotion.stylesheetSource,
  };
  const controller: HoverCardExportFile = {
    id: "controller",
    label: cssMotion.controllerFilename,
    filename: cssMotion.controllerFilename,
    language: "ts",
    description: "Web Animations controller for hover, keyboard focus, and interrupted reversal.",
    content: cssMotion.controllerSource,
  };
  return { files: [componentFile, stylesFile, motionFile, controller], motionFile };
}
