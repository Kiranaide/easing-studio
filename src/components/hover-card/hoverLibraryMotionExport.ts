import {
  HOVER_LIBRARY_ANIMEJS_FACTORY,
  HOVER_LIBRARY_ANIMEJS_HEADER,
  HOVER_LIBRARY_MOTION_FACTORY,
  HOVER_LIBRARY_MOTION_HEADER,
  HOVER_LIBRARY_SHARED_TYPES_AND_HELPERS,
} from "./hoverLibraryMotionRuntimeTemplates";
import type { HoverExportFrame } from "./sampleHoverExportFrames";

export type HoverLibraryMotionTarget = "animejs" | "motion";

interface HoverLibraryMotionTimeline {
  durationMs: number;
  frames: readonly HoverExportFrame[];
}

export function generateHoverLibraryMotionSource(
  library: HoverLibraryMotionTarget,
  { durationMs, frames }: HoverLibraryMotionTimeline,
): string {
  const anime = library === "animejs";
  return [
    anime ? HOVER_LIBRARY_ANIMEJS_HEADER : HOVER_LIBRARY_MOTION_HEADER,
    HOVER_LIBRARY_SHARED_TYPES_AND_HELPERS,
    "export const DEFAULT_HOVER_MOTION_CONFIG: HoverMotionConfig = {",
    `  durationMs: ${durationMs},`,
    "  frames: [",
    ...frames.map((frame) => `    ${JSON.stringify(frame)},`),
    "  ],",
    "};",
    anime ? HOVER_LIBRARY_ANIMEJS_FACTORY : HOVER_LIBRARY_MOTION_FACTORY,
    "",
  ].join("\n");
}
