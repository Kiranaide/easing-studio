import type { MotionProject } from "./motionDocument";
import {
  compileMotionExportIr,
  toCamelCaseName,
  toKebabCaseName,
  toPascalCaseComponentName,
  type IrAsset,
  type IrEaseDefinition,
  type IrKeyframe,
  type IrNode,
  type IrPathNode,
  type MotionExportIr,
  type MotionExportOptions,
  type MotionExportTrigger,
} from "./motionExportIr";

export {
  toCamelCaseName,
  toKebabCaseName,
  toPascalCaseComponentName,
  type MotionExportOptions,
  type MotionExportTrigger,
};

export type MotionExportFormat = "react" | "gsap" | "css" | "motion" | "html";
export type MotionExportFileId = "component" | "motion" | "styles" | "html" | `asset-${string}`;
export type MotionExportLanguage = "tsx" | "ts" | "css" | "html" | "svg" | "binary";

export const MOTION_EXPORT_FORMATS: readonly { id: MotionExportFormat; label: string }[] = [
  { id: "react", label: "React (Self-Contained)" },
  { id: "gsap", label: "GSAP" },
  { id: "css", label: "CSS Keyframes" },
  { id: "motion", label: "Motion for React" },
  { id: "html", label: "Standalone HTML" },
] as const;

export const MOTION_EXPORT_TRIGGERS: readonly { id: MotionExportTrigger; label: string }[] = [
  { id: "mount", label: "On mount" },
  { id: "hover", label: "On hover" },
  { id: "in-view", label: "In view" },
] as const;

export interface MotionExportFile {
  id: MotionExportFileId;
  label: string;
  filename: string;
  language: MotionExportLanguage;
  description: string;
  content: string;
  binaryBytes?: Uint8Array;
}

export interface MotionExportDiagnostic {
  level: "info" | "warning";
  message: string;
}

export interface MotionExportBundle {
  compId: string;
  compName: string;
  componentName: string;
  files: MotionExportFile[];
  primaryFile: MotionExportFile;
  diagnostics: MotionExportDiagnostic[];
}

