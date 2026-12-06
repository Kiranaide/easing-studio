import { f, linearEasing, segments, type Curve } from "../easing";
import {
  DEFAULT_INTERVAL_CURVE,
  MAX_PRECOMP_DEPTH,
  ellipseToSvgD,
  getLayerCssTransform,
  getLayerSvgTransform,
  getLayerTimelineBounds,
  pathToSvgD,
  rectToSvgD,
  sampleLayerValuesAtSourceTime,
  type MotionKeyframe,
  type MotionLayer,
  type MotionPath,
  type MotionProject,
  type MotionPropertyKey,
} from "./motionDocument";
import { curvesMatch } from "./motionDocumentMath";

export type MotionExportTrigger = "mount" | "hover" | "in-view";

export interface MotionExportOptions {
  trigger?: MotionExportTrigger;
  inlineAssets?: boolean;
}

export interface IrEaseDefinition {
  id: string;
  css: string;
  gsapSvgPath: string | null;
  gsapEaseExpr: string;
  motionEaseExpr: string;
  isLinear: boolean;
}

export interface IrKeyframe<T> {
  timeMs: number;
  offset: number;
  value: T;
  /** Easing applied from this keyframe to the next keyframe. */
  easeId?: string;
}

export interface IrPathKeyframe {
  timeMs: number;
  offset: number;
  d: string;
  path: MotionPath;
  easeId?: string;
}

export interface IrAsset {
  id: string;
  filename: string;
  importPath: string;
  mimeType: string;
  dataUri: string;
  /** UTF-8 text for SVG assets; base64 string for binary images. */
  textContent?: string;
  binaryBytes?: Uint8Array;
}

export interface IrPathDef {
  id: string;
  d: string;
}

export interface IrNodeBase {
  id: string;
  domId: string;
  name: string;
  visibleStartMs: number;
  visibleEndMs: number;
  alwaysVisible: boolean;
  baseCssTransform: string;
  baseSvgTransform: string;
  baseOpacity: number;
  transformTrack: IrKeyframe<string>[];
  opacityTrack: IrKeyframe<number>[];
}

export interface IrGroupNode extends IrNodeBase {
  kind: "group";
  children: IrNode[];
}

export interface IrPathNode extends IrNodeBase {
  kind: "path";
  fill: string;
  stroke: string;
  strokeWidth: number;
  d: string;
  defId?: string;
  fillTrack: IrKeyframe<string>[];
  strokeTrack: IrKeyframe<string>[];
  strokeWidthTrack: IrKeyframe<number>[];
  pathTrack: IrPathKeyframe[];
}

export interface IrTextNode extends IrNodeBase {
  kind: "text";
  fill: string;
  stroke: string;
  strokeWidth: number;
  text: string;
  textAnchor: "start" | "middle" | "end";
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  letterSpacing: number;
  fillTrack: IrKeyframe<string>[];
  strokeTrack: IrKeyframe<string>[];
  strokeWidthTrack: IrKeyframe<number>[];
}

export interface IrImageNode extends IrNodeBase {
  kind: "image";
  href: string;
  assetId?: string;
  width: number;
  height: number;
}

export type IrNode = IrGroupNode | IrPathNode | IrTextNode | IrImageNode;

export interface MotionExportIr {
  compId: string;
  compName: string;
  componentName: string;
  camelName: string;
  kebabName: string;
  width: number;
  height: number;
  durationMs: number;
  background: string;
  trigger: MotionExportTrigger;
  inlineAssets: boolean;
  assets: IrAsset[];
  defs: IrPathDef[];
  eases: Record<string, IrEaseDefinition>;
  nodes: IrNode[];
  hasPathMorph: boolean;
  hasPrecomps: boolean;
  hasAnimatedColors: boolean;
  hasVisibilityWindows: boolean;
}

const TRANSFORM_KEYS: readonly MotionPropertyKey[] = [
  "x",
  "y",
  "scaleX",
  "scaleY",
  "rotation",
  "pivotX",
  "pivotY",
];

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

export function toPascalCaseComponentName(raw: string): string {
  const cleaned = raw
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join("");
  if (!cleaned) return "MotionScene";
  return /^[A-Z]/.test(cleaned) ? cleaned : `Comp${cleaned}`;
}

