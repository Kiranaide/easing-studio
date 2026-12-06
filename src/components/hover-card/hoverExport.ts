import {
  normalizeHoverCardDocument,
  toHoverMotionConfig,
  type HoverCardDocument,
} from "./hoverCard";
import type { HoverMotionConfig } from "./hoverMotion";
import hoverMotionRaw from "./hoverMotion?raw";

export type HoverCardExportTargetId = "component" | "styles" | "motion";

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
  files: [HoverCardExportFile, HoverCardExportFile, HoverCardExportFile];
  filesById: Record<HoverCardExportTargetId, HoverCardExportFile>;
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
    description: "Standalone GSAP motion module with embedded timings, replaceable without touching JSX or CSS.",
  },
] as const;

const CONFIG_START_MARKER = "// __HOVER_MOTION_CONFIG_START__";
const CONFIG_END_MARKER = "// __HOVER_MOTION_CONFIG_END__";

function toTsStringLiteral(value: string): string {
  return JSON.stringify(value)
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029")
    .replace(/<\//g, "<\\/");
}

function formatMotionConfigBlock(config: HoverMotionConfig): string {
  return [
    "export const DEFAULT_HOVER_MOTION_CONFIG: HoverMotionConfig = {",
    `  durationMs: ${config.durationMs},`,
    `  gap: ${config.gap},`,
    "  growth: {",
    `    start: { width: ${config.growth.start.width}, height: ${config.growth.start.height} },`,
    `    checkpoint: { width: ${config.growth.checkpoint.width}, height: ${config.growth.checkpoint.height}, at: ${config.growth.checkpoint.at} },`,
    `    end: { width: ${config.growth.end.width}, height: ${config.growth.end.height} },`,
    `    easeIn: ${toTsStringLiteral(config.growth.easeIn)},`,
    `    easeOut: ${toTsStringLiteral(config.growth.easeOut)},`,
    "  },",
    "  reveal: {",
    `    start: ${config.reveal.start},`,
    `    end: ${config.reveal.end},`,
    `    ease: ${toTsStringLiteral(config.reveal.ease)},`,
    `    offsetY: ${config.reveal.offsetY},`,
    "  },",
    "};",
  ].join("\n");
}

export function generateHoverCardComponentSource(doc: HoverCardDocument): string {
  const normalized = normalizeHoverCardDocument(doc);
  const imageSrcLiteral = toTsStringLiteral(normalized.content.imageSrc);
  const imageAltLiteral = toTsStringLiteral(normalized.content.imageAlt);
  const descriptionLiteral = toTsStringLiteral(normalized.content.description);

  return [
    'import { useEffect, useRef } from "react";',
    'import "./HoverCard.css";',
    "import {",
    "  createHoverMotion,",
    "  DEFAULT_HOVER_MOTION_CONFIG,",
    "  type HoverMotionConfig,",
    '} from "./hoverCardMotion";',
    "",
    "export interface HoverCardProps {",
    "  imageSrc?: string;",
    "  imageAlt?: string;",
    "  description?: string;",
    "  motionConfig?: HoverMotionConfig;",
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
    "  motionConfig = DEFAULT_HOVER_MOTION_CONFIG,",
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
    "    const controller = createHoverMotion(",
    "      { card, image, description: desc },",
    "      motionConfig,",
    "      { attachHover: true },",
    "    );",
    "",
    "    return () => {",
    "      controller.dispose();",
    "    };",
    "  }, [motionConfig]);",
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
    "          {description}",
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
  const { start } = normalized.growth;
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
  ].join("\n");
}

export function generateHoverCardMotionSource(doc: HoverCardDocument): string {
  const config = toHoverMotionConfig(doc);
  const normalizedRaw = hoverMotionRaw.replace(/\r\n/g, "\n");
  const startIdx = normalizedRaw.indexOf(CONFIG_START_MARKER);
  const endIdx = normalizedRaw.indexOf(CONFIG_END_MARKER);

  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    throw new Error("hoverMotion.ts is missing config substitution markers.");
  }

  const before = normalizedRaw.slice(0, startIdx);
  const after = normalizedRaw.slice(endIdx + CONFIG_END_MARKER.length);
  const configBlock = formatMotionConfigBlock(config);

  return `${before}${configBlock}${after}`;
}

export function exportHoverCard(doc: HoverCardDocument): HoverCardExportBundle {
  const normalized = normalizeHoverCardDocument(doc);
  const [componentMeta, stylesMeta, motionMeta] = HOVER_CARD_EXPORT_TARGETS;

  const componentFile: HoverCardExportFile = {
    ...componentMeta,
    content: generateHoverCardComponentSource(normalized),
  };

  const stylesFile: HoverCardExportFile = {
    ...stylesMeta,
    content: generateHoverCardCssSource(normalized),
  };

  const motionFile: HoverCardExportFile = {
    ...motionMeta,
    content: generateHoverCardMotionSource(normalized),
  };

  return {
    files: [componentFile, stylesFile, motionFile],
    filesById: {
      component: componentFile,
      styles: stylesFile,
      motion: motionFile,
    },
    motionFile,
  };
}