function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029")
    .replace(/<\//g, "<\\/");
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function pct(offset: number): string {
  return `${round3(offset * 100)}%`;
}

function toConstPrefix(componentName: string): string {
  return componentName.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase();
}

function assetVarName(asset: IrAsset): string {
  return `${asset.id.replace(/[^a-zA-Z0-9]/g, "")}Url`;
}

function walkNodes(nodes: readonly IrNode[], visit: (node: IrNode) => void): void {
  for (const node of nodes) {
    visit(node);
    if (node.kind === "group") {
      walkNodes(node.children, visit);
    }
  }
}

function buildAssetFiles(ir: MotionExportIr): MotionExportFile[] {
  if (ir.inlineAssets || ir.assets.length === 0) return [];
  return ir.assets.map((asset) => {
    const isSvg = asset.mimeType === "image/svg+xml";
    return {
      id: `asset-${asset.id}` as MotionExportFileId,
      label: asset.filename,
      filename: asset.filename,
      language: isSvg ? "svg" : "binary",
      description: `Extracted ${asset.mimeType} asset referenced by "${ir.compName}".`,
      content: asset.textContent ?? asset.dataUri,
      ...(asset.binaryBytes ? { binaryBytes: asset.binaryBytes } : {}),
    };
  });
}

function buildAssetImports(ir: MotionExportIr): string {
  if (ir.inlineAssets || ir.assets.length === 0) return "";
  return (
    ir.assets
      .map((asset) => `import ${assetVarName(asset)} from ${safeJson(asset.importPath)};`)
      .join("\n") + "\n"
  );
}

function resolveImageHrefExpr(node: Extract<IrNode, { kind: "image" }>, ir: MotionExportIr): string {
  if (!ir.inlineAssets && node.assetId) {
    const asset = ir.assets.find((a) => a.id === node.assetId);
    if (asset) return `{${assetVarName(asset)}}`;
  }
  return `{${safeJson(node.href)}}`;
}

/* ---------- Shared Base CSS ---------- */

function generateBaseCss(ir: MotionExportIr): string {
  const k = ir.kebabName;
  return `.${k}-root {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  max-width: ${ir.width}px;
  aspect-ratio: ${ir.width} / ${ir.height};
  overflow: hidden;
  border-radius: 12px;
  background: ${ir.background};
}

.${k}-svg {
  display: block;
  width: 100%;
  height: 100%;
}

.${k}-node {
  transform-box: view-box;
  transform-origin: 0 0;
}
`;
}

/* ---------- Shared Static SVG JSX Renderer ---------- */

function renderStaticSvgDefsJsx(ir: MotionExportIr, indent: string): string {
  if (ir.defs.length === 0) return "";
  const items = ir.defs
    .map((def) => `${indent}  <path id=${safeJson(def.id)} d=${safeJson(def.d)} />`)
    .join("\n");
  return `${indent}<defs>\n${items}\n${indent}</defs>\n`;
}

function renderSvgNodeJsx(node: IrNode, ir: MotionExportIr, indent: string): string {
  const k = ir.kebabName;
  const hiddenAtRest = !node.alwaysVisible && node.visibleStartMs > 1;
  const styleParts: string[] = [`transform: ${safeJson(node.baseCssTransform)}`];
  if (node.baseOpacity !== 1) styleParts.push(`opacity: ${node.baseOpacity}`);
  if (hiddenAtRest) styleParts.push('visibility: "hidden"');
  const styleAttr = `style={{ ${styleParts.join(", ")} }}`;

  if (node.kind === "group") {
    const children = node.children.map((child) => renderSvgNodeJsx(child, ir, `${indent}  `)).join("\n");
    return `${indent}<g data-motion-id=${safeJson(node.domId)} className="${k}-node" ${styleAttr}>\n${children}\n${indent}</g>`;
  }

  if (node.kind === "path") {
    if (node.defId) {
      return `${indent}<g data-motion-id=${safeJson(node.domId)} className="${k}-node" ${styleAttr}>
${indent}  <use data-motion-shape=${safeJson(node.domId)} href=${safeJson(`#${node.defId}`)} fill=${safeJson(node.fill)} stroke=${safeJson(node.stroke)} strokeWidth={${node.strokeWidth}} strokeLinejoin="round" strokeLinecap="round" />
${indent}</g>`;
    }
    return `${indent}<g data-motion-id=${safeJson(node.domId)} className="${k}-node" ${styleAttr}>
${indent}  <path data-motion-shape=${safeJson(node.domId)} d=${safeJson(node.d)} fill=${safeJson(node.fill)} stroke=${safeJson(node.stroke)} strokeWidth={${node.strokeWidth}} strokeLinejoin="round" strokeLinecap="round" />
${indent}</g>`;
  }

  if (node.kind === "text") {
    const lines = node.text.split("\n");
    const lineStep = round3(node.fontSize * node.lineHeight);
    const startY = round3(-((lines.length - 1) * lineStep) / 2);
    const tspans = lines
      .map(
        (line, idx) =>
          `${indent}    <tspan x={0} dy={${idx === 0 ? 0 : lineStep}}>${line ? `{${safeJson(line)}}` : '{" "}'}</tspan>`,
      )
      .join("\n");
    return `${indent}<g data-motion-id=${safeJson(node.domId)} className="${k}-node" ${styleAttr}>
${indent}  <text data-motion-shape=${safeJson(node.domId)} x={0} y={${startY}} textAnchor=${safeJson(node.textAnchor)} dominantBaseline="central" fill=${safeJson(node.fill)} stroke=${safeJson(node.stroke)} strokeWidth={${node.strokeWidth}} fontFamily=${safeJson(node.fontFamily)} fontSize={${node.fontSize}} fontWeight={${node.fontWeight}} letterSpacing={${node.letterSpacing}}>
${tspans}
${indent}  </text>
${indent}</g>`;
  }

  return `${indent}<g data-motion-id=${safeJson(node.domId)} className="${k}-node" ${styleAttr}>
${indent}  <image href=${resolveImageHrefExpr(node, ir)} x={0} y={0} width={${node.width}} height={${node.height}} preserveAspectRatio="none" />
${indent}</g>`;
}

/* ---------- WAAPI Track Compiler (React + Standalone HTML) ---------- */

interface WaapiTrackEntry {
  domId: string;
  target: "node" | "shape";
  keyframes: Array<Record<string, string | number>>;
}

interface PathMorphEntry {
  domId: string;
  keys: Array<{ offset: number; d: string; easeCss: string }>;
}

function buildVisibilityWaapiTrack(node: IrNode, durationMs: number): WaapiTrackEntry | null {
  if (node.alwaysVisible) return null;
  const start = round3(node.visibleStartMs / durationMs);
  const end = round3(node.visibleEndMs / durationMs);
  const frames: Array<Record<string, string | number>> = [];
  if (start > 0) {
    frames.push({ offset: 0, visibility: "hidden", easing: "step-end" });
  }
  frames.push({ offset: start, visibility: "visible", easing: "step-end" });
  if (end < 1) {
    frames.push({ offset: end, visibility: "hidden", easing: "step-end" });
    frames.push({ offset: 1, visibility: "hidden" });
  } else {
    frames.push({ offset: 1, visibility: "visible" });
  }
  return { domId: node.domId, target: "node", keyframes: frames };
}

function trackToWaapiKeyframes<T extends string | number>(
  prop: string,
  track: readonly IrKeyframe<T>[],
  eases: Record<string, IrEaseDefinition>,
): Array<Record<string, string | number>> {
  return track.map((kf, idx) => {
    const frame: Record<string, string | number> = { offset: kf.offset, [prop]: kf.value };
    if (idx < track.length - 1 && kf.easeId) {
      const easeCss = eases[kf.easeId]?.css;
      if (easeCss && easeCss !== "linear") {
        frame.easing = easeCss;
      }
    }
    return frame;
  });
}

function collectWaapiData(ir: MotionExportIr): {
  tracks: WaapiTrackEntry[];
  morphs: PathMorphEntry[];
} {
  const tracks: WaapiTrackEntry[] = [];
  const morphs: PathMorphEntry[] = [];

  walkNodes(ir.nodes, (node) => {
    const vis = buildVisibilityWaapiTrack(node, ir.durationMs);
    if (vis) tracks.push(vis);

    if (node.transformTrack.length >= 2) {
      tracks.push({
        domId: node.domId,
        target: "node",
        keyframes: trackToWaapiKeyframes("transform", node.transformTrack, ir.eases),
      });
    }
    if (node.opacityTrack.length >= 2) {
      tracks.push({
        domId: node.domId,
        target: "node",
        keyframes: trackToWaapiKeyframes("opacity", node.opacityTrack, ir.eases),
      });
    }
    if (node.kind === "path" || node.kind === "text") {
      if (node.fillTrack.length >= 2) {
        tracks.push({
          domId: node.domId,
          target: "shape",
          keyframes: trackToWaapiKeyframes("fill", node.fillTrack, ir.eases),
        });
      }
      if (node.strokeTrack.length >= 2) {
        tracks.push({
          domId: node.domId,
          target: "shape",
          keyframes: trackToWaapiKeyframes("stroke", node.strokeTrack, ir.eases),
        });
      }
      if (node.strokeWidthTrack.length >= 2) {
        tracks.push({
          domId: node.domId,
          target: "shape",
          keyframes: trackToWaapiKeyframes("strokeWidth", node.strokeWidthTrack, ir.eases),
        });
      }
    }
    if (node.kind === "path" && node.pathTrack.length >= 2) {
      morphs.push({
        domId: node.domId,
        keys: node.pathTrack.map((kf) => ({
          offset: kf.offset,
          d: kf.d,
          easeCss: kf.easeId ? ir.eases[kf.easeId]?.css ?? "linear" : "linear",
        })),
      });
    }
  });

  return { tracks, morphs };
}

const PATH_INTERPOLATOR_SNIPPET = `function parsePathNumbers(d: string): { template: string[]; nums: number[] } {
  const nums: number[] = [];
  const template = d.split(/(-?\\d*\\.?\\d+(?:e[-+]?\\d+)?)/gi).map((part, idx) => {
    if (idx % 2 === 1) {
      nums.push(Number(part));
      return "";
    }
    return part;
  });
  return { template, nums };
}

function interpolatePathD(a: string, b: string, t: number): string {
  const pa = parsePathNumbers(a);
  const pb = parsePathNumbers(b);
  if (pa.nums.length !== pb.nums.length) return t < 0.5 ? a : b;
  let out = "";
  let ni = 0;
  for (let i = 0; i < pa.template.length; i++) {
    out += i % 2 === 1 ? String(Math.round((pa.nums[ni] + (pb.nums[ni] - pa.nums[ni]) * t) * 100) / 100) : pa.template[i];
    if (i % 2 === 1) ni++;
  }
  return out;
}`;

/* ---------- 1. React (Self-Contained WAAPI) ---------- */

function generateReactMotionModule(ir: MotionExportIr): string {
  const cPrefix = toConstPrefix(ir.componentName);
  const { tracks, morphs } = collectWaapiData(ir);

  return `// Auto-generated from Motion Studio (${ir.compName}) — analytical WAAPI tracks
export interface MotionWaapiTrack {
  domId: string;
  target: "node" | "shape";
  keyframes: Keyframe[];
}

export interface ${ir.componentName}MotionController {
  play: () => void;
  pause: () => void;
  seek: (progress: number) => void;
  setSpeed: (speed: number) => void;
  dispose: () => void;
}

export const ${cPrefix}_DURATION_MS = ${ir.durationMs};

export const ${cPrefix}_TRACKS: MotionWaapiTrack[] = ${safeJson(tracks)};
${morphs.length > 0 ? `\nexport const ${cPrefix}_MORPHS = ${safeJson(morphs)};\n\n${PATH_INTERPOLATOR_SNIPPET}\n` : ""}
export function attach${ir.componentName}Motion(
  svg: SVGSVGElement,
  options: { loop?: boolean; speed?: number; autoPlay?: boolean } = {},
): ${ir.componentName}MotionController {
  const { loop = true, speed = 1, autoPlay = true } = options;
  const animations: Animation[] = [];

  for (const track of ${cPrefix}_TRACKS) {
    const attr = track.target === "shape" ? "data-motion-shape" : "data-motion-id";
    const el = svg.querySelector<SVGElement>(\`[\${attr}="\${track.domId}"]\`);
    if (!el || typeof el.animate !== "function") continue;
    const anim = el.animate(track.keyframes, {
      duration: ${cPrefix}_DURATION_MS,
      iterations: loop ? Infinity : 1,
      fill: "both",
    });
    anim.playbackRate = Math.max(0.05, speed);
    if (!autoPlay) {
      anim.pause();
      anim.currentTime = 0;
    }
    animations.push(anim);
  }
${
  morphs.length > 0
    ? `
  const morphEls = ${cPrefix}_MORPHS.map((m) => ({
    el: svg.querySelector<SVGPathElement>(\`[data-motion-shape="\${m.domId}"]\`),
    keys: m.keys,
  }));
  let rafId = 0;
  let playingMorph = autoPlay;
  let speedMorph = Math.max(0.05, speed);
  let elapsedMorph = 0;
  let lastNow = performance.now();

  const applyMorphAt = (progress: number) => {
    const p = Math.max(0, Math.min(1, progress));
    for (const item of morphEls) {
      if (!item.el || item.keys.length < 2) continue;
      let seg = item.keys.length - 2;
      for (let i = 0; i < item.keys.length - 1; i++) {
        if (p <= item.keys[i + 1].offset) {
          seg = i;
          break;
        }
      }
      const k0 = item.keys[seg];
      const k1 = item.keys[seg + 1];
      const span = Math.max(1e-6, k1.offset - k0.offset);
      const localT = Math.max(0, Math.min(1, (p - k0.offset) / span));
      item.el.setAttribute("d", interpolatePathD(k0.d, k1.d, localT));
    }
  };

  const tickMorph = (now: number) => {
    if (!playingMorph) return;
    const dt = Math.min(100, Math.max(0, now - lastNow)) * speedMorph;
    lastNow = now;
    elapsedMorph += dt;
    if (elapsedMorph >= ${cPrefix}_DURATION_MS) {
      elapsedMorph = loop ? elapsedMorph % ${cPrefix}_DURATION_MS : ${cPrefix}_DURATION_MS;
    }
    applyMorphAt(elapsedMorph / ${cPrefix}_DURATION_MS);
    if (loop || elapsedMorph < ${cPrefix}_DURATION_MS) {
      rafId = requestAnimationFrame(tickMorph);
    }
  };
  applyMorphAt(0);
  if (autoPlay) rafId = requestAnimationFrame(tickMorph);
`
    : ""
}
  return {
    play: () => {
      for (const a of animations) a.play();${
        morphs.length > 0
          ? "\n      playingMorph = true;\n      lastNow = performance.now();\n      rafId = requestAnimationFrame(tickMorph);"
          : ""
      }
    },
    pause: () => {
      for (const a of animations) a.pause();${
        morphs.length > 0 ? "\n      playingMorph = false;\n      cancelAnimationFrame(rafId);" : ""
      }
    },
    seek: (progress: number) => {
      const clamped = Math.max(0, Math.min(1, progress));
      const t = clamped * ${cPrefix}_DURATION_MS;
      for (const a of animations) {
        a.pause();
        a.currentTime = t;
      }${
        morphs.length > 0
          ? "\n      playingMorph = false;\n      cancelAnimationFrame(rafId);\n      elapsedMorph = t;\n      applyMorphAt(clamped);"
          : ""
      }
    },
    setSpeed: (nextSpeed: number) => {
      const rate = Math.max(0.05, nextSpeed);
      for (const a of animations) a.playbackRate = rate;${
        morphs.length > 0 ? "\n      speedMorph = rate;" : ""
      }
    },
    dispose: () => {
      for (const a of animations) a.cancel();${
        morphs.length > 0 ? "\n      playingMorph = false;\n      cancelAnimationFrame(rafId);" : ""
      }
    },
  };
}
`;
}

function generateReactComponent(ir: MotionExportIr): string {
  const defsMarkup = renderStaticSvgDefsJsx(ir, "        ");
  const nodesMarkup = ir.nodes.map((node) => renderSvgNodeJsx(node, ir, "        ")).join("\n");
  const assetImports = buildAssetImports(ir);

  return `import { useEffect, useRef, useState, type CSSProperties } from "react";
${assetImports}import { attach${ir.componentName}Motion, type ${ir.componentName}MotionController } from "./${ir.camelName}Motion";
import "./${ir.componentName}.css";

export interface ${ir.componentName}Props {
  trigger?: "mount" | "hover" | "in-view";
  playing?: boolean;
  loop?: boolean;
  speed?: number;
  /** Controlled normalized progress in [0, 1]. Overrides internal playback when provided. */
  progress?: number;
  reducedMotion?: "user" | "always" | "never";
  className?: string;
  style?: CSSProperties;
}

export function ${ir.componentName}({
  trigger = ${safeJson(ir.trigger)},
  playing = true,
  loop = true,
  speed = 1,
  progress,
  reducedMotion = "user",
  className,
  style,
}: ${ir.componentName}Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const controllerRef = useRef<${ir.componentName}MotionController | null>(null);
  const [hovered, setHovered] = useState(false);
  const [inView, setInView] = useState(trigger !== "in-view");
  const [prefersReduced, setPrefersReduced] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setPrefersReduced(mq.matches);
    const onChange = () => setPrefersReduced(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (trigger !== "in-view" || !rootRef.current || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => setInView(Boolean(entry?.isIntersecting)),
      { threshold: 0.2 },
    );
    observer.observe(rootRef.current);
    return () => observer.disconnect();
  }, [trigger]);

  const isReduced = reducedMotion === "always" || (reducedMotion === "user" && prefersReduced);
  const shouldPlay =
    !isReduced &&
    progress === undefined &&
    playing &&
    (trigger === "mount" || (trigger === "hover" ? hovered : inView));

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const controller = attach${ir.componentName}Motion(svg, {
      loop,
      speed,
      autoPlay: shouldPlay,
    });
    controllerRef.current = controller;
    if (progress !== undefined) {
      controller.seek(progress);
    } else if (isReduced) {
      controller.seek(0);
    }
    return () => {
      controller.dispose();
      controllerRef.current = null;
    };
  }, [loop]);

  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller) return;
    controller.setSpeed(speed);
    if (progress !== undefined) {
      controller.seek(progress);
    } else if (isReduced) {
      controller.seek(0);
    } else if (shouldPlay) {
      controller.play();
    } else {
      controller.pause();
    }
  }, [isReduced, progress, shouldPlay, speed]);

  return (
    <div
      ref={rootRef}
      className={[${safeJson(`${ir.kebabName}-root`)}, className].filter(Boolean).join(" ")}
      style={style}
      onPointerEnter={trigger === "hover" ? () => setHovered(true) : undefined}
      onPointerLeave={trigger === "hover" ? () => setHovered(false) : undefined}
    >
      <svg
        ref={svgRef}
        className="${ir.kebabName}-svg"
        viewBox="0 0 ${ir.width} ${ir.height}"
        role="img"
        aria-label=${safeJson(ir.compName)}
      >
${defsMarkup}        <rect width={${ir.width}} height={${ir.height}} fill=${safeJson(ir.background)} />
${nodesMarkup}
      </svg>
    </div>
  );
}
`;
}

/* ---------- 2. GSAP (Native Timeline + CustomEase) ---------- */

function generateGsapMotionModule(ir: MotionExportIr): string {
  const customEases = Object.values(ir.eases).filter((e) => !e.isLinear && e.gsapSvgPath);
  const durationSec = round3(ir.durationMs / 1000);
  const timelineSteps: string[] = [];

  const emitTrackTweens = <T extends string | number>(
    domId: string,
    attrName: "data-motion-id" | "data-motion-shape",
    gsapProp: string,
    track: readonly IrKeyframe<T>[],
    isAttr = false,
  ) => {
    if (track.length < 2) return;
    const sel = `[${attrName}="${domId}"]`;
    for (let i = 0; i < track.length - 1; i++) {
      const curr = track[i];
      const next = track[i + 1];
      const segDur = round3((next.timeMs - curr.timeMs) / 1000);
      const startSec = round3(curr.timeMs / 1000);
      if (segDur <= 0) continue;
      const easeExpr = curr.easeId ? ir.eases[curr.easeId]?.gsapEaseExpr ?? '"none"' : '"none"';
      const propPayload = isAttr
        ? `attr: { ${gsapProp}: ${safeJson(next.value)} }`
        : `${gsapProp}: ${safeJson(next.value)}`;
      if (i === 0) {
        const initPayload = isAttr
          ? `attr: { ${gsapProp}: ${safeJson(curr.value)} }`
          : `${gsapProp}: ${safeJson(curr.value)}`;
        timelineSteps.push(`    tl.set(${safeJson(sel)}, { ${initPayload} }, 0);`);
      }
      timelineSteps.push(
        `    tl.to(${safeJson(sel)}, { ${propPayload}, duration: ${segDur}, ease: ${easeExpr} }, ${startSec});`,
      );
    }
  };

  walkNodes(ir.nodes, (node) => {
    if (!node.alwaysVisible) {
      const sel = `[data-motion-id="${node.domId}"]`;
      const startSec = round3(node.visibleStartMs / 1000);
      const endSec = round3(node.visibleEndMs / 1000);
      if (startSec > 0) {
        timelineSteps.push(`    tl.set(${safeJson(sel)}, { visibility: "hidden" }, 0);`);
      }
      timelineSteps.push(`    tl.set(${safeJson(sel)}, { visibility: "visible" }, ${startSec});`);
      if (endSec < durationSec) {
        timelineSteps.push(`    tl.set(${safeJson(sel)}, { visibility: "hidden" }, ${endSec});`);
      }
    }

    emitTrackTweens(node.domId, "data-motion-id", "transform", node.transformTrack);
    emitTrackTweens(node.domId, "data-motion-id", "opacity", node.opacityTrack);

    if (node.kind === "path" || node.kind === "text") {
      emitTrackTweens(node.domId, "data-motion-shape", "fill", node.fillTrack);
      emitTrackTweens(node.domId, "data-motion-shape", "stroke", node.strokeTrack);
      emitTrackTweens(node.domId, "data-motion-shape", "strokeWidth", node.strokeWidthTrack);
    }
    if (node.kind === "path" && node.pathTrack.length >= 2) {
      const sel = `[data-motion-shape="${node.domId}"]`;
      for (let i = 0; i < node.pathTrack.length - 1; i++) {
        const curr = node.pathTrack[i];
        const next = node.pathTrack[i + 1];
        const segDur = round3((next.timeMs - curr.timeMs) / 1000);
        const startSec = round3(curr.timeMs / 1000);
        if (segDur <= 0) continue;
        const easeExpr = curr.easeId ? ir.eases[curr.easeId]?.gsapEaseExpr ?? '"none"' : '"none"';
        if (i === 0) {
          timelineSteps.push(`    tl.set(${safeJson(sel)}, { attr: { d: ${safeJson(curr.d)} } }, 0);`);
        }
        timelineSteps.push(
          `    tl.to(${safeJson(sel)}, { attr: { d: ${safeJson(next.d)} }, duration: ${segDur}, ease: ${easeExpr} }, ${startSec});`,
        );
      }
    }
  });

  // Ensure timeline always spans the full composition duration
  timelineSteps.push(`    tl.set({}, {}, ${durationSec});`);

  const customEaseImports =
    customEases.length > 0
      ? `import { CustomEase } from "gsap/CustomEase";\n\ngsap.registerPlugin(CustomEase);\n` +
        customEases
          .map((e) => `CustomEase.create(${safeJson(e.id)}, ${safeJson(e.gsapSvgPath)});`)
          .join("\n") +
        "\n"
      : "";

  return `// Auto-generated from Motion Studio (${ir.compName}) — native GSAP timeline
import gsap from "gsap";
${customEaseImports}
export interface ${ir.componentName}GsapController {
  timeline: gsap.core.Timeline;
  play: () => void;
  pause: () => void;
  restart: () => void;
  progress: (value: number) => void;
  setSpeed: (speed: number) => void;
  dispose: () => void;
}

export function create${ir.componentName}GsapMotion(
  root: Element,
  options: { loop?: boolean; speed?: number; autoPlay?: boolean } = {},
): ${ir.componentName}GsapController {
  const { loop = true, speed = 1, autoPlay = true } = options;
  let timeline!: gsap.core.Timeline;

  const ctx = gsap.context(() => {
    const tl = gsap.timeline({
      repeat: loop ? -1 : 0,
      paused: !autoPlay,
    });
    tl.timeScale(Math.max(0.05, speed));
${timelineSteps.join("\n")}
    timeline = tl;
  }, root);

  return {
    timeline,
    play: () => timeline.play(),
    pause: () => timeline.pause(),
    restart: () => timeline.restart(),
    progress: (value: number) => {
      timeline.pause();
      timeline.progress(Math.max(0, Math.min(1, value)));
    },
    setSpeed: (nextSpeed: number) => {
      timeline.timeScale(Math.max(0.05, nextSpeed));
    },
    dispose: () => ctx.revert(),
  };
}
`;
}

function generateGsapComponent(ir: MotionExportIr): string {
  const defsMarkup = renderStaticSvgDefsJsx(ir, "        ");
  const nodesMarkup = ir.nodes.map((node) => renderSvgNodeJsx(node, ir, "        ")).join("\n");
  const assetImports = buildAssetImports(ir);

  return `import { useEffect, useRef, useState, type CSSProperties } from "react";
${assetImports}import {
  create${ir.componentName}GsapMotion,
  type ${ir.componentName}GsapController,
} from "./${ir.camelName}Motion";
import "./${ir.componentName}.css";

export interface ${ir.componentName}Props {
  trigger?: "mount" | "hover" | "in-view";
  playing?: boolean;
  loop?: boolean;
  speed?: number;
  /** Controlled normalized progress in [0, 1]. Overrides internal playback when provided. */
  progress?: number;
  reducedMotion?: "user" | "always" | "never";
  className?: string;
  style?: CSSProperties;
}

export function ${ir.componentName}({
  trigger = ${safeJson(ir.trigger)},
  playing = true,
  loop = true,
  speed = 1,
  progress,
  reducedMotion = "user",
  className,
  style,
}: ${ir.componentName}Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<${ir.componentName}GsapController | null>(null);
  const [hovered, setHovered] = useState(false);
  const [inView, setInView] = useState(trigger !== "in-view");
  const [prefersReduced, setPrefersReduced] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setPrefersReduced(mq.matches);
    const onChange = () => setPrefersReduced(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (trigger !== "in-view" || !rootRef.current || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => setInView(Boolean(entry?.isIntersecting)),
      { threshold: 0.2 },
    );
    observer.observe(rootRef.current);
    return () => observer.disconnect();
  }, [trigger]);

  const isReduced = reducedMotion === "always" || (reducedMotion === "user" && prefersReduced);
  const shouldPlay =
    !isReduced &&
    progress === undefined &&
    playing &&
    (trigger === "mount" || (trigger === "hover" ? hovered : inView));

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const controller = create${ir.componentName}GsapMotion(root, {
      loop,
      speed,
      autoPlay: shouldPlay,
    });
    controllerRef.current = controller;
    if (progress !== undefined) {
      controller.progress(progress);
    } else if (isReduced) {
      controller.progress(0);
    }
    return () => {
      controller.dispose();
      controllerRef.current = null;
    };
  }, [loop]);

  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller) return;
    controller.setSpeed(speed);
    if (progress !== undefined) {
      controller.progress(progress);
    } else if (isReduced) {
      controller.progress(0);
    } else if (shouldPlay) {
      controller.play();
    } else {
      controller.pause();
    }
  }, [isReduced, progress, shouldPlay, speed]);

  return (
    <div
      ref={rootRef}
      className={[${safeJson(`${ir.kebabName}-root`)}, className].filter(Boolean).join(" ")}
      style={style}
      onPointerEnter={trigger === "hover" ? () => setHovered(true) : undefined}
      onPointerLeave={trigger === "hover" ? () => setHovered(false) : undefined}
    >
      <svg
        className="${ir.kebabName}-svg"
        viewBox="0 0 ${ir.width} ${ir.height}"
        role="img"
        aria-label=${safeJson(ir.compName)}
      >
${defsMarkup}        <rect width={${ir.width}} height={${ir.height}} fill=${safeJson(ir.background)} />
${nodesMarkup}
      </svg>
    </div>
  );
}
`;
}

/* ---------- 3. Motion for React (Native motion/react animate() on SVG scope) ---------- */

function generateMotionReactModule(ir: MotionExportIr): string {
  const cPrefix = toConstPrefix(ir.componentName);
  const durationSec = round3(ir.durationMs / 1000);
  const commands: string[] = [];

  const emitTrack = <T extends string | number>(
    domId: string,
    attr: "data-motion-id" | "data-motion-shape",
    prop: string,
    track: readonly IrKeyframe<T>[],
  ) => {
    if (track.length < 2) return;
    const values = track.map((kf) => kf.value);
    const times = track.map((kf) => kf.offset);
    const eases = track
      .slice(0, -1)
      .map((kf) => (kf.easeId ? ir.eases[kf.easeId]?.motionEaseExpr ?? '"linear"' : '"linear"'));
    commands.push(
      `  { selector: ${safeJson(`[${attr}="${domId}"]`)}, keyframes: { ${prop}: ${safeJson(values)} }, times: ${safeJson(times)}, ease: [${eases.join(", ")}] }`,
    );
  };

  walkNodes(ir.nodes, (node) => {
    if (!node.alwaysVisible) {
      const start = round3(node.visibleStartMs / ir.durationMs);
      const end = round3(node.visibleEndMs / ir.durationMs);
      const visValues: string[] = [];
      const visTimes: number[] = [];
      if (start > 0) {
        visValues.push("hidden", "visible");
        visTimes.push(0, start);
      } else {
        visValues.push("visible");
        visTimes.push(0);
      }
      if (end < 1) {
        visValues.push("hidden", "hidden");
        visTimes.push(end, 1);
      } else {
        visValues.push("visible");
        visTimes.push(1);
      }
      commands.push(
        `  { selector: ${safeJson(`[data-motion-id="${node.domId}"]`)}, keyframes: { visibility: ${safeJson(visValues)} }, times: ${safeJson(visTimes)}, ease: "linear" }`,
      );
    }

    emitTrack(node.domId, "data-motion-id", "transform", node.transformTrack);
    emitTrack(node.domId, "data-motion-id", "opacity", node.opacityTrack);

    if (node.kind === "path" || node.kind === "text") {
      emitTrack(node.domId, "data-motion-shape", "fill", node.fillTrack);
      emitTrack(node.domId, "data-motion-shape", "stroke", node.strokeTrack);
      emitTrack(node.domId, "data-motion-shape", "strokeWidth", node.strokeWidthTrack);
    }
    if (node.kind === "path" && node.pathTrack.length >= 2) {
      const values = node.pathTrack.map((kf) => kf.d);
      const times = node.pathTrack.map((kf) => kf.offset);
      const eases = node.pathTrack
        .slice(0, -1)
        .map((kf) => (kf.easeId ? ir.eases[kf.easeId]?.motionEaseExpr ?? '"linear"' : '"linear"'));
      commands.push(
        `  { selector: ${safeJson(`[data-motion-shape="${node.domId}"]`)}, keyframes: { d: ${safeJson(values)} }, times: ${safeJson(times)}, ease: [${eases.join(", ")}] }`,
      );
    }
  });

  return `// Auto-generated from Motion Studio (${ir.compName}) — Motion for React tracks
