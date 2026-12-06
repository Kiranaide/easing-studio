import { cubic, normalize, yAt, type Anchor, type Curve } from "../easing";
import {
  arePathsCompatible,
  clamp,
  cloneMotionPath,
  curvesMatch,
  ellipseToSvgD,
  getLayerCssTransform,
  getLayerSvgTransform,
  getLayerTransformMatrix,
  getPathLocalBounds,
  interpolateColor,
  interpolatePath,
  isFiniteNumber,
  lerp,
  makeRectBounds,
  MOTION_EPSILON,
  pathToSvgD,
  rectToSvgD,
  splitCurveAt,
  transformRectBounds,
  type MotionMatrix2D,
  type MotionPath,
  type MotionPathPoint,
  type MotionRectBounds,
  type MotionTransform2D,
  type MotionVec2,
  type MotionWorldBounds,
} from "./motionDocumentMath";

export {
  arePathsCompatible,
  cloneMotionPath,
  curvesMatch,
  ellipseToSvgD,
  getLayerCssTransform,
  getLayerSvgTransform,
  getLayerTransformMatrix,
  getPathLocalBounds,
  interpolateColor,
  interpolatePath,
  pathToSvgD,
  rectToSvgD,
  splitCurveAt,
  transformRectBounds,
  type MotionMatrix2D,
  type MotionPath,
  type MotionPathPoint,
  type MotionRectBounds,
  type MotionTransform2D,
  type MotionVec2,
  type MotionWorldBounds,
};

/* ---------- Constants & Core Types ---------- */

export const MOTION_PROJECT_VERSION = 1 as const;
export const MOTION_SPEED_OPTIONS = [0.25, 0.5, 0.75, 1, 2] as const;
export type MotionSpeed = (typeof MOTION_SPEED_OPTIONS)[number];

export const DEFAULT_COMP_WIDTH = 1280;
export const DEFAULT_COMP_HEIGHT = 720;
export const DEFAULT_COMP_DURATION_MS = 3000;
export const MIN_COMP_DURATION_MS = 100;
export const MIN_LAYER_SOURCE_DURATION_MS = 16;
export const MAX_PRECOMP_DEPTH = 16;

export const DEFAULT_INTERVAL_CURVE: Curve = normalize(cubic(0.33, 1, 0.68, 1));

export type MotionLayerKind = "rect" | "ellipse" | "path" | "text" | "image" | "comp";

export type MotionPropertyKey =
  | "x"
  | "y"
  | "scaleX"
  | "scaleY"
  | "rotation"
  | "pivotX"
  | "pivotY"
  | "opacity"
  | "fill"
  | "stroke"
  | "strokeWidth"
  | "path";

export const MOTION_PROPERTY_KEYS: readonly MotionPropertyKey[] = [
  "x",
  "y",
  "scaleX",
  "scaleY",
  "rotation",
  "pivotX",
  "pivotY",
  "opacity",
  "fill",
  "stroke",
  "strokeWidth",
  "path",
] as const;

export type MotionNumericPropertyKey =
  | "x"
  | "y"
  | "scaleX"
  | "scaleY"
  | "rotation"
  | "pivotX"
  | "pivotY"
  | "opacity"
  | "strokeWidth";

export type MotionColorPropertyKey = "fill" | "stroke";

export interface MotionPropertyValueMap {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  pivotX: number;
  pivotY: number;
  opacity: number;
  fill: string;
  stroke: string;
  strokeWidth: number;
  path: MotionPath;
}

export type MotionPropertyValueKind = "number" | "color" | "path";

export interface MotionPropertySpec<K extends MotionPropertyKey = MotionPropertyKey> {
  key: K;
  label: string;
  valueKind: MotionPropertyValueKind;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  supportedKinds: readonly MotionLayerKind[];
}

const ALL_LAYER_KINDS: readonly MotionLayerKind[] = ["rect", "ellipse", "path", "text", "image", "comp"];
const STYLED_LAYER_KINDS: readonly MotionLayerKind[] = ["rect", "ellipse", "path", "text"];

export const MOTION_PROPERTY_REGISTRY: {
  [K in MotionPropertyKey]: MotionPropertySpec<K>;
} = {
  x: { key: "x", label: "Position X", valueKind: "number", unit: "px", step: 1, supportedKinds: ALL_LAYER_KINDS },
  y: { key: "y", label: "Position Y", valueKind: "number", unit: "px", step: 1, supportedKinds: ALL_LAYER_KINDS },
  scaleX: { key: "scaleX", label: "Scale X", valueKind: "number", step: 0.01, supportedKinds: ALL_LAYER_KINDS },
  scaleY: { key: "scaleY", label: "Scale Y", valueKind: "number", step: 0.01, supportedKinds: ALL_LAYER_KINDS },
  rotation: { key: "rotation", label: "Rotation", valueKind: "number", unit: "deg", step: 1, supportedKinds: ALL_LAYER_KINDS },
  pivotX: { key: "pivotX", label: "Pivot X", valueKind: "number", unit: "px", step: 1, supportedKinds: ALL_LAYER_KINDS },
  pivotY: { key: "pivotY", label: "Pivot Y", valueKind: "number", unit: "px", step: 1, supportedKinds: ALL_LAYER_KINDS },
  opacity: { key: "opacity", label: "Opacity", valueKind: "number", min: 0, max: 1, step: 0.01, supportedKinds: ALL_LAYER_KINDS },
  fill: { key: "fill", label: "Fill", valueKind: "color", supportedKinds: STYLED_LAYER_KINDS },
  stroke: { key: "stroke", label: "Stroke", valueKind: "color", supportedKinds: STYLED_LAYER_KINDS },
  strokeWidth: { key: "strokeWidth", label: "Stroke Width", valueKind: "number", unit: "px", min: 0, step: 0.5, supportedKinds: STYLED_LAYER_KINDS },
  path: { key: "path", label: "Path", valueKind: "path", supportedKinds: ["path"] },
};

export interface MotionLayerValues {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  pivotX: number;
  pivotY: number;
  opacity: number;
  fill: string;
  stroke: string;
  strokeWidth: number;
  path?: MotionPath;
}

export interface MotionKeyframe<T = unknown> {
  id: string;
  /** Keyframe time in the layer's source timeline (ms). */
  timeMs: number;
  value: T;
  /** Easing curve applied on the interval from this keyframe to the next keyframe. */
  curve: Curve;
}

export type MotionTrackMap = {
  [K in MotionPropertyKey]?: MotionKeyframe<MotionPropertyValueMap[K]>[];
};

export interface MotionLayerBase {
  id: string;
  name: string;
  visible?: boolean;
  locked?: boolean;
  startMs: number;
  sourceInMs: number;
  sourceOutMs: number;
  values: MotionLayerValues;
  tracks: MotionTrackMap;
}

export interface MotionRectLayer extends MotionLayerBase {
  kind: "rect";
  width: number;
  height: number;
  cornerRadius: number;
}

export interface MotionEllipseLayer extends MotionLayerBase {
  kind: "ellipse";
  width: number;
  height: number;
}

export interface MotionPathLayer extends MotionLayerBase {
  kind: "path";
}

export type MotionTextAlign = "left" | "center" | "right";

export interface MotionTextLayer extends MotionLayerBase {
  kind: "text";
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  letterSpacing: number;
  textAlign: MotionTextAlign;
}

export interface MotionImageLayer extends MotionLayerBase {
  kind: "image";
  src: string;
  intrinsicWidth: number;
  intrinsicHeight: number;
  width: number;
  height: number;
  alt?: string;
}

export interface MotionCompLayer extends MotionLayerBase {
  kind: "comp";
  compositionId: string;
  speed: MotionSpeed;
}

export type MotionLayer =
  | MotionRectLayer
  | MotionEllipseLayer
  | MotionPathLayer
  | MotionTextLayer
  | MotionImageLayer
  | MotionCompLayer;

export interface MotionComposition {
  id: string;
  name: string;
  width: number;
  height: number;
  durationMs: number;
  background?: string;
  /** Stored in front-to-back order (index 0 is frontmost). */
  layers: MotionLayer[];
}

export interface MotionProject {
  version: typeof MOTION_PROJECT_VERSION;
  id: string;
  name: string;
  rootCompositionId: string;
  compositions: Record<string, MotionComposition>;
}

/* ---------- Validation & Sampling Result Types ---------- */

export interface MotionValidationIssue {
  path: string;
  message: string;
}

export interface MotionValidationResult {
  valid: boolean;
  issues: MotionValidationIssue[];
}

export interface MotionLayerTimelineBounds {
  startMs: number;
  endMs: number;
  durationMs: number;
  sourceInMs: number;
  sourceOutMs: number;
  speed: number;
  sourceDurationMs?: number;
  /** Earliest parent startMs reachable by left-trimming without sourceInMs < 0. */
  minStartMs: number;
  /** Latest parent endMs reachable by right-trimming (defined when sourceDurationMs is known). */
  maxEndMs?: number;
}

export interface MotionPrecompFrameBounds {
  compositionId: string;
  local: MotionRectBounds;
  world: MotionWorldBounds;
  timeline: MotionLayerTimelineBounds;
}

export interface SampledMotionLayer {
  layer: MotionLayer;
  visible: boolean;
  parentTimeMs: number;
  sourceTimeMs: number;
  values: MotionLayerValues;
  matrix: MotionMatrix2D;
  svgTransform: string;
  cssTransform: string;
  svgPathD?: string;
  localBounds: MotionRectBounds;
  worldBounds: MotionWorldBounds;
  /** Populated for kind === "comp" when visible and target composition exists without cycles. */
  childFrame?: SampledCompositionFrame;
}

export interface SampledCompositionFrame {
  compositionId: string;
  width: number;
  height: number;
  durationMs: number;
  timeMs: number;
  /** Front-to-back order matching composition.layers. */
  layers: SampledMotionLayer[];
}

/* ---------- ID Generation & Helpers ---------- */

let fallbackIdCounter = 0;

