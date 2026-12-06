import { HOVER_CSS_MOTION_CONTRACT } from "./hoverCssMotionController";
import controllerSource from "./hoverCssMotionController?raw";
import type { HoverExportFrame } from "./sampleHoverExportFrames";

const {
  cardAnimationName,
  cardClass,
  descriptionAnimationName,
  descriptionClass,
  descriptionHeightVar,
} = HOVER_CSS_MOTION_CONTRACT;

interface HoverCssMotionTimeline {
  durationMs: number;
  frames: readonly HoverExportFrame[];
}

function keyframes(
  name: string,
  frames: readonly HoverExportFrame[],
  declarations: (frame: HoverExportFrame) => string[],
  indent = "",
): string {
  const stops = frames.map((frame) => [
    `${indent}  ${frame.at * 100}% {`,
    ...declarations(frame).map((declaration) => `${indent}    ${declaration}`),
    `${indent}  }`,
  ].join("\n"));
  return [`${indent}@keyframes ${name} {`, ...stops, `${indent}}`].join("\n");
}

function motionKeyframes(frames: readonly HoverExportFrame[], indent?: string): string[] {
  return [
    keyframes(cardAnimationName, frames, ({ width, height }) => [
      `width: ${width}px;`,
      `height: ${height}px;`,
    ], indent),
    keyframes(descriptionAnimationName, frames, (frame) => [
      `opacity: ${frame.opacity};`,
      `margin-top: ${frame.gap}px;`,
      `height: calc(var(${descriptionHeightVar}, 0px) * ${frame.heightFraction});`,
      `transform: translateY(${frame.offsetY}px);`,
      `pointer-events: ${frame.opacity > 0.02 && frame.heightFraction > 0.02 ? "auto" : "none"};`,
    ], indent),
  ];
}

export function generateHoverCssMotionBundle(
  { durationMs, frames }: HoverCssMotionTimeline,
  variant: "css" | "tailwind",
) {
  const timing = `${durationMs}ms linear both paused`;
  const tailwind = variant === "tailwind";
  const stylesheet = tailwind
    ? [
        '@import "tailwindcss/theme.css" layer(theme);',
        '@import "tailwindcss/utilities.css" layer(utilities) reference;',
        "",
        "@theme static {",
        `  --animate-${cardAnimationName}: ${cardAnimationName} ${timing};`,
        `  --animate-${descriptionAnimationName}: ${descriptionAnimationName} ${timing};`,
        "",
        ...motionKeyframes(frames, "  "),
        "}",
        "",
        "@layer components {",
        `  .${cardClass} { @apply animate-${cardAnimationName}; }`,
        `  .${descriptionClass} { @apply animate-${descriptionAnimationName}; }`,
        "}",
      ]
    : [
        ...motionKeyframes(frames),
        "",
        `.${cardClass} { animation: ${cardAnimationName} ${timing}; }`,
        `.${descriptionClass} { animation: ${descriptionAnimationName} ${timing}; }`,
      ];

  return {
    stylesheetFilename: tailwind ? "HoverCardMotion.tailwind.css" : "HoverCardMotion.css",
    stylesheetSource: [...stylesheet, ""].join("\n"),
    controllerFilename: "hoverCardCssMotion.ts",
    controllerSource: controllerSource.replace(/\r\n/g, "\n"),
  };
}