export const ${cPrefix}_DURATION_SEC = ${durationSec};

export interface MotionTrackSpec {
  selector: string;
  keyframes: Record<string, unknown[]>;
  times: number[];
  ease: unknown;
}

export const ${cPrefix}_MOTION_TRACKS: MotionTrackSpec[] = [
${commands.join(",\n")}
];
`;
}

function generateMotionReactComponent(ir: MotionExportIr): string {
  const cPrefix = toConstPrefix(ir.componentName);
  const defsMarkup = renderStaticSvgDefsJsx(ir, "        ");
  const nodesMarkup = ir.nodes.map((node) => renderSvgNodeJsx(node, ir, "        ")).join("\n");
  const assetImports = buildAssetImports(ir);

  return `import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useAnimate, useInView, useReducedMotion, type AnimationPlaybackControls } from "motion/react";
${assetImports}import { ${cPrefix}_DURATION_SEC, ${cPrefix}_MOTION_TRACKS } from "./${ir.camelName}Motion";
import "./${ir.componentName}.css";

export interface ${ir.componentName}Props {
  trigger?: "mount" | "hover" | "in-view";
  playing?: boolean;
  loop?: boolean;
  speed?: number;
  /** Controlled normalized progress in [0, 1]. Overrides internal playback when provided. */
  progress?: number;
  reducedMotion?: "user" | "always" | "never";
  className?: string;
  style?: CSSProperties;
}