export function toCamelCaseName(pascal: string): string {
  return pascal ? pascal[0].toLowerCase() + pascal.slice(1) : "motionScene";
}

export function toKebabCaseName(pascal: string): string {
  return pascal
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/[^a-zA-Z0-9-]+/g, "-")
    .toLowerCase();
}

export function isLinearCurve(curve: Curve): boolean {
  if (curve.length !== 2) return false;
  const [a, b] = curve;
  const o = a.o ?? a;
  const i = b.i ?? b;
  const eps = 1e-3;
  return (
    Math.abs(o.x - o.y) < eps &&
    Math.abs(i.x - i.y) < eps &&
    Math.abs(a.x) < eps &&
    Math.abs(a.y) < eps &&
    Math.abs(b.x - 1) < eps &&
    Math.abs(b.y - 1) < eps
  );
}

export function curveToCssEasing(curve: Curve): string {
  if (isLinearCurve(curve)) return "linear";
  if (curve.length === 2) {
    const [a, b] = curve;
    const o = a.o ?? a;
    const i = b.i ?? b;
    return `cubic-bezier(${f(clamp01(o.x))}, ${f(o.y)}, ${f(clamp01(i.x))}, ${f(i.y)})`;
  }
  return linearEasing(curve, 0.008).css;
}

export function curveToGsapSvgPath(curve: Curve): string | null {
  if (isLinearCurve(curve)) return null;
  const segs = segments(curve);
  if (segs.length === 0) return null;
  return (
    `M${f(curve[0].x)},${f(curve[0].y)} ` +
    segs
      .map(([, b, cc, e]) => `C${f(b.x)},${f(b.y)} ${f(cc.x)},${f(cc.y)} ${f(e.x)},${f(e.y)}`)
      .join(" ")
  );
}

export function curveToMotionEaseExpr(curve: Curve): string {
  if (isLinearCurve(curve)) return '"linear"';
  if (curve.length === 2) {
    const [a, b] = curve;
    const o = a.o ?? a;
    const i = b.i ?? b;
    return `[${f(clamp01(o.x))}, ${f(o.y)}, ${f(clamp01(i.x))}, ${f(i.y)}]`;
  }
  return JSON.stringify(linearEasing(curve, 0.008).css);
}

interface TimeTransform {
  /** Maps local comp time to root comp time: rootMs = offsetMs + localMs * scale */
  offsetMs: number;
  scale: number;
  /** Clipped root-comp visibility window */
  clipStartMs: number;
  clipEndMs: number;
}

function decodeDataUri(
  dataUri: string,
  index: number,
): Omit<IrAsset, "id" | "importPath"> | null {
  const match = /^data:([^;,]+)(;charset=[^;,]+)?(;base64)?,([\s\S]*)$/i.exec(dataUri);
  if (!match) return null;
  const mimeType = match[1].toLowerCase();
  const isBase64 = Boolean(match[3]);
  const payload = match[4];

  const ext =
    mimeType === "image/svg+xml"
      ? "svg"
      : mimeType === "image/png"
        ? "png"
        : mimeType === "image/jpeg"
          ? "jpg"
          : mimeType === "image/webp"
            ? "webp"
            : mimeType === "image/gif"
              ? "gif"
              : "bin";

  const filename = `assets/artwork-${index}.${ext}`;

  if (mimeType === "image/svg+xml") {
    try {
      const textContent = isBase64 ? atob(payload) : decodeURIComponent(payload);
      return { filename, mimeType, dataUri, textContent };
    } catch {
      return { filename, mimeType, dataUri, textContent: payload };
    }
  }

  if (isBase64) {
    try {
      const raw = atob(payload);
      const binaryBytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) {
        binaryBytes[i] = raw.charCodeAt(i);
      }
      return { filename, mimeType, dataUri, binaryBytes };
    } catch {
      return null;
    }
  }

  return { filename, mimeType, dataUri, textContent: decodeURIComponent(payload) };
}

class EaseRegistry {
  private readonly byKey = new Map<string, IrEaseDefinition>();
  private counter = 0;