export function createMotionId(prefix = "id"): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  }
  fallbackIdCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${fallbackIdCounter.toString(36)}`;
}

export function isMotionSpeed(value: unknown): value is MotionSpeed {
  return typeof value === "number" && (MOTION_SPEED_OPTIONS as readonly number[]).includes(value);
}

export function snapMotionSpeed(value: unknown): MotionSpeed {
  if (isMotionSpeed(value)) return value;
  if (!isFiniteNumber(value)) return 1;
  let closest: MotionSpeed = 1;
  let minDiff = Infinity;
  for (const option of MOTION_SPEED_OPTIONS) {
    const diff = Math.abs(option - value);
    if (diff < minDiff) {
      minDiff = diff;
      closest = option;
    }
  }
  return closest;
}

export function createDefaultPath(): MotionPath {
  return {
    closed: true,
    points: [
      { id: createMotionId("pt"), x: 0, y: -70, inHandle: { x: -38, y: -70 }, outHandle: { x: 38, y: -70 } },
      { id: createMotionId("pt"), x: 70, y: 0, inHandle: { x: 70, y: -38 }, outHandle: { x: 70, y: 38 } },
      { id: createMotionId("pt"), x: 0, y: 70, inHandle: { x: 38, y: 70 }, outHandle: { x: -38, y: 70 } },
      { id: createMotionId("pt"), x: -70, y: 0, inHandle: { x: -70, y: 38 }, outHandle: { x: -70, y: -38 } },
    ],
  };
}

export function createDefaultLayerValues(overrides?: Partial<MotionLayerValues>): MotionLayerValues {
  return {
    x: DEFAULT_COMP_WIDTH / 2,
    y: DEFAULT_COMP_HEIGHT / 2,
    scaleX: 1,
    scaleY: 1,
    rotation: 0,
    pivotX: 0,
    pivotY: 0,
    opacity: 1,
    fill: "#6366f1",
    stroke: "transparent",
    strokeWidth: 0,
    ...overrides,
    ...(overrides?.path ? { path: cloneMotionPath(overrides.path) } : {}),
  };
}

function cloneCurve(curve?: Curve): Curve {
  if (!curve || curve.length < 2) {
    return normalize(DEFAULT_INTERVAL_CURVE);
  }
  return normalize(curve);
}

/* ---------- Factories ---------- */

export interface CreateCompositionOptions {
  id?: string;
  name?: string;
  width?: number;
  height?: number;
  durationMs?: number;
  background?: string;
  layers?: MotionLayer[];
}

export function createComposition(options: CreateCompositionOptions = {}): MotionComposition {
  const width = isFiniteNumber(options.width) && options.width > 0 ? Math.round(options.width) : DEFAULT_COMP_WIDTH;
  const height = isFiniteNumber(options.height) && options.height > 0 ? Math.round(options.height) : DEFAULT_COMP_HEIGHT;
  const durationMs =
    isFiniteNumber(options.durationMs) && options.durationMs >= MIN_COMP_DURATION_MS
      ? Math.round(options.durationMs)
      : DEFAULT_COMP_DURATION_MS;

  return {
    id: options.id?.trim() || createMotionId("comp"),
    name: options.name?.trim() || "Main Comp",
    width,
    height,
    durationMs,
    ...(options.background !== undefined ? { background: options.background } : {}),
    layers: options.layers ? structuredClone(options.layers) : [],
  };
}

export interface CreateProjectOptions {
  id?: string;
  name?: string;
  rootComposition?: CreateCompositionOptions;
}

export function createProject(options: CreateProjectOptions = {}): MotionProject {
  const rootComp = createComposition({
    name: "Main Comp",
    ...options.rootComposition,
  });

  return {
    version: MOTION_PROJECT_VERSION,
    id: options.id?.trim() || createMotionId("proj"),
    name: options.name?.trim() || "Untitled Motion Project",
    rootCompositionId: rootComp.id,
    compositions: {
      [rootComp.id]: rootComp,
    },
  };
}

export type CreateLayerOptions<K extends MotionLayerKind> = {
  id?: string;
  name?: string;
  visible?: boolean;
  locked?: boolean;
  startMs?: number;
  sourceInMs?: number;
  sourceOutMs?: number;
  durationMs?: number;
  compWidth?: number;
  compHeight?: number;
  values?: Partial<MotionLayerValues>;
  tracks?: MotionTrackMap;
} & (K extends "rect"
  ? { width?: number; height?: number; cornerRadius?: number }
  : K extends "ellipse"
    ? { width?: number; height?: number }
    : K extends "path"
      ? { path?: MotionPath }
      : K extends "text"
        ? {
            text?: string;
            fontFamily?: string;
            fontSize?: number;
            fontWeight?: number;
            lineHeight?: number;
            letterSpacing?: number;
            textAlign?: MotionTextAlign;
          }
        : K extends "image"
          ? {
              src: string;
              intrinsicWidth: number;
              intrinsicHeight: number;
              width?: number;
              height?: number;
              alt?: string;
            }
          : K extends "comp"
            ? {
                compositionId: string;
                speed?: MotionSpeed;
              }
            : never);

export function createLayer<K extends MotionLayerKind>(
  kind: K,
  options: CreateLayerOptions<K>,
): Extract<MotionLayer, { kind: K }> {
  const compW = isFiniteNumber(options.compWidth) && options.compWidth > 0 ? options.compWidth : DEFAULT_COMP_WIDTH;
  const compH = isFiniteNumber(options.compHeight) && options.compHeight > 0 ? options.compHeight : DEFAULT_COMP_HEIGHT;
  const defaultDuration =
    isFiniteNumber(options.durationMs) && options.durationMs >= MIN_LAYER_SOURCE_DURATION_MS
      ? options.durationMs
      : DEFAULT_COMP_DURATION_MS;

  const startMs = isFiniteNumber(options.startMs) ? options.startMs : 0;
  const sourceInMs = isFiniteNumber(options.sourceInMs) ? Math.max(0, options.sourceInMs) : 0;
  const sourceOutMs = isFiniteNumber(options.sourceOutMs)
    ? Math.max(sourceInMs + MIN_LAYER_SOURCE_DURATION_MS, options.sourceOutMs)
    : sourceInMs + defaultDuration;

  const baseCommon = {
    id: options.id?.trim() || createMotionId("layer"),
    visible: options.visible ?? true,
    locked: options.locked ?? false,
    startMs,
    sourceInMs,
    sourceOutMs,
    tracks: options.tracks ? structuredClone(options.tracks) : {},
  };

  if (kind === "rect") {
    const o = options as CreateLayerOptions<"rect">;
    const width = isFiniteNumber(o.width) && o.width > 0 ? o.width : 220;
    const height = isFiniteNumber(o.height) && o.height > 0 ? o.height : 140;
    const cornerRadius = isFiniteNumber(o.cornerRadius) && o.cornerRadius >= 0 ? o.cornerRadius : 16;
    const layer: MotionRectLayer = {
      ...baseCommon,
      kind: "rect",
      name: o.name?.trim() || "Rectangle",
      width,
      height,
      cornerRadius,
      values: createDefaultLayerValues({
        x: compW / 2,
        y: compH / 2,
        pivotX: width / 2,
        pivotY: height / 2,
        fill: "#6366f1",
        ...o.values,
      }),
    };
    return layer as Extract<MotionLayer, { kind: K }>;
  }

  if (kind === "ellipse") {
    const o = options as CreateLayerOptions<"ellipse">;
    const width = isFiniteNumber(o.width) && o.width > 0 ? o.width : 180;
    const height = isFiniteNumber(o.height) && o.height > 0 ? o.height : 180;
    const layer: MotionEllipseLayer = {
      ...baseCommon,
      kind: "ellipse",
      name: o.name?.trim() || "Ellipse",
      width,
      height,
      values: createDefaultLayerValues({
        x: compW / 2,
        y: compH / 2,
        pivotX: width / 2,
        pivotY: height / 2,
        fill: "#ec4899",
        ...o.values,
      }),
    };
    return layer as Extract<MotionLayer, { kind: K }>;
  }

  if (kind === "path") {
    const o = options as CreateLayerOptions<"path">;
    const initialPath = cloneMotionPath(o.path ?? o.values?.path ?? createDefaultPath());
    const layer: MotionPathLayer = {
      ...baseCommon,
      kind: "path",
      name: o.name?.trim() || "Vector Path",
      values: createDefaultLayerValues({
        x: compW / 2,
        y: compH / 2,
        pivotX: 0,
        pivotY: 0,
        fill: "#10b981",
        stroke: "#064e3b",
        strokeWidth: 3,
        ...o.values,
        path: initialPath,
      }),
    };
    return layer as Extract<MotionLayer, { kind: K }>;
  }

  if (kind === "text") {
    const o = options as CreateLayerOptions<"text">;
    const layer: MotionTextLayer = {
      ...baseCommon,
      kind: "text",
      name: o.name?.trim() || "Text",
      text: o.text ?? "Motion Studio",
      fontFamily: o.fontFamily?.trim() || "Inter, system-ui, sans-serif",
      fontSize: isFiniteNumber(o.fontSize) && o.fontSize > 0 ? o.fontSize : 56,
      fontWeight: isFiniteNumber(o.fontWeight) && o.fontWeight > 0 ? o.fontWeight : 700,
      lineHeight: isFiniteNumber(o.lineHeight) && o.lineHeight > 0 ? o.lineHeight : 1.15,
      letterSpacing: isFiniteNumber(o.letterSpacing) ? o.letterSpacing : 0,
      textAlign: o.textAlign ?? "center",
      values: createDefaultLayerValues({
        x: compW / 2,
        y: compH / 2,
        pivotX: 0,
        pivotY: 0,
        fill: "#f8fafc",
        ...o.values,
      }),
    };
    return layer as Extract<MotionLayer, { kind: K }>;
  }

  if (kind === "image") {
    const o = options as CreateLayerOptions<"image">;
    const intrinsicWidth = isFiniteNumber(o.intrinsicWidth) && o.intrinsicWidth > 0 ? o.intrinsicWidth : 320;
    const intrinsicHeight = isFiniteNumber(o.intrinsicHeight) && o.intrinsicHeight > 0 ? o.intrinsicHeight : 240;
    const width = isFiniteNumber(o.width) && o.width > 0 ? o.width : intrinsicWidth;
    const height = isFiniteNumber(o.height) && o.height > 0 ? o.height : intrinsicHeight;
    const layer: MotionImageLayer = {
      ...baseCommon,
      kind: "image",
      name: o.name?.trim() || "Image",
      src: o.src,
      intrinsicWidth,
      intrinsicHeight,
      width,
      height,
      ...(o.alt !== undefined ? { alt: o.alt } : {}),
      values: createDefaultLayerValues({
        x: compW / 2,
        y: compH / 2,
        pivotX: width / 2,
        pivotY: height / 2,
        fill: "transparent",
        ...o.values,
      }),
    };
    return layer as Extract<MotionLayer, { kind: K }>;
  }

  const o = options as CreateLayerOptions<"comp">;
  const layer: MotionCompLayer = {
    ...baseCommon,
    kind: "comp",
    name: o.name?.trim() || "Precomp",
    compositionId: o.compositionId,
    speed: snapMotionSpeed(o.speed ?? 1),
    values: createDefaultLayerValues({
      x: compW / 2,
      y: compH / 2,
      pivotX: compW / 2,
      pivotY: compH / 2,
      fill: "transparent",
      ...o.values,
    }),
  };
  return layer as Extract<MotionLayer, { kind: K }>;
}

/* ---------- Cycle Detection ---------- */

export function wouldCreateCompositionCycle(
  project: MotionProject,
  parentCompId: string,
  targetCompId: string,
): boolean {
  if (parentCompId === targetCompId) return true;
  const visited = new Set<string>();
  const stack: string[] = [targetCompId];

  while (stack.length > 0) {
    const currentId = stack.pop()!;
    if (currentId === parentCompId) return true;
    if (visited.has(currentId)) continue;
    visited.add(currentId);

    const comp = project.compositions[currentId];
    if (!comp) continue;
    for (const layer of comp.layers) {
      if (layer.kind === "comp") {
        stack.push(layer.compositionId);
      }
    }
  }
  return false;
}

export function findCompositionCycle(project: MotionProject): string[] | null {
  const state = new Map<string, "visiting" | "visited">();
  const path: string[] = [];

  const dfs = (compId: string): string[] | null => {
    state.set(compId, "visiting");
    path.push(compId);

    const comp = project.compositions[compId];
    if (comp) {
      for (const layer of comp.layers) {
        if (layer.kind !== "comp") continue;
        const nextId = layer.compositionId;
        const nextState = state.get(nextId);
        if (nextState === "visiting") {
          const cycleStart = path.indexOf(nextId);
          return [...path.slice(cycleStart), nextId];
        }
        if (!nextState) {
          const found = dfs(nextId);
          if (found) return found;
        }
      }
    }

    path.pop();
    state.set(compId, "visited");
    return null;
  };

  for (const compId of Object.keys(project.compositions)) {
    if (!state.has(compId)) {
      const cycle = dfs(compId);
      if (cycle) return cycle;
    }
  }
  return null;
}

export function getAvailablePrecompTargets(
  project: MotionProject,
  parentCompId: string,
): MotionComposition[] {
  return Object.values(project.compositions).filter(
    (comp) => !wouldCreateCompositionCycle(project, parentCompId, comp.id),
  );
}

/* ---------- Timing & Visibility Math ---------- */

export function getLayerSpeed(layer: MotionLayer): number {
  return layer.kind === "comp" ? layer.speed : 1;
}

export function getLayerDurationMs(layer: MotionLayer): number {
  const speed = getLayerSpeed(layer);
  return Math.max(0, (layer.sourceOutMs - layer.sourceInMs) / speed);
}

export function getLayerEndMs(layer: MotionLayer): number {
  return layer.startMs + getLayerDurationMs(layer);
}

export function parentTimeToSourceTime(layer: MotionLayer, parentMs: number): number {
  const speed = getLayerSpeed(layer);
  return layer.sourceInMs + (parentMs - layer.startMs) * speed;
}

export function sourceTimeToParentTime(layer: MotionLayer, sourceMs: number): number {
  const speed = getLayerSpeed(layer);
  return layer.startMs + (sourceMs - layer.sourceInMs) / speed;
}

/**
 * Determines whether a layer is active at parentMs within a composition of duration compDurationMs.
 *
 * Uses half-open [startMs, endMs) so adjacent/trimmed layers do not bleed at or past their trim out-point,
 * while allowing preview at the exact composition end (parentMs === compDurationMs) for layers whose
 * bar reaches compDurationMs. For precomps, also ensures the mapped source time is within the child
 * composition's [0, childCompDurationMs] range.
 */
export function isLayerVisibleAtTime(
  layer: MotionLayer,
  parentMs: number,
  compDurationMs: number,
  childCompDurationMs?: number,
): boolean {
  if (layer.visible === false) return false;
  if (layer.sourceOutMs <= layer.sourceInMs + MOTION_EPSILON) return false;

  const startMs = layer.startMs;
  const endMs = getLayerEndMs(layer);

  if (parentMs < startMs - MOTION_EPSILON) return false;
  if (parentMs > endMs + MOTION_EPSILON) return false;

  const atExactEnd = Math.abs(parentMs - endMs) <= MOTION_EPSILON;
  if (atExactEnd) {
    const reachesCompEnd =
      Math.abs(parentMs - compDurationMs) <= MOTION_EPSILON &&
      Math.abs(endMs - compDurationMs) <= MOTION_EPSILON;
    if (!reachesCompEnd) return false;
  }

  if (layer.kind === "comp" && childCompDurationMs !== undefined) {
    const sourceMs = parentTimeToSourceTime(layer, parentMs);
    if (sourceMs < -MOTION_EPSILON) {
      return false;
    }
  }

  return true;
}

/**
 * Authoritative source-range normalization for a linked comp layer against its target composition's duration.
 * Preserves startMs, speed, and already-valid ranges; clamps sourceInMs and sourceOutMs when the child
 * composition is shortened (including when sourceInMs itself exceeds the new duration).
 */
export function clampCompLayerSourceRange(
  layer: MotionCompLayer,
  targetDurationMs: number,
): MotionCompLayer {
  const safeTargetDuration = Math.max(MIN_LAYER_SOURCE_DURATION_MS, targetDurationMs);
  const maxIn = Math.max(0, safeTargetDuration - MIN_LAYER_SOURCE_DURATION_MS);
  const clampedIn = clamp(layer.sourceInMs, 0, maxIn);
  const minOut = clampedIn + MIN_LAYER_SOURCE_DURATION_MS;
  const maxOut = Math.max(minOut, safeTargetDuration);
  const clampedOut = clamp(layer.sourceOutMs, minOut, maxOut);

  if (
    Math.abs(clampedIn - layer.sourceInMs) <= MOTION_EPSILON &&
    Math.abs(clampedOut - layer.sourceOutMs) <= MOTION_EPSILON
  ) {
    return layer;
  }

  return {
    ...layer,
    sourceInMs: clampedIn,
    sourceOutMs: clampedOut,
  };
}

export function getLayerTimelineBounds(
  layer: MotionLayer,
  childCompDurationMs?: number,
): MotionLayerTimelineBounds {
  const speed = getLayerSpeed(layer);
  const durationMs = getLayerDurationMs(layer);
  const endMs = layer.startMs + durationMs;
  const minStartMs = layer.startMs - layer.sourceInMs / speed;
  const maxEndMs =
    childCompDurationMs !== undefined
      ? layer.startMs + (childCompDurationMs - layer.sourceInMs) / speed
      : undefined;

  return {
    startMs: layer.startMs,
    endMs,
    durationMs,
    sourceInMs: layer.sourceInMs,
    sourceOutMs: layer.sourceOutMs,
    speed,
    ...(childCompDurationMs !== undefined ? { sourceDurationMs: childCompDurationMs } : {}),
    minStartMs,
    ...(maxEndMs !== undefined ? { maxEndMs } : {}),
  };
}

export function getLayerLocalBounds(
  layer: MotionLayer,
  values: MotionLayerValues = layer.values,
  project?: MotionProject,
): MotionRectBounds {
  switch (layer.kind) {
    case "rect":
    case "ellipse":
    case "image":
      return makeRectBounds(0, 0, layer.width, layer.height);
    case "path": {
      const path = values.path ?? layer.values.path;
      return path ? getPathLocalBounds(path) : makeRectBounds(0, 0, 0, 0);
    }
    case "text": {
      const lines = layer.text.split("\n");
      const maxChars = lines.reduce((acc, line) => Math.max(acc, line.length), 1);
      const estWidth = Math.max(layer.fontSize * 0.6, maxChars * layer.fontSize * 0.58 + Math.max(0, maxChars - 1) * layer.letterSpacing);
      const estHeight = Math.max(layer.fontSize, lines.length * layer.fontSize * layer.lineHeight);
      if (layer.textAlign === "center") {
        return makeRectBounds(-estWidth / 2, -estHeight / 2, estWidth / 2, estHeight / 2);
      }
      if (layer.textAlign === "right") {
        return makeRectBounds(-estWidth, -estHeight / 2, 0, estHeight / 2);
      }
      return makeRectBounds(0, -estHeight / 2, estWidth, estHeight / 2);
    }
    case "comp": {
      const child = project?.compositions[layer.compositionId];
      const w = child ? child.width : DEFAULT_COMP_WIDTH;
      const h = child ? child.height : DEFAULT_COMP_HEIGHT;
      return makeRectBounds(0, 0, w, h);
    }
  }
}

export function getLayerWorldBounds(
  layer: MotionLayer,
  values: MotionLayerValues = layer.values,
  project?: MotionProject,
): MotionWorldBounds {
  const local = getLayerLocalBounds(layer, values, project);
  const matrix = getLayerTransformMatrix(values);
  return transformRectBounds(local, matrix);
}

/**
 * Computes both the spatial frame bounds (local & world) and timeline source bounds for a precomp layer.
 */
export function getPrecompFrameBounds(
  project: MotionProject,
  compLayer: MotionCompLayer,
  sampledValues?: MotionLayerValues,
): MotionPrecompFrameBounds | null {
  const childComp = project.compositions[compLayer.compositionId];
  if (!childComp) return null;
  const values = sampledValues ?? compLayer.values;
  const local = makeRectBounds(0, 0, childComp.width, childComp.height);
  const world = transformRectBounds(local, getLayerTransformMatrix(values));
  const timeline = getLayerTimelineBounds(compLayer, childComp.durationMs);
  return {
    compositionId: childComp.id,
    local,
    world,
    timeline,
  };
}

/* ---------- Validation & Normalization ---------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidVec2(value: unknown): value is MotionVec2 {
  return isRecord(value) && isFiniteNumber(value.x) && isFiniteNumber(value.y);
}

function isValidPathPoint(value: unknown): value is MotionPathPoint {
  if (!isRecord(value)) return false;
  if (!isFiniteNumber(value.x) || !isFiniteNumber(value.y)) return false;
  if (value.id !== undefined && typeof value.id !== "string") return false;
  if (value.inHandle !== undefined && !isValidVec2(value.inHandle)) return false;
  if (value.outHandle !== undefined && !isValidVec2(value.outHandle)) return false;
  return true;
}

export function isValidMotionPath(value: unknown): value is MotionPath {
  if (!isRecord(value)) return false;
  if (typeof value.closed !== "boolean") return false;
  if (!Array.isArray(value.points) || value.points.length === 0) return false;
  return value.points.every(isValidPathPoint);
}

function isValidCurve(value: unknown): value is Curve {
  if (!Array.isArray(value) || value.length < 2) return false;
  for (const anchor of value) {
    if (!isRecord(anchor)) return false;
    if (!isFiniteNumber(anchor.x) || !isFiniteNumber(anchor.y)) return false;
    if (anchor.i !== undefined && !isValidVec2(anchor.i)) return false;
    if (anchor.o !== undefined && !isValidVec2(anchor.o)) return false;
  }
  return true;
}

function normalizeCurveSafe(value: unknown): Curve {
  if (!isValidCurve(value)) return cloneCurve();
  const anchors: Anchor[] = value.map((a) => ({
    x: a.x,
    y: a.y,
    ...(a.i ? { i: { x: a.i.x, y: a.i.y } } : {}),
    ...(a.o ? { o: { x: a.o.x, y: a.o.y } } : {}),
  }));
  return normalize(anchors);
}

const VALID_LAYER_KINDS = new Set<string>(ALL_LAYER_KINDS);
const VALID_TEXT_ALIGNS = new Set<string>(["left", "center", "right"]);

export function validateMotionProject(input: unknown): MotionValidationResult {
  const issues: MotionValidationIssue[] = [];

  if (!isRecord(input)) {
    return { valid: false, issues: [{ path: "$", message: "Project must be a JSON object." }] };
  }

  if (input.version !== MOTION_PROJECT_VERSION) {
    issues.push({ path: "$.version", message: `Unsupported project version: ${String(input.version)}. Expected ${MOTION_PROJECT_VERSION}.` });
  }
  if (typeof input.id !== "string" || input.id.trim().length === 0) {
    issues.push({ path: "$.id", message: "Project id must be a non-empty string." });
  }
  if (typeof input.name !== "string" || input.name.trim().length === 0) {
    issues.push({ path: "$.name", message: "Project name must be a non-empty string." });
  }
  if (typeof input.rootCompositionId !== "string" || input.rootCompositionId.trim().length === 0) {
    issues.push({ path: "$.rootCompositionId", message: "rootCompositionId must be a non-empty string." });
  }
  if (!isRecord(input.compositions)) {
    issues.push({ path: "$.compositions", message: "compositions must be an object map." });
    return { valid: false, issues };
  }

  const comps = input.compositions;
  if (typeof input.rootCompositionId === "string" && !(input.rootCompositionId in comps)) {
    issues.push({
      path: "$.rootCompositionId",
      message: `Root composition "${input.rootCompositionId}" does not exist in compositions.`,
    });
  }

  for (const [compKey, rawComp] of Object.entries(comps)) {
    const compPath = `$.compositions.${compKey}`;
    if (!isRecord(rawComp)) {
      issues.push({ path: compPath, message: "Composition must be an object." });
      continue;
    }
    if (rawComp.id !== compKey) {
      issues.push({ path: `${compPath}.id`, message: `Composition id "${String(rawComp.id)}" must match key "${compKey}".` });
    }
    if (typeof rawComp.name !== "string" || rawComp.name.trim().length === 0) {
      issues.push({ path: `${compPath}.name`, message: "Composition name must be a non-empty string." });
    }
    if (!isFiniteNumber(rawComp.width) || rawComp.width <= 0) {
      issues.push({ path: `${compPath}.width`, message: "Composition width must be a positive number." });
    }
    if (!isFiniteNumber(rawComp.height) || rawComp.height <= 0) {
      issues.push({ path: `${compPath}.height`, message: "Composition height must be a positive number." });
    }
    if (!isFiniteNumber(rawComp.durationMs) || rawComp.durationMs < MIN_COMP_DURATION_MS) {
      issues.push({ path: `${compPath}.durationMs`, message: `Composition durationMs must be >= ${MIN_COMP_DURATION_MS}.` });
    }
    if (!Array.isArray(rawComp.layers)) {
      issues.push({ path: `${compPath}.layers`, message: "Composition layers must be an array." });
      continue;
    }

    const seenLayerIds = new Set<string>();
    rawComp.layers.forEach((rawLayer, idx) => {
      const layerPath = `${compPath}.layers[${idx}]`;
      if (!isRecord(rawLayer)) {
        issues.push({ path: layerPath, message: "Layer must be an object." });
        return;
      }
      if (typeof rawLayer.id !== "string" || rawLayer.id.trim().length === 0) {
        issues.push({ path: `${layerPath}.id`, message: "Layer id must be a non-empty string." });
      } else if (seenLayerIds.has(rawLayer.id)) {
        issues.push({ path: `${layerPath}.id`, message: `Duplicate layer id "${rawLayer.id}" in composition.` });
      } else {
        seenLayerIds.add(rawLayer.id);
      }

      if (typeof rawLayer.name !== "string") {
        issues.push({ path: `${layerPath}.name`, message: "Layer name must be a string." });
      }
      if (typeof rawLayer.kind !== "string" || !VALID_LAYER_KINDS.has(rawLayer.kind)) {
        issues.push({ path: `${layerPath}.kind`, message: `Invalid layer kind "${String(rawLayer.kind)}".` });
        return;
      }
      if (!isFiniteNumber(rawLayer.startMs)) {
        issues.push({ path: `${layerPath}.startMs`, message: "startMs must be a finite number." });
      }
      if (!isFiniteNumber(rawLayer.sourceInMs) || rawLayer.sourceInMs < 0) {
        issues.push({ path: `${layerPath}.sourceInMs`, message: "sourceInMs must be >= 0." });
      }
      if (
        !isFiniteNumber(rawLayer.sourceOutMs) ||
        (isFiniteNumber(rawLayer.sourceInMs) && rawLayer.sourceOutMs <= rawLayer.sourceInMs)
      ) {
        issues.push({ path: `${layerPath}.sourceOutMs`, message: "sourceOutMs must be greater than sourceInMs." });
      }

      if (!isRecord(rawLayer.values)) {
        issues.push({ path: `${layerPath}.values`, message: "Layer values must be an object." });
      } else {
        for (const numKey of ["x", "y", "scaleX", "scaleY", "rotation", "pivotX", "pivotY", "opacity", "strokeWidth"] as const) {
          if (!isFiniteNumber(rawLayer.values[numKey])) {
            issues.push({ path: `${layerPath}.values.${numKey}`, message: `${numKey} must be a finite number.` });
          }
        }
        for (const colorKey of ["fill", "stroke"] as const) {
          if (typeof rawLayer.values[colorKey] !== "string") {
            issues.push({ path: `${layerPath}.values.${colorKey}`, message: `${colorKey} must be a string.` });
          }
        }
        if (rawLayer.kind === "path" && !isValidMotionPath(rawLayer.values.path)) {
          issues.push({ path: `${layerPath}.values.path`, message: "Path layer requires a valid values.path." });
        }
      }

      if (rawLayer.kind === "rect") {
        if (!isFiniteNumber(rawLayer.width) || rawLayer.width <= 0) {
          issues.push({ path: `${layerPath}.width`, message: "Rect width must be > 0." });
        }
        if (!isFiniteNumber(rawLayer.height) || rawLayer.height <= 0) {
          issues.push({ path: `${layerPath}.height`, message: "Rect height must be > 0." });
        }
        if (!isFiniteNumber(rawLayer.cornerRadius) || rawLayer.cornerRadius < 0) {
          issues.push({ path: `${layerPath}.cornerRadius`, message: "Rect cornerRadius must be >= 0." });
        }
      } else if (rawLayer.kind === "ellipse") {
        if (!isFiniteNumber(rawLayer.width) || rawLayer.width <= 0) {
          issues.push({ path: `${layerPath}.width`, message: "Ellipse width must be > 0." });
        }
        if (!isFiniteNumber(rawLayer.height) || rawLayer.height <= 0) {
          issues.push({ path: `${layerPath}.height`, message: "Ellipse height must be > 0." });
        }
      } else if (rawLayer.kind === "text") {
        if (typeof rawLayer.text !== "string") {
          issues.push({ path: `${layerPath}.text`, message: "Text layer text must be a string." });
        }
        if (!isFiniteNumber(rawLayer.fontSize) || rawLayer.fontSize <= 0) {
          issues.push({ path: `${layerPath}.fontSize`, message: "Text fontSize must be > 0." });
        }
        if (typeof rawLayer.textAlign !== "string" || !VALID_TEXT_ALIGNS.has(rawLayer.textAlign)) {
          issues.push({ path: `${layerPath}.textAlign`, message: "Invalid textAlign." });
        }
      } else if (rawLayer.kind === "image") {
        if (typeof rawLayer.src !== "string" || rawLayer.src.length === 0) {
          issues.push({ path: `${layerPath}.src`, message: "Image src must be a non-empty string." });
        }
        if (!isFiniteNumber(rawLayer.intrinsicWidth) || rawLayer.intrinsicWidth <= 0) {
          issues.push({ path: `${layerPath}.intrinsicWidth`, message: "Image intrinsicWidth must be > 0." });
        }
        if (!isFiniteNumber(rawLayer.intrinsicHeight) || rawLayer.intrinsicHeight <= 0) {
          issues.push({ path: `${layerPath}.intrinsicHeight`, message: "Image intrinsicHeight must be > 0." });
        }
      } else if (rawLayer.kind === "comp") {
        if (typeof rawLayer.compositionId !== "string" || !(rawLayer.compositionId in comps)) {
          issues.push({
            path: `${layerPath}.compositionId`,
            message: `Comp layer references missing composition "${String(rawLayer.compositionId)}".`,
          });
        }
        if (!isMotionSpeed(rawLayer.speed)) {
          issues.push({
            path: `${layerPath}.speed`,
            message: `Comp layer speed must be one of ${MOTION_SPEED_OPTIONS.join(", ")}.`,
          });
        }
      }

      if (!isRecord(rawLayer.tracks)) {
        issues.push({ path: `${layerPath}.tracks`, message: "Layer tracks must be an object." });
      } else {
        const basePath = isRecord(rawLayer.values) && isValidMotionPath(rawLayer.values.path)
          ? rawLayer.values.path
          : undefined;

        for (const [trackKey, rawTrack] of Object.entries(rawLayer.tracks)) {
          if (rawTrack === undefined) continue;
          if (!(trackKey in MOTION_PROPERTY_REGISTRY)) {
            issues.push({ path: `${layerPath}.tracks.${trackKey}`, message: `Unknown track property "${trackKey}".` });
            continue;
          }
          if (!Array.isArray(rawTrack)) {
            issues.push({ path: `${layerPath}.tracks.${trackKey}`, message: "Track must be an array of keyframes." });
            continue;
          }
          const spec = MOTION_PROPERTY_REGISTRY[trackKey as MotionPropertyKey];
          let refPath: MotionPath | undefined = basePath;

          rawTrack.forEach((rawKf, kfIdx) => {
            const kfPath = `${layerPath}.tracks.${trackKey}[${kfIdx}]`;
            if (!isRecord(rawKf)) {
              issues.push({ path: kfPath, message: "Keyframe must be an object." });
              return;
            }
            if (typeof rawKf.id !== "string" || rawKf.id.length === 0) {
              issues.push({ path: `${kfPath}.id`, message: "Keyframe id must be a non-empty string." });
            }
            if (!isFiniteNumber(rawKf.timeMs)) {
              issues.push({ path: `${kfPath}.timeMs`, message: "Keyframe timeMs must be a finite number." });
            }
            if (!isValidCurve(rawKf.curve)) {
              issues.push({ path: `${kfPath}.curve`, message: "Keyframe curve must be a valid Curve with >= 2 anchors." });
            }
            if (spec.valueKind === "number" && !isFiniteNumber(rawKf.value)) {
              issues.push({ path: `${kfPath}.value`, message: "Numeric keyframe value must be a finite number." });
            } else if (spec.valueKind === "color" && typeof rawKf.value !== "string") {
              issues.push({ path: `${kfPath}.value`, message: "Color keyframe value must be a string." });
            } else if (spec.valueKind === "path") {
              if (!isValidMotionPath(rawKf.value)) {
                issues.push({ path: `${kfPath}.value`, message: "Path keyframe value must be a valid MotionPath." });
              } else if (refPath && !arePathsCompatible(refPath, rawKf.value)) {
                issues.push({
                  path: `${kfPath}.value`,
                  message: "Path keyframe must match point count, order, and closed state of the layer path.",
                });
              } else if (!refPath) {
                refPath = rawKf.value;
              }
            }
          });
        }
      }
    });
  }

  if (issues.length === 0) {
    const cycle = findCompositionCycle(input as unknown as MotionProject);
    if (cycle) {
      issues.push({
        path: "$.compositions",
        message: `Precomp cycle detected: ${cycle.join(" -> ")}.`,
      });
    }
  }

  return { valid: issues.length === 0, issues };
}

function sortAndDedupeKeyframes<T>(keyframes: MotionKeyframe<T>[]): MotionKeyframe<T>[] {
  const sorted = [...keyframes].sort((a, b) => a.timeMs - b.timeMs);
  const result: MotionKeyframe<T>[] = [];
  for (const kf of sorted) {
    const prev = result[result.length - 1];
    if (prev && Math.abs(prev.timeMs - kf.timeMs) <= MOTION_EPSILON) {
      result[result.length - 1] = kf;
    } else {
      result.push(kf);
    }
  }
  return result;
}

/**
 * Safely normalizes an untrusted project object at load/import boundaries.
 * Returns null if the input cannot be recovered into a valid v1 MotionProject.
 */
export function normalizeMotionProject(input: unknown): MotionProject | null {
  if (!isRecord(input)) return null;
  if (input.version !== MOTION_PROJECT_VERSION) return null;
  if (!isRecord(input.compositions)) return null;

  const projectId = typeof input.id === "string" && input.id.trim() ? input.id.trim() : createMotionId("proj");
  const projectName = typeof input.name === "string" && input.name.trim() ? input.name.trim() : "Untitled Motion Project";

  const normalizedComps: Record<string, MotionComposition> = {};

  for (const [compKey, rawComp] of Object.entries(input.compositions)) {
    if (!isRecord(rawComp)) continue;
    const compId = typeof rawComp.id === "string" && rawComp.id.trim() ? rawComp.id.trim() : compKey;
    const width = isFiniteNumber(rawComp.width) && rawComp.width > 0 ? Math.round(rawComp.width) : DEFAULT_COMP_WIDTH;
    const height = isFiniteNumber(rawComp.height) && rawComp.height > 0 ? Math.round(rawComp.height) : DEFAULT_COMP_HEIGHT;
    const durationMs =
      isFiniteNumber(rawComp.durationMs) && rawComp.durationMs >= MIN_COMP_DURATION_MS
        ? Math.round(rawComp.durationMs)
        : DEFAULT_COMP_DURATION_MS;

    const layers: MotionLayer[] = [];
    const seenLayerIds = new Set<string>();
    const rawLayers = Array.isArray(rawComp.layers) ? rawComp.layers : [];

    for (const rawLayer of rawLayers) {
      if (!isRecord(rawLayer)) continue;
      if (typeof rawLayer.kind !== "string" || !VALID_LAYER_KINDS.has(rawLayer.kind)) continue;
      const kind = rawLayer.kind as MotionLayerKind;

      let layerId = typeof rawLayer.id === "string" && rawLayer.id.trim() ? rawLayer.id.trim() : createMotionId("layer");
      while (seenLayerIds.has(layerId)) {
        layerId = createMotionId("layer");
      }
      seenLayerIds.add(layerId);

      const startMs = isFiniteNumber(rawLayer.startMs) ? rawLayer.startMs : 0;
      const sourceInMs = isFiniteNumber(rawLayer.sourceInMs) ? Math.max(0, rawLayer.sourceInMs) : 0;
      const sourceOutMs = isFiniteNumber(rawLayer.sourceOutMs)
        ? Math.max(sourceInMs + MIN_LAYER_SOURCE_DURATION_MS, rawLayer.sourceOutMs)
        : sourceInMs + durationMs;

      const rv = isRecord(rawLayer.values) ? rawLayer.values : {};
      const basePath =
        kind === "path"
          ? isValidMotionPath(rv.path)
            ? cloneMotionPath(rv.path)
            : createDefaultPath()
          : undefined;

      const values: MotionLayerValues = {
        x: isFiniteNumber(rv.x) ? rv.x : width / 2,
        y: isFiniteNumber(rv.y) ? rv.y : height / 2,
        scaleX: isFiniteNumber(rv.scaleX) ? rv.scaleX : 1,
        scaleY: isFiniteNumber(rv.scaleY) ? rv.scaleY : 1,
        rotation: isFiniteNumber(rv.rotation) ? rv.rotation : 0,
        pivotX: isFiniteNumber(rv.pivotX) ? rv.pivotX : 0,
        pivotY: isFiniteNumber(rv.pivotY) ? rv.pivotY : 0,
        opacity: isFiniteNumber(rv.opacity) ? clamp(rv.opacity, 0, 1) : 1,
        fill: typeof rv.fill === "string" ? rv.fill : "#6366f1",
        stroke: typeof rv.stroke === "string" ? rv.stroke : "transparent",
        strokeWidth: isFiniteNumber(rv.strokeWidth) ? Math.max(0, rv.strokeWidth) : 0,
        ...(basePath ? { path: basePath } : {}),
      };

      const tracks: MotionTrackMap = {};
      if (isRecord(rawLayer.tracks)) {
        for (const propKey of MOTION_PROPERTY_KEYS) {
          const rawTrack = rawLayer.tracks[propKey];
          if (!Array.isArray(rawTrack) || rawTrack.length === 0) continue;
          const spec = MOTION_PROPERTY_REGISTRY[propKey];
          const kfs: MotionKeyframe<unknown>[] = [];

          for (const rawKf of rawTrack) {
            if (!isRecord(rawKf) || !isFiniteNumber(rawKf.timeMs)) continue;
            const kfId = typeof rawKf.id === "string" && rawKf.id.trim() ? rawKf.id.trim() : createMotionId("kf");
            const curve = normalizeCurveSafe(rawKf.curve);

            if (spec.valueKind === "number" && isFiniteNumber(rawKf.value)) {
              const val =
                propKey === "opacity"
                  ? clamp(rawKf.value, 0, 1)
                  : propKey === "strokeWidth"
                    ? Math.max(0, rawKf.value)
                    : rawKf.value;
              kfs.push({ id: kfId, timeMs: rawKf.timeMs, value: val, curve });
            } else if (spec.valueKind === "color" && typeof rawKf.value === "string") {
              kfs.push({ id: kfId, timeMs: rawKf.timeMs, value: rawKf.value, curve });
            } else if (spec.valueKind === "path" && basePath && isValidMotionPath(rawKf.value)) {
              if (arePathsCompatible(basePath, rawKf.value)) {
                kfs.push({ id: kfId, timeMs: rawKf.timeMs, value: cloneMotionPath(rawKf.value), curve });
              }
            }
          }

          if (kfs.length > 0) {
            (tracks as Record<string, MotionKeyframe<unknown>[]>)[propKey] = sortAndDedupeKeyframes(kfs);
          }
        }
      }

      const common: MotionLayerBase = {
        id: layerId,
        name: typeof rawLayer.name === "string" && rawLayer.name.trim() ? rawLayer.name.trim() : kind,
        visible: rawLayer.visible !== false,
        locked: rawLayer.locked === true,
        startMs,
        sourceInMs,
        sourceOutMs,
        values,
        tracks,
      };

      if (kind === "rect") {
        layers.push({
          ...common,
          kind: "rect",
          width: isFiniteNumber(rawLayer.width) && rawLayer.width > 0 ? rawLayer.width : 200,
          height: isFiniteNumber(rawLayer.height) && rawLayer.height > 0 ? rawLayer.height : 120,
          cornerRadius: isFiniteNumber(rawLayer.cornerRadius) && rawLayer.cornerRadius >= 0 ? rawLayer.cornerRadius : 0,
        });
      } else if (kind === "ellipse") {
        layers.push({
          ...common,
          kind: "ellipse",
          width: isFiniteNumber(rawLayer.width) && rawLayer.width > 0 ? rawLayer.width : 160,
          height: isFiniteNumber(rawLayer.height) && rawLayer.height > 0 ? rawLayer.height : 160,
        });
      } else if (kind === "path") {
        layers.push({ ...common, kind: "path" });
      } else if (kind === "text") {
        layers.push({
          ...common,
          kind: "text",
          text: typeof rawLayer.text === "string" ? rawLayer.text : "Text",
          fontFamily: typeof rawLayer.fontFamily === "string" && rawLayer.fontFamily.trim() ? rawLayer.fontFamily : "Inter, system-ui, sans-serif",
          fontSize: isFiniteNumber(rawLayer.fontSize) && rawLayer.fontSize > 0 ? rawLayer.fontSize : 48,
          fontWeight: isFiniteNumber(rawLayer.fontWeight) && rawLayer.fontWeight > 0 ? rawLayer.fontWeight : 700,
          lineHeight: isFiniteNumber(rawLayer.lineHeight) && rawLayer.lineHeight > 0 ? rawLayer.lineHeight : 1.15,
          letterSpacing: isFiniteNumber(rawLayer.letterSpacing) ? rawLayer.letterSpacing : 0,
          textAlign: typeof rawLayer.textAlign === "string" && VALID_TEXT_ALIGNS.has(rawLayer.textAlign)
            ? (rawLayer.textAlign as MotionTextAlign)
            : "center",
        });
      } else if (kind === "image") {
        if (typeof rawLayer.src !== "string" || rawLayer.src.length === 0) continue;
        const intrinsicWidth = isFiniteNumber(rawLayer.intrinsicWidth) && rawLayer.intrinsicWidth > 0 ? rawLayer.intrinsicWidth : 320;
        const intrinsicHeight = isFiniteNumber(rawLayer.intrinsicHeight) && rawLayer.intrinsicHeight > 0 ? rawLayer.intrinsicHeight : 240;
        layers.push({
          ...common,
          kind: "image",
          src: rawLayer.src,
          intrinsicWidth,
          intrinsicHeight,
          width: isFiniteNumber(rawLayer.width) && rawLayer.width > 0 ? rawLayer.width : intrinsicWidth,
          height: isFiniteNumber(rawLayer.height) && rawLayer.height > 0 ? rawLayer.height : intrinsicHeight,
          ...(typeof rawLayer.alt === "string" ? { alt: rawLayer.alt } : {}),
        });
      } else if (kind === "comp") {
        if (typeof rawLayer.compositionId !== "string" || rawLayer.compositionId.trim().length === 0) continue;
        layers.push({
          ...common,
          kind: "comp",
          compositionId: rawLayer.compositionId.trim(),
          speed: snapMotionSpeed(rawLayer.speed),
        });
      }
    }

    normalizedComps[compId] = {
      id: compId,
      name: typeof rawComp.name === "string" && rawComp.name.trim() ? rawComp.name.trim() : "Comp",
      width,
      height,
      durationMs,
      ...(typeof rawComp.background === "string" ? { background: rawComp.background } : {}),
      layers,
    };
  }

  const compIds = Object.keys(normalizedComps);
  if (compIds.length === 0) return null;

  const rootCompositionId =
    typeof input.rootCompositionId === "string" && input.rootCompositionId in normalizedComps
      ? input.rootCompositionId
      : compIds[0];

  const project: MotionProject = {
    version: MOTION_PROJECT_VERSION,
    id: projectId,
    name: projectName,
    rootCompositionId,
    compositions: normalizedComps,
  };

  // Strip comp layers that reference missing compositions or would form a cycle.
  for (const comp of Object.values(project.compositions)) {
    const safeLayers: MotionLayer[] = [];
    for (const layer of comp.layers) {
      if (layer.kind === "comp") {
        const target = project.compositions[layer.compositionId];
        if (!target) continue;
        if (wouldCreateCompositionCycle(project, comp.id, layer.compositionId)) continue;
        const safeIn = Math.max(0, layer.sourceInMs);
        const safeOut = Math.max(safeIn + MIN_LAYER_SOURCE_DURATION_MS, layer.sourceOutMs);
        safeLayers.push(
          safeIn === layer.sourceInMs && safeOut === layer.sourceOutMs
            ? layer
            : { ...layer, sourceInMs: safeIn, sourceOutMs: safeOut },
        );
      } else {
        safeLayers.push(layer);
      }
    }
    comp.layers = safeLayers;
  }

  return project;
}

/* ---------- Pure Sampling Engine ---------- */

export function sampleTrackAtSourceTime<K extends MotionPropertyKey>(
  layer: MotionLayer,
  prop: K,
  sourceMs: number,
): MotionPropertyValueMap[K] | undefined {
  const track = layer.tracks[prop] as MotionKeyframe<MotionPropertyValueMap[K]>[] | undefined;
  const fallback = layer.values[prop] as MotionPropertyValueMap[K] | undefined;

  if (!track || track.length === 0) {
    if (prop === "path" && fallback) {
      return cloneMotionPath(fallback as MotionPath) as MotionPropertyValueMap[K];
    }
    return fallback;
  }

  if (sourceMs <= track[0].timeMs + MOTION_EPSILON) {
    const v = track[0].value;
    return (prop === "path" ? cloneMotionPath(v as MotionPath) : v) as MotionPropertyValueMap[K];
  }

  const last = track[track.length - 1];
  if (sourceMs >= last.timeMs - MOTION_EPSILON) {
    const v = last.value;
    return (prop === "path" ? cloneMotionPath(v as MotionPath) : v) as MotionPropertyValueMap[K];
  }

  // Binary search for interval [track[lo], track[lo + 1]] containing sourceMs.
  let lo = 0;
  let hi = track.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (track[mid].timeMs <= sourceMs) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const k0 = track[lo];
  const k1 = track[lo + 1];
  const dt = k1.timeMs - k0.timeMs;
  if (dt <= MOTION_EPSILON) {
    const v = k1.value;
    return (prop === "path" ? cloneMotionPath(v as MotionPath) : v) as MotionPropertyValueMap[K];
  }

  const t = clamp((sourceMs - k0.timeMs) / dt, 0, 1);
  const eased = yAt(k0.curve, t);
  const spec = MOTION_PROPERTY_REGISTRY[prop];

  if (spec.valueKind === "number") {
    const raw = lerp(k0.value as number, k1.value as number, eased);
    if (prop === "opacity") return clamp(raw, 0, 1) as MotionPropertyValueMap[K];
    if (prop === "strokeWidth") return Math.max(0, raw) as MotionPropertyValueMap[K];
    return raw as MotionPropertyValueMap[K];
  }

  if (spec.valueKind === "color") {
    return interpolateColor(k0.value as string, k1.value as string, eased) as MotionPropertyValueMap[K];
  }

  return interpolatePath(k0.value as MotionPath, k1.value as MotionPath, eased) as MotionPropertyValueMap[K];
}

export function sampleLayerValuesAtSourceTime(layer: MotionLayer, sourceMs: number): MotionLayerValues {
  const pathVal =
    layer.kind === "path"
      ? sampleTrackAtSourceTime(layer, "path", sourceMs) ?? layer.values.path
      : undefined;

  return {
    x: sampleTrackAtSourceTime(layer, "x", sourceMs) ?? layer.values.x,
    y: sampleTrackAtSourceTime(layer, "y", sourceMs) ?? layer.values.y,
    scaleX: sampleTrackAtSourceTime(layer, "scaleX", sourceMs) ?? layer.values.scaleX,
    scaleY: sampleTrackAtSourceTime(layer, "scaleY", sourceMs) ?? layer.values.scaleY,
    rotation: sampleTrackAtSourceTime(layer, "rotation", sourceMs) ?? layer.values.rotation,
    pivotX: sampleTrackAtSourceTime(layer, "pivotX", sourceMs) ?? layer.values.pivotX,
    pivotY: sampleTrackAtSourceTime(layer, "pivotY", sourceMs) ?? layer.values.pivotY,
    opacity: sampleTrackAtSourceTime(layer, "opacity", sourceMs) ?? layer.values.opacity,
    fill: sampleTrackAtSourceTime(layer, "fill", sourceMs) ?? layer.values.fill,
    stroke: sampleTrackAtSourceTime(layer, "stroke", sourceMs) ?? layer.values.stroke,
    strokeWidth: sampleTrackAtSourceTime(layer, "strokeWidth", sourceMs) ?? layer.values.strokeWidth,
    ...(pathVal ? { path: pathVal } : {}),
  };
}

export interface SampleCompositionOptions {
  /** Include layers that are not visible at timeMs (with visible: false). Default false. */
  includeHidden?: boolean;
  /** Maximum nested precomp recursion depth. Default MAX_PRECOMP_DEPTH. */
  maxDepth?: number;
}

function getProceduralSvgPathD(layer: MotionLayer, values: MotionLayerValues): string | undefined {
  if (layer.kind === "path" && values.path) {
    return pathToSvgD(values.path);
  }
  if (layer.kind === "rect") {
    return rectToSvgD(layer.width, layer.height, layer.cornerRadius);
  }
  if (layer.kind === "ellipse") {
    return ellipseToSvgD(layer.width, layer.height);
  }
  return undefined;
}

function sampleCompositionInternal(
  project: MotionProject,
  compId: string,
  timeMs: number,
  options: SampleCompositionOptions,
  visited: ReadonlySet<string>,
  depth: number,
): SampledCompositionFrame | null {
  const comp = project.compositions[compId];
  if (!comp) return null;

  const maxDepth = options.maxDepth ?? MAX_PRECOMP_DEPTH;
  const clampedTimeMs = clamp(timeMs, 0, comp.durationMs);
  const nextVisited = new Set(visited);
  nextVisited.add(compId);

  const sampledLayers: SampledMotionLayer[] = [];

  for (const layer of comp.layers) {
    const childComp = layer.kind === "comp" ? project.compositions[layer.compositionId] : undefined;
    const visible = isLayerVisibleAtTime(layer, clampedTimeMs, comp.durationMs, childComp?.durationMs);

    if (!visible && !options.includeHidden) {
      continue;
    }

    const sourceTimeMs = parentTimeToSourceTime(layer, clampedTimeMs);
    const values = sampleLayerValuesAtSourceTime(layer, sourceTimeMs);
    const matrix = getLayerTransformMatrix(values);
    const svgTransform = getLayerSvgTransform(values);
    const cssTransform = getLayerCssTransform(values);
    const localBounds = getLayerLocalBounds(layer, values, project);
    const worldBounds = transformRectBounds(localBounds, matrix);
    const svgPathD = getProceduralSvgPathD(layer, values);

    let childFrame: SampledCompositionFrame | undefined;
    if (
      layer.kind === "comp" &&
      visible &&
      childComp &&
      depth < maxDepth &&
      !nextVisited.has(layer.compositionId)
    ) {
      childFrame =
        sampleCompositionInternal(project, layer.compositionId, sourceTimeMs, options, nextVisited, depth + 1) ??
        undefined;
    }

    sampledLayers.push({
      layer,
      visible,
      parentTimeMs: clampedTimeMs,
      sourceTimeMs,
      values,
      matrix,
      svgTransform,
      cssTransform,
      ...(svgPathD !== undefined ? { svgPathD } : {}),
      localBounds,
      worldBounds,
      ...(childFrame ? { childFrame } : {}),
    });
  }

  return {
    compositionId: comp.id,
    width: comp.width,
    height: comp.height,
    durationMs: comp.durationMs,
    timeMs: clampedTimeMs,
    layers: sampledLayers,
  };
}

export function sampleComposition(
  project: MotionProject,
  compId: string,
  timeMs: number,
  options: SampleCompositionOptions = {},
): SampledCompositionFrame | null {
  return sampleCompositionInternal(project, compId, timeMs, options, new Set<string>(), 0);
}

export function sampleLayerAtParentTime(
  project: MotionProject,
  compId: string,
  layerId: string,
  parentMs: number,
): SampledMotionLayer | null {
  const comp = project.compositions[compId];
  if (!comp) return null;
  const layer = comp.layers.find((l) => l.id === layerId);
  if (!layer) return null;

  const childComp = layer.kind === "comp" ? project.compositions[layer.compositionId] : undefined;
  const visible = isLayerVisibleAtTime(layer, parentMs, comp.durationMs, childComp?.durationMs);
  const sourceTimeMs = parentTimeToSourceTime(layer, parentMs);
  const values = sampleLayerValuesAtSourceTime(layer, sourceTimeMs);
  const matrix = getLayerTransformMatrix(values);
  const localBounds = getLayerLocalBounds(layer, values, project);
  const worldBounds = transformRectBounds(localBounds, matrix);
  const svgPathD = getProceduralSvgPathD(layer, values);

  return {
    layer,
    visible,
    parentTimeMs: parentMs,
    sourceTimeMs,
    values,
    matrix,
    svgTransform: getLayerSvgTransform(values),
    cssTransform: getLayerCssTransform(values),
    ...(svgPathD !== undefined ? { svgPathD } : {}),
    localBounds,
    worldBounds,
  };
}

/* ---------- Immutable Project & Composition Operations ---------- */

function mapComposition(
  project: MotionProject,
  compId: string,
  fn: (comp: MotionComposition) => MotionComposition | null,
): MotionProject {
  const comp = project.compositions[compId];
  if (!comp) return project;
  const nextComp = fn(comp);
  if (!nextComp || nextComp === comp) return project;
  return {
    ...project,
    compositions: {
      ...project.compositions,
      [compId]: nextComp,
    },
  };
}

function mapLayer(
  project: MotionProject,
  compId: string,
  layerId: string,
  fn: (layer: MotionLayer, comp: MotionComposition) => MotionLayer | null,
): MotionProject {
  return mapComposition(project, compId, (comp) => {
    const idx = comp.layers.findIndex((l) => l.id === layerId);
    if (idx === -1) return null;
    const current = comp.layers[idx];
    const next = fn(current, comp);
    if (!next || next === current) return null;
    const layers = [...comp.layers];
    layers[idx] = next;
    return { ...comp, layers };
  });
}

export function addComposition(project: MotionProject, comp: MotionComposition): MotionProject {
  if (project.compositions[comp.id]) return project;
  return {
    ...project,
    compositions: {
      ...project.compositions,
      [comp.id]: structuredClone(comp),
    },
  };
}

export function updateComposition(
  project: MotionProject,
  compId: string,
  patch: Partial<Pick<MotionComposition, "name" | "width" | "height" | "durationMs" | "background">>,
): MotionProject {
  const existing = project.compositions[compId];
  if (!existing) return project;

  const nextDurationMs =
    isFiniteNumber(patch.durationMs) && patch.durationMs >= MIN_COMP_DURATION_MS
      ? Math.round(patch.durationMs)
      : existing.durationMs;

  const nextComp: MotionComposition = {
    ...existing,
    ...(patch.name !== undefined && patch.name.trim() ? { name: patch.name.trim() } : {}),
    ...(isFiniteNumber(patch.width) && patch.width > 0 ? { width: Math.round(patch.width) } : {}),
    ...(isFiniteNumber(patch.height) && patch.height > 0 ? { height: Math.round(patch.height) } : {}),
    durationMs: nextDurationMs,
    ...(patch.background !== undefined ? { background: patch.background } : {}),
  };

  const nextCompositions: Record<string, MotionComposition> = {
    ...project.compositions,
    [compId]: nextComp,
  };

  // Keep every referencing comp layer's sourceInMs/sourceOutMs consistent with the updated child duration.
  if (nextDurationMs !== existing.durationMs) {
    for (const [id, comp] of Object.entries(nextCompositions)) {
      if (id === compId) continue;
      let changed = false;
      const nextLayers = comp.layers.map((layer) => {
        if (layer.kind !== "comp" || layer.compositionId !== compId) return layer;
        const normalized = clampCompLayerSourceRange(layer, nextDurationMs);
        if (normalized !== layer) changed = true;
        return normalized;
      });
      if (changed) {
        nextCompositions[id] = { ...comp, layers: nextLayers };
      }
    }
  }

  return {
    ...project,
    compositions: nextCompositions,
  };
}

export function removeComposition(project: MotionProject, compId: string): MotionProject {
  if (compId === project.rootCompositionId || !project.compositions[compId]) {
    return project;
  }
  const nextComps: Record<string, MotionComposition> = {};
  for (const [id, comp] of Object.entries(project.compositions)) {
    if (id === compId) continue;
    nextComps[id] = {
      ...comp,
      layers: comp.layers.filter((layer) => !(layer.kind === "comp" && layer.compositionId === compId)),
    };
  }
  return {
    ...project,
    compositions: nextComps,
  };
}

/**
 * Inserts a layer into a composition (default index 0 = frontmost).
 * Rejects comp layers that reference missing compositions or would create a precomp cycle.
 */
export function addLayer(
  project: MotionProject,
  compId: string,
  layer: MotionLayer,
  insertIndex = 0,
): MotionProject {
  if (layer.kind === "comp") {
    if (!project.compositions[layer.compositionId]) return project;
    if (wouldCreateCompositionCycle(project, compId, layer.compositionId)) return project;
  }

  return mapComposition(project, compId, (comp) => {
    const idx = clamp(insertIndex, 0, comp.layers.length);
    const layers = [...comp.layers];
    layers.splice(idx, 0, structuredClone(layer));
    return { ...comp, layers };
  });
}

export function removeLayers(
  project: MotionProject,
  compId: string,
  layerIds: readonly string[],
): MotionProject {
  if (layerIds.length === 0) return project;
  const idSet = new Set(layerIds);
  return mapComposition(project, compId, (comp) => {
    const layers = comp.layers.filter((l) => !idSet.has(l.id));
    if (layers.length === comp.layers.length) return null;
    return { ...comp, layers };
  });
}

export function reorderLayer(
  project: MotionProject,
  compId: string,
  layerId: string,
  targetIndex: number,
): MotionProject {
  return mapComposition(project, compId, (comp) => {
    const fromIndex = comp.layers.findIndex((l) => l.id === layerId);
    if (fromIndex === -1) return null;
    const toIndex = clamp(targetIndex, 0, comp.layers.length - 1);
    if (fromIndex === toIndex) return null;
    const layers = [...comp.layers];
    const [moved] = layers.splice(fromIndex, 1);
    layers.splice(toIndex, 0, moved);
    return { ...comp, layers };
  });
}

export function updateLayer(
  project: MotionProject,
  compId: string,
  layerId: string,
  updater: (layer: MotionLayer) => MotionLayer,
): MotionProject {
  return mapLayer(project, compId, layerId, (layer) => {
    const updated = updater(structuredClone(layer));
    if (updated.kind === "comp") {
      if (!project.compositions[updated.compositionId]) return null;
      if (wouldCreateCompositionCycle(project, compId, updated.compositionId)) return null;
    }
    return updated;
  });
}

/* ---------- Timeline Bar & Speed Edits ---------- */

/**
 * Moves a layer's timeline bar to nextStartMs.
 * Because keyframes live in source time, all keyframes shift in parent view while preserving source time.
 */
export function moveLayerBar(
  project: MotionProject,
  compId: string,
  layerId: string,
  nextStartMs: number,
): MotionProject {
  if (!isFiniteNumber(nextStartMs)) return project;
  return mapLayer(project, compId, layerId, (layer) => ({
    ...layer,
    startMs: nextStartMs,
  }));
}

/**
 * Trims the left edge of a layer bar to nextStartMs while keeping source alignment fixed
 * (and keeping the right edge fixed).
 */
export function trimLayerLeft(
  project: MotionProject,
  compId: string,
  layerId: string,
  nextStartMs: number,
): MotionProject {
  if (!isFiniteNumber(nextStartMs)) return project;
  return mapLayer(project, compId, layerId, (layer) => {
    const speed = getLayerSpeed(layer);
    const deltaParentMs = nextStartMs - layer.startMs;
    const rawSourceInMs = layer.sourceInMs + deltaParentMs * speed;
    const maxSourceInMs = layer.sourceOutMs - MIN_LAYER_SOURCE_DURATION_MS;
    const clampedSourceInMs = clamp(rawSourceInMs, 0, Math.max(0, maxSourceInMs));
    const alignedStartMs = layer.startMs + (clampedSourceInMs - layer.sourceInMs) / speed;

    return {
      ...layer,
      startMs: alignedStartMs,
      sourceInMs: clampedSourceInMs,
    };
  });
}

/**
 * Trims or extends the right edge of a layer bar to nextEndMs by adjusting sourceOutMs.
 * Comp layers can be extended past their child durationMs (holding the final frame).
 */
export function trimLayerRight(
  project: MotionProject,
  compId: string,
  layerId: string,
  nextEndMs: number,
): MotionProject {
  if (!isFiniteNumber(nextEndMs)) return project;
  return mapLayer(project, compId, layerId, (layer) => {
    const speed = getLayerSpeed(layer);
    const rawSourceOutMs = layer.sourceInMs + (nextEndMs - layer.startMs) * speed;
    const minSourceOutMs = layer.sourceInMs + MIN_LAYER_SOURCE_DURATION_MS;
    const nextSourceOutMs = Math.max(minSourceOutMs, rawSourceOutMs);

    return {
      ...layer,
      sourceOutMs: nextSourceOutMs,
    };
  });
}

/**
 * Changes only the playback speed of a comp layer (bar width scales as (sourceOutMs - sourceInMs) / speed).
 */
export function setCompLayerSpeed(
  project: MotionProject,
  compId: string,
  layerId: string,
  speed: MotionSpeed,
): MotionProject {
  if (!isMotionSpeed(speed)) return project;
  return mapLayer(project, compId, layerId, (layer) => {
    if (layer.kind !== "comp") return null;
    if (layer.speed === speed) return null;
    return {
      ...layer,
      speed,
    };
  });
}

/* ---------- Keyframe & Property Value Edits ---------- */

function sanitizePropertyValue<K extends MotionPropertyKey>(
  prop: K,
  value: MotionPropertyValueMap[K],
): MotionPropertyValueMap[K] {
  if (prop === "opacity") return clamp(value as number, 0, 1) as MotionPropertyValueMap[K];
  if (prop === "strokeWidth") return Math.max(0, value as number) as MotionPropertyValueMap[K];
  if (prop === "path") return cloneMotionPath(value as MotionPath) as MotionPropertyValueMap[K];
  return value;
}

export function setLayerBaseValue<K extends MotionPropertyKey>(
  project: MotionProject,
  compId: string,
  layerId: string,
  prop: K,
  value: MotionPropertyValueMap[K],
): MotionProject {
  return mapLayer(project, compId, layerId, (layer) => {
    if (prop === "path") {
      if (layer.kind !== "path") return null;
      const nextPath = cloneMotionPath(value as MotionPath);
      const existingTrack = layer.tracks.path;
      if (existingTrack && existingTrack.length > 0 && !arePathsCompatible(existingTrack[0].value, nextPath)) {
        // Incompatible path topology: cannot silently break existing shape keyframes.
        return null;
      }
      return {
        ...layer,
        values: { ...layer.values, path: nextPath },
      };
    }

    return {
      ...layer,
      values: {
        ...layer.values,
        [prop]: sanitizePropertyValue(prop, value),
      },
    };
  });
}

/**
 * Inserts or updates a keyframe at sourceTimeMs on the given property track.
 * For "path" tracks, enforces identical point count, order, and closed state against existing path/keyframes.
 */
export function upsertKeyframe<K extends MotionPropertyKey>(
  project: MotionProject,
  compId: string,
  layerId: string,
  prop: K,
  sourceTimeMs: number,
  value: MotionPropertyValueMap[K],
  curve?: Curve,
): MotionProject {
  if (!isFiniteNumber(sourceTimeMs)) return project;

  return mapLayer(project, compId, layerId, (layer) => {
    if (prop === "path") {
      if (layer.kind !== "path") return null;
      const nextPath = value as MotionPath;
      const referencePath = layer.tracks.path?.[0]?.value ?? layer.values.path;
      if (referencePath && !arePathsCompatible(referencePath, nextPath)) {
        return null;
      }
    }

    const existing = (layer.tracks[prop] as MotionKeyframe<MotionPropertyValueMap[K]>[] | undefined) ?? [];
    const sanitizedValue = sanitizePropertyValue(prop, value);
    const matchIndex = existing.findIndex((kf) => Math.abs(kf.timeMs - sourceTimeMs) <= MOTION_EPSILON);

    let nextTrack: MotionKeyframe<MotionPropertyValueMap[K]>[];
    if (matchIndex !== -1) {
      nextTrack = existing.map((kf, idx) =>
        idx === matchIndex
          ? {
              ...kf,
              timeMs: sourceTimeMs,
              value: sanitizedValue,
              curve: curve ? cloneCurve(curve) : kf.curve,
            }
          : kf,
      );
    } else {
      const nextKf: MotionKeyframe<MotionPropertyValueMap[K]> = {
        id: createMotionId("kf"),
        timeMs: sourceTimeMs,
        value: sanitizedValue,
        curve: cloneCurve(curve),
      };
      nextTrack = sortAndDedupeKeyframes([...existing, nextKf]);
    }

    return {
      ...layer,
      tracks: {
        ...layer.tracks,
        [prop]: nextTrack,
      },
    };
  });
}

export interface InsertKeyframeResult {
  project: MotionProject;
  keyframeId: string | null;
  inserted: boolean;
  spanFromKeyframeId: string | null;
}

/**
 * Inserts a keyframe on `prop` at `parentTimeMs` by sampling the current value (preventing jumps).
 * - Rejects out-of-range parentTimeMs outside [0, comp.durationMs].
 * - Avoids duplicates within 1ms (returns the existing keyframe id without mutating).
 * - When inserting strictly between two existing keyframes, splits the preceding keyframe's curve
 *   via de Casteljau subdivision so easing and playback remain preserved across both halves.
 */
export function insertKeyframeAtParentTime<K extends MotionPropertyKey>(
  project: MotionProject,
  compId: string,
  layerId: string,
  prop: K,
  parentTimeMs: number,
): InsertKeyframeResult {
  const comp = project.compositions[compId];
  if (!comp || !isFiniteNumber(parentTimeMs)) {
    return { project, keyframeId: null, inserted: false, spanFromKeyframeId: null };
  }
  if (parentTimeMs < -MOTION_EPSILON || parentTimeMs > comp.durationMs + MOTION_EPSILON) {
    return { project, keyframeId: null, inserted: false, spanFromKeyframeId: null };
  }

  const layer = comp.layers.find((l) => l.id === layerId);
  if (!layer) {
    return { project, keyframeId: null, inserted: false, spanFromKeyframeId: null };
  }
  if (!MOTION_PROPERTY_REGISTRY[prop].supportedKinds.includes(layer.kind)) {
    return { project, keyframeId: null, inserted: false, spanFromKeyframeId: null };
  }

  const clampedParentMs = clamp(parentTimeMs, 0, comp.durationMs);
  const sourceTimeMs = parentTimeToSourceTime(layer, clampedParentMs);
  const existing = (layer.tracks[prop] as MotionKeyframe<MotionPropertyValueMap[K]>[] | undefined) ?? [];

  const duplicateIdx = existing.findIndex((kf) => Math.abs(kf.timeMs - sourceTimeMs) <= Math.max(MOTION_EPSILON, 1));
  if (duplicateIdx !== -1) {
    const dup = existing[duplicateIdx];
    const spanFromKeyframeId =
      existing.length >= 2
        ? duplicateIdx < existing.length - 1
          ? dup.id
          : existing[duplicateIdx - 1].id
        : null;
    return { project, keyframeId: dup.id, inserted: false, spanFromKeyframeId };
  }

  const sampledValue = sampleTrackAtSourceTime(layer, prop, sourceTimeMs) ?? (layer.values[prop] as MotionPropertyValueMap[K] | undefined);
  if (sampledValue === undefined) {
    return { project, keyframeId: null, inserted: false, spanFromKeyframeId: null };
  }

  if (prop === "path") {
    const refPath = layer.tracks.path?.[0]?.value ?? layer.values.path;
    if (refPath && !arePathsCompatible(refPath, sampledValue as MotionPath)) {
      return { project, keyframeId: null, inserted: false, spanFromKeyframeId: null };
    }
  }

  const newKfId = createMotionId("kf");
  let nextTrack: MotionKeyframe<MotionPropertyValueMap[K]>[];

  // Check if inserting strictly inside an existing span [k0, k1]
  let betweenIdx = -1;
  for (let i = 0; i < existing.length - 1; i++) {
    if (sourceTimeMs > existing[i].timeMs + MOTION_EPSILON && sourceTimeMs < existing[i + 1].timeMs - MOTION_EPSILON) {
      betweenIdx = i;
      break;
    }
  }

  if (betweenIdx !== -1) {
    const k0 = existing[betweenIdx];
    const k1 = existing[betweenIdx + 1];
    const dt = k1.timeMs - k0.timeMs;
    const splitX = clamp((sourceTimeMs - k0.timeMs) / dt, 0.001, 0.999);
    const split = splitCurveAt(k0.curve, splitX);
    const leftCurve = split ? split.left : cloneCurve(k0.curve);
    const rightCurve = split ? split.right : cloneCurve(k0.curve);
    const insertedKf: MotionKeyframe<MotionPropertyValueMap[K]> = {
      id: newKfId,
      timeMs: sourceTimeMs,
      value: sanitizePropertyValue(prop, sampledValue),
      curve: rightCurve,
    };
    nextTrack = [
      ...existing.slice(0, betweenIdx),
      { ...k0, curve: leftCurve },
      insertedKf,
      ...existing.slice(betweenIdx + 1),
    ];
  } else {
    const insertedKf: MotionKeyframe<MotionPropertyValueMap[K]> = {
      id: newKfId,
      timeMs: sourceTimeMs,
      value: sanitizePropertyValue(prop, sampledValue),
      curve: cloneCurve(),
    };
    nextTrack = sortAndDedupeKeyframes([...existing, insertedKf]);
  }

  const nextProject = mapLayer(project, compId, layerId, (curr) => ({
    ...curr,
    tracks: {
      ...curr.tracks,
      [prop]: nextTrack,
    },
  }));

  const insertedIndex = nextTrack.findIndex((kf) => kf.id === newKfId);
  const spanFromKeyframeId =
    nextTrack.length >= 2 && insertedIndex !== -1
      ? insertedIndex < nextTrack.length - 1
        ? newKfId
        : nextTrack[insertedIndex - 1].id
      : null;

  return { project: nextProject, keyframeId: newKfId, inserted: true, spanFromKeyframeId };
}

export function upsertKeyframeAtParentTime<K extends MotionPropertyKey>(
  project: MotionProject,
  compId: string,
  layerId: string,
  prop: K,
  parentTimeMs: number,
  value: MotionPropertyValueMap[K],
  curve?: Curve,
): MotionProject {
  const comp = project.compositions[compId];
  const layer = comp?.layers.find((l) => l.id === layerId);
  if (!layer) return project;
  const sourceTimeMs = parentTimeToSourceTime(layer, parentTimeMs);
  return upsertKeyframe(project, compId, layerId, prop, sourceTimeMs, value, curve);
}

/**
 * Convenience inspector edit: if the property is already animated (has keyframes), upserts a keyframe at
 * the current parentTimeMs; otherwise updates the layer's base value.
 */
export function setLayerValueAtParentTime<K extends MotionPropertyKey>(
  project: MotionProject,
  compId: string,
  layerId: string,
  prop: K,
  parentTimeMs: number,
  value: MotionPropertyValueMap[K],
): MotionProject {
  const comp = project.compositions[compId];
  const layer = comp?.layers.find((l) => l.id === layerId);
  if (!layer) return project;
  const track = layer.tracks[prop];
  if (track && track.length > 0) {
    return upsertKeyframeAtParentTime(project, compId, layerId, prop, parentTimeMs, value);
  }
  return setLayerBaseValue(project, compId, layerId, prop, value);
}

export function removeKeyframe(
  project: MotionProject,
  compId: string,
  layerId: string,
  prop: MotionPropertyKey,
  keyframeId: string,
): MotionProject {
  return mapLayer(project, compId, layerId, (layer) => {
    const existing = layer.tracks[prop];
    if (!existing || existing.length === 0) return null;
    const filtered = existing.filter((kf) => kf.id !== keyframeId);
    if (filtered.length === existing.length) return null;

    const nextTracks: MotionTrackMap = { ...layer.tracks };
    if (filtered.length === 0) {
      delete nextTracks[prop];
    } else {
      (nextTracks as Record<string, unknown>)[prop] = filtered;
    }

    return {
      ...layer,
      tracks: nextTracks,
    };
  });
}

export function moveKeyframe(
  project: MotionProject,
  compId: string,
  layerId: string,
  prop: MotionPropertyKey,
  keyframeId: string,
  nextSourceTimeMs: number,
): MotionProject {
  if (!isFiniteNumber(nextSourceTimeMs)) return project;
  return mapLayer(project, compId, layerId, (layer) => {
    const existing = layer.tracks[prop] as MotionKeyframe<unknown>[] | undefined;
    if (!existing || existing.length === 0) return null;
    const idx = existing.findIndex((kf) => kf.id === keyframeId);
    if (idx === -1) return null;

    const updated = existing.map((kf) => (kf.id === keyframeId ? { ...kf, timeMs: nextSourceTimeMs } : kf));
    return {
      ...layer,
      tracks: {
        ...layer.tracks,
        [prop]: sortAndDedupeKeyframes(updated),
      },
    };
  });
}

export function setKeyframeCurve(
  project: MotionProject,
  compId: string,
  layerId: string,
  prop: MotionPropertyKey,
  keyframeId: string,
  curve: Curve,
): MotionProject {
  return mapLayer(project, compId, layerId, (layer) => {
    const existing = layer.tracks[prop] as MotionKeyframe<unknown>[] | undefined;
    if (!existing || existing.length === 0) return null;
    const idx = existing.findIndex((kf) => kf.id === keyframeId);
    if (idx === -1) return null;

    const normalizedCurve = cloneCurve(curve);
    const updated = existing.map((kf) => (kf.id === keyframeId ? { ...kf, curve: normalizedCurve } : kf));
    return {
      ...layer,
      tracks: {
        ...layer.tracks,
        [prop]: updated,
      },
    };
  });
}

export function clearTrack(
  project: MotionProject,
  compId: string,
  layerId: string,
  prop: MotionPropertyKey,
): MotionProject {
  return mapLayer(project, compId, layerId, (layer) => {
    if (!layer.tracks[prop]) return null;
    const nextTracks: MotionTrackMap = { ...layer.tracks };
    delete nextTracks[prop];
    return {
      ...layer,
      tracks: nextTracks,
    };
  });
}

/* ---------- Precompose ---------- */

export interface PrecomposeOptions {
  name?: string;
  /**
   * When false (default), the new comp matches the parent comp's full durationMs and the moved
   * layers keep their exact startMs/sourceInMs/sourceOutMs.
   * When true, the new comp's durationMs fits the selected layers' combined span [minStart, maxEnd]
   * and shifts their startMs by -minStart while placing the comp layer at minStart.
   */
  fitDuration?: boolean;
}

export interface PrecomposeResult {
  project: MotionProject;
  composition: MotionComposition;
  compLayer: MotionCompLayer;
}

export type PrecomposeValidationResult =
  | { ok: true }
  | { ok: false; reason: string };

/**
 * Checks whether the selected layers can be precomposed without altering visual stacking order.
 * Non-contiguous selections (with unselected layers sitting between selected ones) cannot be
 * collapsed into a single precomp layer without changing z-order, so they are rejected.
 */
export function canPrecomposeLayers(
  project: MotionProject,
  parentCompId: string,
  layerIds: readonly string[],
): PrecomposeValidationResult {
  const parentComp = project.compositions[parentCompId];
  if (!parentComp || layerIds.length === 0) {
    return { ok: false, reason: "Select at least one layer to precompose." };
  }

  const selectedSet = new Set(layerIds);
  const matchedIndices: number[] = [];
  parentComp.layers.forEach((layer, idx) => {
    if (selectedSet.has(layer.id)) {
      matchedIndices.push(idx);
    }
  });

  if (matchedIndices.length === 0) {
    return { ok: false, reason: "Select at least one layer to precompose." };
  }

  const first = matchedIndices[0];
  const last = matchedIndices[matchedIndices.length - 1];
  if (last - first + 1 !== matchedIndices.length) {
    return {
      ok: false,
      reason:
        "Cannot precompose non-adjacent layers without changing visual order. Reorder them next to each other first.",
    };
  }

  return { ok: true };
}

/**
 * Precomposes selected contiguous layers in parentCompId into a new child composition without changing
 * their positions, appearance, front-to-back order, or timing.
 */
export function precomposeLayers(
  project: MotionProject,
  parentCompId: string,
  layerIds: readonly string[],
  options: PrecomposeOptions = {},
): PrecomposeResult | null {
  const check = canPrecomposeLayers(project, parentCompId, layerIds);
  if (!check.ok) return null;

  const parentComp = project.compositions[parentCompId];
  if (!parentComp) return null;

  const selectedSet = new Set(layerIds);
  const selectedLayers: MotionLayer[] = [];
  let firstSelectedIndex = -1;

  parentComp.layers.forEach((layer, idx) => {
    if (selectedSet.has(layer.id)) {
      if (firstSelectedIndex === -1) firstSelectedIndex = idx;
      selectedLayers.push(structuredClone(layer));
    }
  });

  if (selectedLayers.length === 0) return null;

  const existingPrecompCount = Object.keys(project.compositions).length;
  const compName = options.name?.trim() || `Precomp ${existingPrecompCount}`;

  let compDurationMs = parentComp.durationMs;
  let compLayerStartMs = 0;

  if (options.fitDuration) {
    const minStart = Math.min(...selectedLayers.map((l) => l.startMs));
    const maxEnd = Math.max(...selectedLayers.map((l) => getLayerEndMs(l)));
    const span = Math.max(MIN_COMP_DURATION_MS, maxEnd - minStart);
    compDurationMs = Math.round(span);
    compLayerStartMs = minStart;
    for (const moved of selectedLayers) {
      moved.startMs -= minStart;
    }
  }

  const newComp = createComposition({
    name: compName,
    width: parentComp.width,
    height: parentComp.height,
    durationMs: compDurationMs,
    layers: selectedLayers,
  });

  const compLayer = createLayer("comp", {
    name: compName,
    compositionId: newComp.id,
    speed: 1,
    startMs: compLayerStartMs,
    sourceInMs: 0,
    sourceOutMs: newComp.durationMs,
    compWidth: parentComp.width,
    compHeight: parentComp.height,
    // Identity transform centered at composition midpoint so positions/appearance are 100% unchanged.
    values: {
      x: parentComp.width / 2,
      y: parentComp.height / 2,
      pivotX: parentComp.width / 2,
      pivotY: parentComp.height / 2,
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
      opacity: 1,
    },
  });

  const remainingLayers: MotionLayer[] = [];
  let inserted = false;
  parentComp.layers.forEach((layer, idx) => {
    if (idx === firstSelectedIndex && !inserted) {
      remainingLayers.push(compLayer);
      inserted = true;
    }
    if (!selectedSet.has(layer.id)) {
      remainingLayers.push(layer);
    }
  });

  const nextProject: MotionProject = {
    ...project,
    compositions: {
      ...project.compositions,
      [parentComp.id]: {
        ...parentComp,
        layers: remainingLayers,
      },
      [newComp.id]: newComp,
    },
  };

  return {
    project: nextProject,
    composition: newComp,
    compLayer,
  };
}