export function ${ir.componentName}({
  trigger = ${safeJson(ir.trigger)},
  playing = true,
  loop = true,
  speed = 1,
  progress,
  reducedMotion = "user",
  className,
  style,
}: ${ir.componentName}Props) {
  const [scope, animate] = useAnimate<HTMLDivElement>();
  const controlsRef = useRef<AnimationPlaybackControls[]>([]);
  const [hovered, setHovered] = useState(false);
  const inView = useInView(scope, { amount: 0.2 });
  const prefersReduced = useReducedMotion();

  const isReduced = reducedMotion === "always" || (reducedMotion === "user" && Boolean(prefersReduced));
  const shouldPlay =
    !isReduced &&
    progress === undefined &&
    playing &&
    (trigger === "mount" || (trigger === "hover" ? hovered : inView));

  useEffect(() => {
    const duration = ${cPrefix}_DURATION_SEC / Math.max(0.05, speed);
    const controls: AnimationPlaybackControls[] = [];
    for (const track of ${cPrefix}_MOTION_TRACKS) {
      const target = scope.current?.querySelector(track.selector);
      if (!target) continue;
      const ctrl = animate(target, track.keyframes as never, {
        duration,
        times: track.times,
        ease: track.ease as never,
        repeat: loop ? Infinity : 0,
      });
      if (!shouldPlay) {
        ctrl.pause();
        ctrl.time = progress !== undefined ? Math.max(0, Math.min(1, progress)) * duration : 0;
      }
      controls.push(ctrl);
    }
    controlsRef.current = controls;
    return () => {
      for (const ctrl of controls) ctrl.stop();
      controlsRef.current = [];
    };
  }, [animate, loop, scope, speed]);

  useEffect(() => {
    const duration = ${cPrefix}_DURATION_SEC / Math.max(0.05, speed);
    for (const ctrl of controlsRef.current) {
      if (progress !== undefined) {
        ctrl.pause();
        ctrl.time = Math.max(0, Math.min(1, progress)) * duration;
      } else if (isReduced) {
        ctrl.pause();
        ctrl.time = 0;
      } else if (shouldPlay) {
        ctrl.play();
      } else {
        ctrl.pause();
      }
    }
  }, [isReduced, progress, shouldPlay, speed]);

  return (
    <div
      ref={scope}
      className={[${safeJson(`${ir.kebabName}-root`)}, className].filter(Boolean).join(" ")}
      style={style}
      onPointerEnter={trigger === "hover" ? () => setHovered(true) : undefined}
      onPointerLeave={trigger === "hover" ? () => setHovered(false) : undefined}
    >
      <svg
        className="${ir.kebabName}-svg"
        viewBox="0 0 ${ir.width} ${ir.height}"
        role="img"
        aria-label=${safeJson(ir.compName)}
      >
${defsMarkup}        <rect width={${ir.width}} height={${ir.height}} fill=${safeJson(ir.background)} />
${nodesMarkup}
      </svg>
    </div>
  );
}
`;
}

/* ---------- 4. CSS Keyframes (Full Transform + Opacity + Color + Visibility + Morph) ---------- */

function buildCssKeyframeRule<T extends string | number>(
  animName: string,
  cssProp: string,
  track: readonly IrKeyframe<T>[],
  eases: Record<string, IrEaseDefinition>,
  formatValue: (val: T) => string = (v) => String(v),
): string {
  const stops: string[] = [];
  for (let i = 0; i < track.length; i++) {
    const kf = track[i];
    const next = track[i + 1];
    // Merge flat hold pair (e.g. 0%, 41.667% { opacity: 0; }) when no easing is needed between them
    if (next && formatValue(kf.value) === formatValue(next.value)) {
      const nextEase =
        i + 1 < track.length - 1 && next.easeId ? eases[next.easeId]?.css : undefined;
      const decls = [`${cssProp}: ${formatValue(kf.value)};`];
      if (nextEase && nextEase !== "linear") {
        decls.push(`animation-timing-function: ${nextEase};`);
      }
      stops.push(`  ${pct(kf.offset)}, ${pct(next.offset)} { ${decls.join(" ")} }`);
      i++;
      continue;
    }
    const decls = [`${cssProp}: ${formatValue(kf.value)};`];
    if (i < track.length - 1 && kf.easeId) {
      const easeCss = eases[kf.easeId]?.css;
      if (easeCss && easeCss !== "linear") {
        decls.push(`animation-timing-function: ${easeCss};`);
      }
    }
    stops.push(`  ${pct(kf.offset)} { ${decls.join(" ")} }`);
  }
  return `@keyframes ${animName} {\n${stops.join("\n")}\n}`;
}

function generateCssKeyframesBundle(ir: MotionExportIr): { tsx: string; css: string } {
  const k = ir.kebabName;
  const durationSec = round3(ir.durationMs / 1000);
  const blocks: string[] = [];

  walkNodes(ir.nodes, (node) => {
    const nodeAnimNames: string[] = [];
    const shapeAnimNames: string[] = [];

    if (!node.alwaysVisible) {
      const animName = `${k}-${node.domId}-vis`;
      const start = round3(node.visibleStartMs / ir.durationMs);
      const end = round3(node.visibleEndMs / ir.durationMs);
      const stops: string[] = [];
      if (start > 0) stops.push(`  0% { visibility: hidden; animation-timing-function: step-end; }`);
      stops.push(`  ${pct(start)} { visibility: visible; animation-timing-function: step-end; }`);
      if (end < 1) {
        stops.push(`  ${pct(end)}, 100% { visibility: hidden; }`);
      } else {
        stops.push(`  100% { visibility: visible; }`);
      }
      blocks.push(`@keyframes ${animName} {\n${stops.join("\n")}\n}`);
      nodeAnimNames.push(animName);
    }

    if (node.transformTrack.length >= 2) {
      const animName = `${k}-${node.domId}-t`;
      blocks.push(buildCssKeyframeRule(animName, "transform", node.transformTrack, ir.eases));
      nodeAnimNames.push(animName);
    }

    if (node.opacityTrack.length >= 2) {
      const animName = `${k}-${node.domId}-o`;
      blocks.push(buildCssKeyframeRule(animName, "opacity", node.opacityTrack, ir.eases));
      nodeAnimNames.push(animName);
    }

    if (nodeAnimNames.length > 0) {
      blocks.push(`.${k}-root [data-motion-id="${node.domId}"] { animation-name: ${nodeAnimNames.join(", ")}; }`);
    }

    if (node.kind === "path" || node.kind === "text") {
      if (node.fillTrack.length >= 2) {
        const animName = `${k}-${node.domId}-fill`;
        blocks.push(buildCssKeyframeRule(animName, "fill", node.fillTrack, ir.eases));
        shapeAnimNames.push(animName);
      }
      if (node.strokeTrack.length >= 2) {
        const animName = `${k}-${node.domId}-stroke`;
        blocks.push(buildCssKeyframeRule(animName, "stroke", node.strokeTrack, ir.eases));
        shapeAnimNames.push(animName);
      }
      if (node.strokeWidthTrack.length >= 2) {
        const animName = `${k}-${node.domId}-sw`;
        blocks.push(buildCssKeyframeRule(animName, "stroke-width", node.strokeWidthTrack, ir.eases));
        shapeAnimNames.push(animName);
      }
    }

    if (node.kind === "path" && node.pathTrack.length >= 2) {
      const animName = `${k}-${node.domId}-d`;
      const stops = node.pathTrack.map((kf, idx) => {
        const decls = [`d: path(${safeJson(kf.d)});`];
        if (idx < node.pathTrack.length - 1 && kf.easeId) {
          const easeCss = ir.eases[kf.easeId]?.css;
          if (easeCss && easeCss !== "linear") {
            decls.push(`animation-timing-function: ${easeCss};`);
          }
        }
        return `  ${pct(kf.offset)} { ${decls.join(" ")} }`;
      });
      blocks.push(`@keyframes ${animName} {\n${stops.join("\n")}\n}`);
      shapeAnimNames.push(animName);
    }

    if (shapeAnimNames.length > 0) {
      blocks.push(`.${k}-root [data-motion-shape="${node.domId}"] { animation-name: ${shapeAnimNames.join(", ")}; }`);
    }
  });

  const sharedAnimCss = `.${k}-root [data-motion-id],