  register(curve: Curve): IrEaseDefinition {
    const css = curveToCssEasing(curve);
    const gsapSvgPath = curveToGsapSvgPath(curve);
    const key = `${css}::${gsapSvgPath ?? "none"}`;
    const existing = this.byKey.get(key);
    if (existing) return existing;

    const linear = isLinearCurve(curve);
    const id = linear ? "linear" : `ease_${++this.counter}`;
    const def: IrEaseDefinition = {
      id,
      css,
      gsapSvgPath,
      gsapEaseExpr: linear ? '"none"' : JSON.stringify(id),
      motionEaseExpr: curveToMotionEaseExpr(curve),
      isLinear: linear,
    };
    this.byKey.set(key, def);
    return def;
  }

  toRecord(): Record<string, IrEaseDefinition> {
    const record: Record<string, IrEaseDefinition> = {};
    for (const def of this.byKey.values()) {
      record[def.id] = def;
    }
    return record;
  }
}

function getIntervalCurveAt(
  track: readonly MotionKeyframe<unknown>[] | undefined,
  sourceMs: number,
): Curve | null {
  if (!track || track.length < 2) return null;
  for (let i = 0; i < track.length - 1; i++) {
    const curr = track[i];
    const next = track[i + 1];
    if (sourceMs >= curr.timeMs - 1e-4 && sourceMs < next.timeMs - 1e-4) {
      return curr.curve ?? DEFAULT_INTERVAL_CURVE;
    }
  }
  return null;
}

function buildScalarTrack<T>(
  durationMs: number,
  layer: MotionLayer,
  key: MotionPropertyKey,
  timeTransform: TimeTransform,
  sampleValue: (sourceMs: number) => T,
  isEqual: (a: T, b: T) => boolean,
  easeRegistry: EaseRegistry,
): IrKeyframe<T>[] {
  const rawTrack = (layer.tracks[key] as MotionKeyframe<T>[] | undefined) ?? [];
  if (rawTrack.length < 2) return [];

  const speed = layer.kind === "comp" ? layer.speed : 1;
  const toRootMs = (sourceMs: number) =>
    timeTransform.offsetMs + (layer.startMs + (sourceMs - layer.sourceInMs) / speed) * timeTransform.scale;
  const toSourceMs = (rootMs: number) =>
    layer.sourceInMs + ((rootMs - timeTransform.offsetMs) / timeTransform.scale - layer.startMs) * speed;

  const timesSet = new Set<number>([0, durationMs]);
  for (const kf of rawTrack) {
    const rootMs = round3(toRootMs(kf.timeMs));
    if (rootMs >= 0 && rootMs <= durationMs) {
      timesSet.add(rootMs);
    }
  }

  const times = [...timesSet].sort((a, b) => a - b);
  const frames: IrKeyframe<T>[] = times.map((timeMs, idx) => {
    const sourceMs = toSourceMs(timeMs);
    const value = sampleValue(sourceMs);
    let easeId: string | undefined;
    if (idx < times.length - 1) {
      const nextSourceMs = toSourceMs(times[idx + 1]);
      const midSourceMs = (sourceMs + nextSourceMs) / 2;
      const curve = getIntervalCurveAt(rawTrack, midSourceMs);
      easeId = curve ? easeRegistry.register(curve).id : easeRegistry.register([{ x: 0, y: 0 }, { x: 1, y: 1 }]).id;
    }
    return {
      timeMs,
      offset: round3(clamp01(timeMs / durationMs)),
      value,
      ...(easeId ? { easeId } : {}),
    };
  });

  // Check if the track actually changes value
  const firstVal = frames[0]?.value;
  if (frames.every((frame) => isEqual(frame.value, firstVal))) {
    return [];
  }

  // Collapse redundant interior flat holds (keep start and end of flat spans)
  const compacted: IrKeyframe<T>[] = [];
  for (let i = 0; i < frames.length; i++) {
    const prev = compacted[compacted.length - 1];
    const curr = frames[i];
    const next = frames[i + 1];
    if (prev && next && isEqual(prev.value, curr.value) && isEqual(curr.value, next.value)) {
      continue;
    }
    compacted.push(curr);
  }
  return compacted;
}