.${k}-root [data-motion-shape] {
  animation-duration: calc(${durationSec}s / var(--motion-speed, 1));
  animation-timing-function: linear;
  animation-iteration-count: var(--motion-iterations, infinite);
  animation-fill-mode: both;
  animation-play-state: var(--motion-play-state, running);
}`;

  const triggerAndReducedCss = `.${k}-root[data-trigger="hover"] {
  --motion-play-state: paused;
}

.${k}-root[data-trigger="hover"]:hover,
.${k}-root[data-trigger="hover"]:focus-within {
  --motion-play-state: running;
}

.${k}-root[data-reduced-motion="always"] [data-motion-id],
.${k}-root[data-reduced-motion="always"] [data-motion-shape] {
  animation: none !important;
}

@media (prefers-reduced-motion: reduce) {
  .${k}-root[data-reduced-motion="user"] [data-motion-id],
  .${k}-root[data-reduced-motion="user"] [data-motion-shape] {
    animation: none !important;
  }
}`;

  const css = `${generateBaseCss(ir)}
${sharedAnimCss}

${blocks.join("\n\n")}

${triggerAndReducedCss}
`;

  const defsMarkup = renderStaticSvgDefsJsx(ir, "        ");
  const nodesMarkup = ir.nodes.map((node) => renderSvgNodeJsx(node, ir, "        ")).join("\n");
  const assetImports = buildAssetImports(ir);

  const tsx = `import { useEffect, useRef, useState, type CSSProperties } from "react";