function buildTransformTrack(
  durationMs: number,
  layer: MotionLayer,
  timeTransform: TimeTransform,
  easeRegistry: EaseRegistry,
): IrKeyframe<string>[] {
  const activeKeys = TRANSFORM_KEYS.filter((key) => (layer.tracks[key]?.length ?? 0) >= 2);
  if (activeKeys.length === 0) return [];

  const speed = layer.kind === "comp" ? layer.speed : 1;
  const toRootMs = (sourceMs: number) =>
    timeTransform.offsetMs + (layer.startMs + (sourceMs - layer.sourceInMs) / speed) * timeTransform.scale;
  const toSourceMs = (rootMs: number) =>
    layer.sourceInMs + ((rootMs - timeTransform.offsetMs) / timeTransform.scale - layer.startMs) * speed;

  const timesSet = new Set<number>([0, durationMs]);
  for (const key of activeKeys) {
    for (const kf of layer.tracks[key] ?? []) {
      const rootMs = round3(toRootMs(kf.timeMs));
      if (rootMs >= 0 && rootMs <= durationMs) {
        timesSet.add(rootMs);
      }
    }
  }

  const rawTimes = [...timesSet].sort((a, b) => a - b);
  const frames: IrKeyframe<string>[] = [];

  for (let i = 0; i < rawTimes.length; i++) {
    const t0 = rawTimes[i];
    const s0 = toSourceMs(t0);
    const v0 = getLayerCssTransform(sampleLayerValuesAtSourceTime(layer, s0));

    if (i === rawTimes.length - 1) {
      frames.push({ timeMs: t0, offset: round3(clamp01(t0 / durationMs)), value: v0 });
      continue;
    }

    const t1 = rawTimes[i + 1];
    const s1 = toSourceMs(t1);
    const sMid = (s0 + s1) / 2;

    // Collect curves of channels that actually change over [s0, s1]
    const changingCurves: Curve[] = [];
    const valsAt0 = sampleLayerValuesAtSourceTime(layer, s0);
    const valsAt1 = sampleLayerValuesAtSourceTime(layer, s1);
    for (const key of activeKeys) {
      const a = valsAt0[key];
      const b = valsAt1[key];
      if (typeof a === "number" && typeof b === "number" && Math.abs(a - b) > 1e-4) {
        const curve = getIntervalCurveAt(layer.tracks[key], sMid);
        if (curve) changingCurves.push(curve);
      }
    }

    const allCurvesMatch =
      changingCurves.length <= 1 ||
      changingCurves.every((curve) => curvesMatch(curve, changingCurves[0]));

    if (allCurvesMatch) {
      const curve = changingCurves[0] ?? [{ x: 0, y: 0 }, { x: 1, y: 1 }];
      const ease = easeRegistry.register(curve);
      frames.push({
        timeMs: t0,
        offset: round3(clamp01(t0 / durationMs)),
        value: v0,
        easeId: ease.id,
      });
    } else {
      // Subdivide conflicting multi-channel curves into 6 linear sub-intervals for fidelity
      const steps = 6;
      const linearEase = easeRegistry.register([{ x: 0, y: 0 }, { x: 1, y: 1 }]);
      for (let step = 0; step < steps; step++) {
        const subT = round3(t0 + ((t1 - t0) * step) / steps);
        const subS = toSourceMs(subT);
        frames.push({
          timeMs: subT,
          offset: round3(clamp01(subT / durationMs)),
          value: getLayerCssTransform(sampleLayerValuesAtSourceTime(layer, subS)),
          easeId: linearEase.id,
        });
      }
    }
  }

  const firstVal = frames[0]?.value;
  if (frames.every((frame) => frame.value === firstVal)) {
    return [];
  }

  const compacted: IrKeyframe<string>[] = [];
  for (let i = 0; i < frames.length; i++) {
    const prev = compacted[compacted.length - 1];
    const curr = frames[i];
    const next = frames[i + 1];
    if (prev && next && prev.value === curr.value && curr.value === next.value) {
      continue;
    }
    compacted.push(curr);
  }
  return compacted;
}

function buildPathTrack(
  durationMs: number,
  layer: MotionLayer,
  timeTransform: TimeTransform,
  easeRegistry: EaseRegistry,
): IrPathKeyframe[] {
  if (layer.kind !== "path") return [];
  const rawTrack = layer.tracks.path ?? [];
  if (rawTrack.length < 2) return [];

  const toRootMs = (sourceMs: number) =>
    timeTransform.offsetMs + (layer.startMs + (sourceMs - layer.sourceInMs)) * timeTransform.scale;
  const toSourceMs = (rootMs: number) =>
    layer.sourceInMs + ((rootMs - timeTransform.offsetMs) / timeTransform.scale - layer.startMs);

  const timesSet = new Set<number>([0, durationMs]);
  for (const kf of rawTrack) {
    const rootMs = round3(toRootMs(kf.timeMs));
    if (rootMs >= 0 && rootMs <= durationMs) {
      timesSet.add(rootMs);
    }
  }

  const times = [...timesSet].sort((a, b) => a - b);
  const frames: IrPathKeyframe[] = times.map((timeMs, idx) => {
    const sourceMs = toSourceMs(timeMs);
    const values = sampleLayerValuesAtSourceTime(layer, sourceMs);
    const path = values.path ?? { closed: false, points: [] };
    const d = pathToSvgD(path);
    let easeId: string | undefined;
    if (idx < times.length - 1) {
      const nextSourceMs = toSourceMs(times[idx + 1]);
      const curve = getIntervalCurveAt(rawTrack, (sourceMs + nextSourceMs) / 2);
      easeId = curve
        ? easeRegistry.register(curve).id
        : easeRegistry.register([{ x: 0, y: 0 }, { x: 1, y: 1 }]).id;
    }
    return {
      timeMs,
      offset: round3(clamp01(timeMs / durationMs)),
      d,
      path,
      ...(easeId ? { easeId } : {}),
    };
  });

  const firstD = frames[0]?.d;
  if (frames.every((frame) => frame.d === firstD)) return [];
  return frames;
}