${assetImports}import "./${ir.componentName}.css";

export interface ${ir.componentName}Props {
  trigger?: "mount" | "hover" | "in-view";
  playing?: boolean;
  loop?: boolean;
  speed?: number;
  reducedMotion?: "user" | "always" | "never";
  className?: string;
  style?: CSSProperties;
}

export function ${ir.componentName}({
  trigger = ${safeJson(ir.trigger)},
  playing = true,
  loop = true,
  speed = 1,
  reducedMotion = "user",
  className,
  style,
}: ${ir.componentName}Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(trigger !== "in-view");

  useEffect(() => {
    if (trigger !== "in-view" || !rootRef.current || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => setInView(Boolean(entry?.isIntersecting)),
      { threshold: 0.2 },
    );
    observer.observe(rootRef.current);
    return () => observer.disconnect();
  }, [trigger]);

  const effectivePlayState =
    !playing || (trigger === "in-view" && !inView) ? "paused" : trigger === "hover" ? undefined : "running";

  const rootStyle = {
    ...style,
    "--motion-speed": Math.max(0.05, speed),
    "--motion-iterations": loop ? "infinite" : "1",
    ...(effectivePlayState ? { "--motion-play-state": effectivePlayState } : {}),
  } as CSSProperties;

  return (
    <div
      ref={rootRef}
      data-trigger={trigger}
      data-reduced-motion={reducedMotion}
      className={[${safeJson(`${k}-root`)}, className].filter(Boolean).join(" ")}
      style={rootStyle}
    >
      <svg
        className="${k}-svg"
        viewBox="0 0 ${ir.width} ${ir.height}"
        role="img"
        aria-label=${safeJson(ir.compName)}
      >
${defsMarkup}        <rect width={${ir.width}} height={${ir.height}} fill=${safeJson(ir.background)} />
${nodesMarkup}
      </svg>
    </div>
  );
}
`;

  return { tsx, css };
}

/* ---------- 5. Standalone HTML (Persistent SVG DOM + WAAPI) ---------- */

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function renderSvgNodeHtml(node: IrNode, indent: string): string {
  const hiddenAtRest = !node.alwaysVisible && node.visibleStartMs > 1;
  const styleParts = [`transform:${node.baseCssTransform}`];
  if (node.baseOpacity !== 1) styleParts.push(`opacity:${node.baseOpacity}`);
  if (hiddenAtRest) styleParts.push("visibility:hidden");
  const styleAttr = `style="${escapeHtmlAttr(styleParts.join(";"))}"`;

  if (node.kind === "group") {
    const children = node.children.map((child) => renderSvgNodeHtml(child, `${indent}  `)).join("\n");
    return `${indent}<g data-motion-id="${node.domId}" class="motion-node" ${styleAttr}>\n${children}\n${indent}</g>`;
  }

  if (node.kind === "path") {
    if (node.defId) {
      return `${indent}<g data-motion-id="${node.domId}" class="motion-node" ${styleAttr}><use data-motion-shape="${node.domId}" href="#${escapeHtmlAttr(node.defId)}" fill="${escapeHtmlAttr(node.fill)}" stroke="${escapeHtmlAttr(node.stroke)}" stroke-width="${node.strokeWidth}" stroke-linejoin="round" stroke-linecap="round" /></g>`;
    }
    return `${indent}<g data-motion-id="${node.domId}" class="motion-node" ${styleAttr}><path data-motion-shape="${node.domId}" d="${escapeHtmlAttr(node.d)}" fill="${escapeHtmlAttr(node.fill)}" stroke="${escapeHtmlAttr(node.stroke)}" stroke-width="${node.strokeWidth}" stroke-linejoin="round" stroke-linecap="round" /></g>`;
  }

  if (node.kind === "text") {
    const lines = node.text.split("\n");
    const lineStep = round3(node.fontSize * node.lineHeight);
    const startY = round3(-((lines.length - 1) * lineStep) / 2);
    const tspans = lines
      .map(
        (line, idx) =>
          `<tspan x="0" dy="${idx === 0 ? 0 : lineStep}">${escapeHtmlAttr(line || " ")}</tspan>`,
      )
      .join("");
    return `${indent}<g data-motion-id="${node.domId}" class="motion-node" ${styleAttr}><text data-motion-shape="${node.domId}" x="0" y="${startY}" text-anchor="${node.textAnchor}" dominant-baseline="central" fill="${escapeHtmlAttr(node.fill)}" stroke="${escapeHtmlAttr(node.stroke)}" stroke-width="${node.strokeWidth}" font-family="${escapeHtmlAttr(node.fontFamily)}" font-size="${node.fontSize}" font-weight="${node.fontWeight}" letter-spacing="${node.letterSpacing}">${tspans}</text></g>`;
  }

  return `${indent}<g data-motion-id="${node.domId}" class="motion-node" ${styleAttr}><image href="${escapeHtmlAttr(node.href)}" x="0" y="0" width="${node.width}" height="${node.height}" preserveAspectRatio="none" /></g>`;
}

function generateStandaloneHtml(ir: MotionExportIr): string {
  const { tracks, morphs } = collectWaapiData(ir);
  const defsHtml =
    ir.defs.length > 0
      ? `      <defs>\n${ir.defs.map((d) => `        <path id="${escapeHtmlAttr(d.id)}" d="${escapeHtmlAttr(d.d)}" />`).join("\n")}\n      </defs>\n`
      : "";
  const nodesHtml = ir.nodes.map((node) => renderSvgNodeHtml(node, "      ")).join("\n");

  const morphJs =
    morphs.length > 0
      ? `
      const MORPHS = ${safeJson(morphs)};
      function parsePathNumbers(d) {
        const nums = [];
        const template = d.split(/(-?\\d*\\.?\\d+(?:e[-+]?\\d+)?)/gi).map((part, idx) => {
          if (idx % 2 === 1) { nums.push(Number(part)); return ""; }
          return part;
        });
        return { template, nums };
      }
      function interpolatePathD(a, b, t) {
        const pa = parsePathNumbers(a), pb = parsePathNumbers(b);
        if (pa.nums.length !== pb.nums.length) return t < 0.5 ? a : b;
        let out = "", ni = 0;
        for (let i = 0; i < pa.template.length; i++) {
          out += i % 2 === 1 ? String(Math.round((pa.nums[ni] + (pb.nums[ni] - pa.nums[ni]) * t) * 100) / 100) : pa.template[i];
          if (i % 2 === 1) ni++;
        }
        return out;
      }
      const startMorph = performance.now();
      function tickMorph(now) {
        const p = ((now - startMorph) % DURATION_MS) / DURATION_MS;
        for (const m of MORPHS) {
          const el = svg.querySelector(\`[data-motion-shape="\${m.domId}"]\`);
          if (!el || m.keys.length < 2) continue;
          let seg = m.keys.length - 2;
          for (let i = 0; i < m.keys.length - 1; i++) {
            if (p <= m.keys[i + 1].offset) { seg = i; break; }
          }
          const k0 = m.keys[seg], k1 = m.keys[seg + 1];
          const localT = Math.max(0, Math.min(1, (p - k0.offset) / Math.max(1e-6, k1.offset - k0.offset)));
          el.setAttribute("d", interpolatePathD(k0.d, k1.d, localT));
        }
        requestAnimationFrame(tickMorph);
      }
      if (!reduced) requestAnimationFrame(tickMorph);`
      : "";

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtmlAttr(ir.componentName)} — Motion Studio Export</title>
    <style>
      body {
        margin: 0;
        min-height: 100vh;
        display: grid;
        place-items: center;
        background: #09090b;
        font-family: system-ui, sans-serif;
      }
      svg {
        width: min(92vw, ${ir.width}px);
        height: auto;
        border-radius: 12px;
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
      }
      .motion-node {
        transform-box: view-box;
        transform-origin: 0 0;
      }
    </style>
  </head>
  <body>
    <svg id="scene" viewBox="0 0 ${ir.width} ${ir.height}" role="img" aria-label="${escapeHtmlAttr(ir.compName)}">
${defsHtml}      <rect width="${ir.width}" height="${ir.height}" fill="${escapeHtmlAttr(ir.background)}" />
${nodesHtml}
    </svg>
    <script>
      const DURATION_MS = ${ir.durationMs};
      const TRACKS = ${safeJson(tracks)};
      const svg = document.getElementById("scene");
      const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const animations = [];
      for (const track of TRACKS) {
        const attr = track.target === "shape" ? "data-motion-shape" : "data-motion-id";
        const el = svg.querySelector(\`[\${attr}="\${track.domId}"]\`);
        if (!el || typeof el.animate !== "function") continue;
        const anim = el.animate(track.keyframes, { duration: DURATION_MS, iterations: Infinity, fill: "both" });
        if (reduced) { anim.pause(); anim.currentTime = 0; }
        animations.push(anim);
      }${morphJs}
    </script>
  </body>
</html>
`;
}

/* ---------- Diagnostics ---------- */

function buildDiagnostics(ir: MotionExportIr, format: MotionExportFormat): MotionExportDiagnostic[] {
  const diagnostics: MotionExportDiagnostic[] = [];
  if (format === "css" && ir.hasPathMorph) {
    diagnostics.push({
      level: "warning",
      message:
        "This composition uses SVG path morphing. CSS d: path(...) animates in Chromium and Safari; use React, GSAP, or Motion for React for full Firefox parity.",
    });
  }
  if (!ir.inlineAssets && ir.assets.length > 0 && format !== "html") {
    diagnostics.push({
      level: "info",
      message: `Extracted ${ir.assets.length} embedded asset${ir.assets.length === 1 ? "" : "s"} into assets/. Use Download ZIP to bundle code and assets together.`,
    });
  }
  if (ir.defs.length > 0) {
    diagnostics.push({
      level: "info",
      message: `Deduplicated ${ir.defs.length} repeated vector shape${ir.defs.length === 1 ? "" : "s"} into SVG <defs>.`,
    });
  }
  return diagnostics;
}

/* ---------- Public Entrypoint ---------- */

export function exportMotionComposition(
  project: MotionProject,
  compId: string,
  format: MotionExportFormat,
  options: MotionExportOptions = {},
): MotionExportBundle {
  // Standalone HTML is always a single portable file, so inline assets for HTML
  const effectiveOptions: MotionExportOptions = {
    trigger: options.trigger ?? "mount",
    inlineAssets: format === "html" ? true : (options.inlineAssets ?? false),
  };

  const ir = compileMotionExportIr(project, compId, effectiveOptions);
  const assetFiles = buildAssetFiles(ir);
  const diagnostics = buildDiagnostics(ir, format);

  if (format === "html") {
    const htmlFile: MotionExportFile = {
      id: "html",
      label: `${ir.kebabName}.html`,
      filename: `${ir.kebabName}.html`,
      language: "html",
      description: `Standalone HTML + SVG animation for "${ir.compName}" driven by native WAAPI.`,
      content: generateStandaloneHtml(ir),
    };
    return {
      compId: ir.compId,
      compName: ir.compName,
      componentName: ir.componentName,
      files: [htmlFile],
      primaryFile: htmlFile,
      diagnostics,
    };
  }

  if (format === "css") {
    const { tsx, css } = generateCssKeyframesBundle(ir);
    const componentFile: MotionExportFile = {
      id: "component",
      label: `${ir.componentName}.tsx`,
      filename: `${ir.componentName}.tsx`,
      language: "tsx",
      description: `React component for "${ir.compName}" driven by pure CSS @keyframes with reduced-motion support.`,
      content: tsx,
    };
    const stylesFile: MotionExportFile = {
      id: "styles",
      label: `${ir.componentName}.css`,
      filename: `${ir.componentName}.css`,
      language: "css",
      description: `Analytical CSS @keyframes, easing curves, and reduced-motion rules for "${ir.compName}".`,
      content: css,
    };
    return {
      compId: ir.compId,
      compName: ir.compName,
      componentName: ir.componentName,
      files: [componentFile, stylesFile, ...assetFiles],
      primaryFile: componentFile,
      diagnostics,
    };
  }

  const stylesFile: MotionExportFile = {
    id: "styles",
    label: `${ir.componentName}.css`,
    filename: `${ir.componentName}.css`,
    language: "css",
    description: `Responsive SVG container and transform-origin styles for "${ir.compName}" (${ir.width}×${ir.height}).`,
    content: generateBaseCss(ir),
  };

  if (format === "gsap") {
    const componentFile: MotionExportFile = {
      id: "component",
      label: `${ir.componentName}.tsx`,
      filename: `${ir.componentName}.tsx`,
      language: "tsx",
      description: `React component for "${ir.compName}" powered by a native GSAP timeline and gsap.context().`,
      content: generateGsapComponent(ir),
    };
    const motionFile: MotionExportFile = {
      id: "motion",
      label: `${ir.camelName}Motion.ts`,
      filename: `${ir.camelName}Motion.ts`,
      language: "ts",
      description: `Native GSAP timeline and CustomEase definitions for "${ir.compName}".`,
      content: generateGsapMotionModule(ir),
    };
    return {
      compId: ir.compId,
      compName: ir.compName,
      componentName: ir.componentName,
      files: [componentFile, motionFile, stylesFile, ...assetFiles],
      primaryFile: componentFile,
      diagnostics,
    };
  }

  if (format === "motion") {
    const componentFile: MotionExportFile = {
      id: "component",
      label: `${ir.componentName}.tsx`,
      filename: `${ir.componentName}.tsx`,
      language: "tsx",
      description: `React component for "${ir.compName}" animated with Motion for React (useAnimate + useReducedMotion).`,
      content: generateMotionReactComponent(ir),
    };
    const motionFile: MotionExportFile = {
      id: "motion",
      label: `${ir.camelName}Motion.ts`,
      filename: `${ir.camelName}Motion.ts`,
      language: "ts",
      description: `Analytical Motion for React keyframe tracks for "${ir.compName}".`,
      content: generateMotionReactModule(ir),
    };
    return {
      compId: ir.compId,
      compName: ir.compName,
      componentName: ir.componentName,
      files: [componentFile, motionFile, stylesFile, ...assetFiles],
      primaryFile: componentFile,
      diagnostics,
    };
  }

  const componentFile: MotionExportFile = {
    id: "component",
    label: `${ir.componentName}.tsx`,
    filename: `${ir.componentName}.tsx`,
    language: "tsx",
    description: `Zero-dependency React component for "${ir.compName}" driven by native WAAPI.`,
    content: generateReactComponent(ir),
  };
  const motionFile: MotionExportFile = {
    id: "motion",
    label: `${ir.camelName}Motion.ts`,
    filename: `${ir.camelName}Motion.ts`,
    language: "ts",
    description: `Analytical WAAPI tracks for "${ir.compName}" (zero React re-renders per frame).`,
    content: generateReactMotionModule(ir),
  };
  return {
    compId: ir.compId,
    compName: ir.compName,
    componentName: ir.componentName,
    files: [componentFile, motionFile, stylesFile, ...assetFiles],
    primaryFile: componentFile,
    diagnostics,
  };
}