export function compileMotionExportIr(
  project: MotionProject,
  compId: string,
  options: MotionExportOptions = {},
): MotionExportIr {
  const comp = project.compositions[compId] ?? project.compositions[project.rootCompositionId];
  const componentName = toPascalCaseComponentName(comp.name);
  const camelName = toCamelCaseName(componentName);
  const kebabName = toKebabCaseName(componentName);
  const durationMs = Math.max(100, Math.round(comp.durationMs));
  const trigger: MotionExportTrigger = options.trigger ?? "mount";
  const inlineAssets = options.inlineAssets ?? false;

  const easeRegistry = new EaseRegistry();
  const assetMap = new Map<string, IrAsset>();
  const pathCount = new Map<string, number>();
  let domCounter = 0;
  let hasPathMorph = false;
  let hasPrecomps = false;
  let hasAnimatedColors = false;
  let hasVisibilityWindows = false;

  const registerAsset = (dataUri: string): IrAsset | null => {
    if (inlineAssets || !dataUri.startsWith("data:")) return null;
    const existing = assetMap.get(dataUri);
    if (existing) return existing;
    const decoded = decodeDataUri(dataUri, assetMap.size + 1);
    if (!decoded) return null;
    const id = `asset_${assetMap.size + 1}`;
    const asset: IrAsset = {
      id,
      importPath: `./${decoded.filename}`,
      ...decoded,
    };
    assetMap.set(dataUri, asset);
    return asset;
  };

  const compileLayers = (
    targetCompId: string,
    prefix: string,
    timeTransform: TimeTransform,
    visited: Set<string>,
    depth: number,
  ): IrNode[] => {
    const targetComp = project.compositions[targetCompId];
    if (!targetComp || depth > MAX_PRECOMP_DEPTH) return [];

    const result: IrNode[] = [];
    // Render back-to-front (reverse of front-to-back composition order)
    for (let i = targetComp.layers.length - 1; i >= 0; i--) {
      const layer = targetComp.layers[i];
      if (layer.visible === false) continue;

      const childComp = layer.kind === "comp" ? project.compositions[layer.compositionId] : undefined;
      const bounds = getLayerTimelineBounds(layer, childComp?.durationMs);

      const rawStartMs = round3(timeTransform.offsetMs + bounds.startMs * timeTransform.scale);
      const rawEndMs = round3(timeTransform.offsetMs + bounds.endMs * timeTransform.scale);
      const visibleStartMs = Math.max(timeTransform.clipStartMs, Math.max(0, rawStartMs));
      const visibleEndMs = Math.min(timeTransform.clipEndMs, Math.min(durationMs, rawEndMs));
      if (visibleEndMs <= visibleStartMs) continue;

      const alwaysVisible = visibleStartMs <= 1 && visibleEndMs >= durationMs - 1;
      if (!alwaysVisible) hasVisibilityWindows = true;

      const id = prefix ? `${prefix}_${layer.id}` : layer.id;
      const domId = `l${++domCounter}`;

      const speed = layer.kind === "comp" ? layer.speed : 1;
      const baseSourceMs =
        layer.sourceInMs + ((0 - timeTransform.offsetMs) / timeTransform.scale - layer.startMs) * speed;
      const baseValues = sampleLayerValuesAtSourceTime(layer, baseSourceMs);

      const baseCssTransform = getLayerCssTransform(baseValues);
      const baseSvgTransform = getLayerSvgTransform(baseValues);
      const baseOpacity = round3(baseValues.opacity);

      const transformTrack = buildTransformTrack(durationMs, layer, timeTransform, easeRegistry);
      const opacityTrack = buildScalarTrack(
        durationMs,
        layer,
        "opacity",
        timeTransform,
        (s) => round3(sampleLayerValuesAtSourceTime(layer, s).opacity),
        (a, b) => Math.abs(a - b) < 1e-3,
        easeRegistry,
      );

      if (layer.kind === "comp" && childComp && !visited.has(childComp.id)) {
        hasPrecomps = true;
        const childScale = timeTransform.scale / layer.speed;
        const childOffsetMs =
          timeTransform.offsetMs + (layer.startMs - layer.sourceInMs / layer.speed) * timeTransform.scale;
        const nextVisited = new Set(visited);
        nextVisited.add(childComp.id);

        const children = compileLayers(
          childComp.id,
          id,
          {
            offsetMs: childOffsetMs,
            scale: childScale,
            clipStartMs: visibleStartMs,
            clipEndMs: visibleEndMs,
          },
          nextVisited,
          depth + 1,
        );

        result.push({
          kind: "group",
          id,
          domId,
          name: layer.name,
          visibleStartMs,
          visibleEndMs,
          alwaysVisible,
          baseCssTransform,
          baseSvgTransform,
          baseOpacity,
          transformTrack,
          opacityTrack,
          children,
        });
        continue;
      }

      if (layer.kind === "rect" || layer.kind === "ellipse" || layer.kind === "path") {
        const d =
          layer.kind === "rect"
            ? rectToSvgD(layer.width, layer.height, layer.cornerRadius)
            : layer.kind === "ellipse"
              ? ellipseToSvgD(layer.width, layer.height)
              : baseValues.path
                ? pathToSvgD(baseValues.path)
                : "";

        const pathTrack = buildPathTrack(durationMs, layer, timeTransform, easeRegistry);
        if (pathTrack.length > 0) hasPathMorph = true;

        const fillTrack = buildScalarTrack(
          durationMs,
          layer,
          "fill",
          timeTransform,
          (s) => sampleLayerValuesAtSourceTime(layer, s).fill,
          (a, b) => a === b,
          easeRegistry,
        );
        const strokeTrack = buildScalarTrack(
          durationMs,
          layer,
          "stroke",
          timeTransform,
          (s) => {
            const st = sampleLayerValuesAtSourceTime(layer, s).stroke;
            return st === "transparent" ? "none" : st;
          },
          (a, b) => a === b,
          easeRegistry,
        );
        const strokeWidthTrack = buildScalarTrack(
          durationMs,
          layer,
          "strokeWidth",
          timeTransform,
          (s) => round3(sampleLayerValuesAtSourceTime(layer, s).strokeWidth),
          (a, b) => Math.abs(a - b) < 1e-3,
          easeRegistry,
        );

        if (fillTrack.length > 0 || strokeTrack.length > 0) hasAnimatedColors = true;
        if (pathTrack.length === 0 && d) {
          pathCount.set(d, (pathCount.get(d) ?? 0) + 1);
        }

        result.push({
          kind: "path",
          id,
          domId,
          name: layer.name,
          visibleStartMs,
          visibleEndMs,
          alwaysVisible,
          baseCssTransform,
          baseSvgTransform,
          baseOpacity,
          transformTrack,
          opacityTrack,
          fill: baseValues.fill,
          stroke: baseValues.stroke === "transparent" ? "none" : baseValues.stroke,
          strokeWidth: round3(baseValues.strokeWidth),
          d,
          fillTrack,
          strokeTrack,
          strokeWidthTrack,
          pathTrack,
        });
      } else if (layer.kind === "text") {
        const textAnchor =
          layer.textAlign === "center" ? "middle" : layer.textAlign === "right" ? "end" : "start";
        const fillTrack = buildScalarTrack(
          durationMs,
          layer,
          "fill",
          timeTransform,
          (s) => sampleLayerValuesAtSourceTime(layer, s).fill,
          (a, b) => a === b,
          easeRegistry,
        );
        const strokeTrack = buildScalarTrack(
          durationMs,
          layer,
          "stroke",
          timeTransform,
          (s) => {
            const v = sampleLayerValuesAtSourceTime(layer, s);
            return v.stroke !== "transparent" && v.strokeWidth > 0 ? v.stroke : "none";
          },
          (a, b) => a === b,
          easeRegistry,
        );
        const strokeWidthTrack = buildScalarTrack(
          durationMs,
          layer,
          "strokeWidth",
          timeTransform,
          (s) => round3(sampleLayerValuesAtSourceTime(layer, s).strokeWidth),
          (a, b) => Math.abs(a - b) < 1e-3,
          easeRegistry,
        );
        if (fillTrack.length > 0 || strokeTrack.length > 0) hasAnimatedColors = true;

        result.push({
          kind: "text",
          id,
          domId,
          name: layer.name,
          visibleStartMs,
          visibleEndMs,
          alwaysVisible,
          baseCssTransform,
          baseSvgTransform,
          baseOpacity,
          transformTrack,
          opacityTrack,
          fill: baseValues.fill,
          stroke:
            baseValues.stroke !== "transparent" && baseValues.strokeWidth > 0
              ? baseValues.stroke
              : "none",
          strokeWidth: round3(baseValues.strokeWidth),
          text: layer.text,
          textAnchor,
          fontFamily: layer.fontFamily,
          fontSize: layer.fontSize,
          fontWeight: layer.fontWeight,
          lineHeight: layer.lineHeight,
          letterSpacing: layer.letterSpacing,
          fillTrack,
          strokeTrack,
          strokeWidthTrack,
        });
      } else if (layer.kind === "image") {
        const asset = registerAsset(layer.src);
        result.push({
          kind: "image",
          id,
          domId,
          name: layer.name,
          visibleStartMs,
          visibleEndMs,
          alwaysVisible,
          baseCssTransform,
          baseSvgTransform,
          baseOpacity,
          transformTrack,
          opacityTrack,
          href: asset ? asset.importPath : layer.src,
          ...(asset ? { assetId: asset.id } : {}),
          width: layer.width,
          height: layer.height,
        });
      }
    }

    return result;
  };

  const nodes = compileLayers(
    comp.id,
    "",
    { offsetMs: 0, scale: 1, clipStartMs: 0, clipEndMs: durationMs },
    new Set([comp.id]),
    0,
  );

  // Deduplicate repeated static path geometry into <defs>
  const defs: IrPathDef[] = [];
  const dToDefId = new Map<string, string>();
  for (const [d, count] of pathCount.entries()) {
    if (count >= 2 && d.length > 24) {
      const defId = `${kebabName}-path-${defs.length + 1}`;
      defs.push({ id: defId, d });
      dToDefId.set(d, defId);
    }
  }

  const assignDefs = (list: IrNode[]) => {
    for (const node of list) {
      if (node.kind === "group") {
        assignDefs(node.children);
      } else if (node.kind === "path" && node.pathTrack.length === 0) {
        const defId = dToDefId.get(node.d);
        if (defId) node.defId = defId;
      }
    }
  };
  assignDefs(nodes);

  return {
    compId: comp.id,
    compName: comp.name,
    componentName,
    camelName,
    kebabName,
    width: comp.width,
    height: comp.height,
    durationMs,
    background: comp.background ?? "#18181b",
    trigger,
    inlineAssets,
    assets: [...assetMap.values()],
    defs,
    eases: easeRegistry.toRecord(),
    nodes,
    hasPathMorph,
    hasPrecomps,
    hasAnimatedColors,
    hasVisibilityWindows,
  };
}
