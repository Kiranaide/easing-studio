import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  MOTION_PROPERTY_KEYS,
  MOTION_PROPERTY_REGISTRY,
  getLayerTimelineBounds,
  parentTimeToSourceTime,
  sourceTimeToParentTime,
  type MotionComposition,
  type MotionKeyframe,
  type MotionLayer,
  type MotionPropertyKey,
} from "./motionDocument";
import { MOTION_EPSILON } from "./motionDocumentMath";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronIcon,
  CompIcon,
  EllipseIcon,
  GripIcon,
  ImageIcon,
  KeyframeDiamond,
  LoopIcon,
  MagnetIcon,
  PauseIcon,
  PenIcon,
  PlayIcon,
  RectIcon,
  TextIcon,
} from "./motionIcons";
import { formatTimeValue, parseTimeInput } from "./motionViewport";

export interface TimelineSpanSelection {
  layerId: string;
  property: MotionPropertyKey;
  fromKeyframeId: string;
}

export interface TimelineTrackTarget {
  layerId: string;
  property: MotionPropertyKey;
}

interface MotionTimelineProps {
  composition: MotionComposition;
  compositions?: Record<string, MotionComposition>;
  playheadMs: number;
  isPlaying: boolean;
  loop: boolean;
  timeUnit: "ms" | "s";
  selectedLayerIds: string[];
  expandedLayerIds: string[];
  selectedSpans: TimelineSpanSelection[];
  activeTrackTarget: TimelineTrackTarget | null;
  layersColumnWidth?: number;
  onResizeLayersColumn?: (width: number) => void;
  isNestedComp?: boolean;
  rootCompName?: string;
  onBackToMainComp?: () => void;
  onSeek: (ms: number) => void;
  onTogglePlay: () => void;
  onToggleLoop: () => void;
  onChangeTimeUnit: (unit: "ms" | "s") => void;
  onSelectLayers: (ids: string[]) => void;
  onToggleExpandLayer: (layerId: string) => void;
  onReorderLayer: (layerId: string, delta: -1 | 1) => void;
  onReorderLayerTo: (layerId: string, targetIndex: number) => void;
  onOpenComp: (compId: string) => void;
  onPreviewMoveBar: (layerId: string, nextStartMs: number) => void;
  onPreviewTrimLeft: (layerId: string, nextStartMs: number) => void;
  onPreviewTrimRight: (layerId: string, nextEndMs: number) => void;
  onToggleKeyframe: (layerId: string, prop: MotionPropertyKey) => void;
  onToggleKeyframeProps?: (layerId: string, props: readonly MotionPropertyKey[]) => void;
  onInsertKeyframeAtTime: (layerId: string, prop: MotionPropertyKey, parentMs: number) => void;
  onInsertKeyframePropsAtTime?: (
    layerId: string,
    props: readonly MotionPropertyKey[],
    parentMs: number,
  ) => void;
  onSelectTrackTarget: (target: TimelineTrackTarget | null) => void;
  onPreviewMoveKeyframe: (
    layerId: string,
    prop: MotionPropertyKey,
    keyframeId: string,
    nextSourceMs: number,
  ) => void;
  onPreviewMoveKeyframeGroup?: (
    layerId: string,
    members: readonly { prop: MotionPropertyKey; keyframeId: string }[],
    nextSourceMs: number,
  ) => void;
  onDeleteKeyframe: (layerId: string, prop: MotionPropertyKey, keyframeId: string) => void;
  onDeleteKeyframeGroup?: (
    layerId: string,
    members: readonly { prop: MotionPropertyKey; keyframeId: string }[],
  ) => void;
  onSelectSpans: (spans: TimelineSpanSelection[]) => void;
  onCommitGesture: () => void;
}

export function timelineSpanKey(span: TimelineSpanSelection): string {
  return `${span.layerId}::${span.property}::${span.fromKeyframeId}`;
}

export interface TimelineTrackGroup {
  primaryProp: MotionPropertyKey;
  props: readonly MotionPropertyKey[];
  label: string;
}

export const TIMELINE_TRACK_GROUPS: readonly TimelineTrackGroup[] = [
  { primaryProp: "x", props: ["x", "y"], label: "Position" },
  { primaryProp: "scaleX", props: ["scaleX", "scaleY"], label: "Scale" },
  { primaryProp: "rotation", props: ["rotation"], label: "Rotation" },
  { primaryProp: "pivotX", props: ["pivotX", "pivotY"], label: "Pivot" },
  { primaryProp: "opacity", props: ["opacity"], label: "Opacity" },
  { primaryProp: "fill", props: ["fill"], label: "Fill" },
  { primaryProp: "stroke", props: ["stroke"], label: "Stroke" },
  { primaryProp: "strokeWidth", props: ["strokeWidth"], label: "Stroke Width" },
  { primaryProp: "path", props: ["path"], label: "Path" },
];

export function getPairedPropsForProperty(prop: MotionPropertyKey): readonly MotionPropertyKey[] {
  const group = TIMELINE_TRACK_GROUPS.find((g) => g.props.includes(prop));
  return group ? group.props : [prop];
}

interface CombinedKeyframeEntry {
  timeMs: number;
  primaryProp: MotionPropertyKey;
  primaryKf: MotionKeyframe;
  members: { prop: MotionPropertyKey; kf: MotionKeyframe }[];
}

function buildCombinedKeyframes(
  layer: MotionLayer,
  group: TimelineTrackGroup,
): CombinedKeyframeEntry[] {
  const entries: CombinedKeyframeEntry[] = [];
  for (const prop of group.props) {
    const track = (layer.tracks[prop] as MotionKeyframe[] | undefined) ?? [];
    for (const kf of track) {
      const match = entries.find((e) => Math.abs(e.timeMs - kf.timeMs) <= Math.max(MOTION_EPSILON, 1));
      if (match) {
        match.members.push({ prop, kf });
        if (prop === group.primaryProp) {
          match.primaryProp = prop;
          match.primaryKf = kf;
        }
      } else {
        entries.push({
          timeMs: kf.timeMs,
          primaryProp: prop,
          primaryKf: kf,
          members: [{ prop, kf }],
        });
      }
    }
  }
  entries.sort((a, b) => a.timeMs - b.timeMs);
  return entries;
}

type TimelineDrag =
  | { kind: "scrub" }
  | {
      kind: "bar-move";
      layerId: string;
      startClientX: number;
      origStartMs: number;
      barDurationMs: number;
      trackWidth: number;
    }
  | { kind: "bar-trim-l"; layerId: string; startClientX: number; origStartMs: number; trackWidth: number }
  | { kind: "bar-trim-r"; layerId: string; startClientX: number; origEndMs: number; trackWidth: number }
  | {
      kind: "keyframe";
      layer: MotionLayer;
      members: { prop: MotionPropertyKey; keyframeId: string }[];
      trackRect: DOMRect;
    };

const SNAP_THRESHOLD_PX = 10;
const SCRUB_SNAP_THRESHOLD_PX = 6;

function collectSnapTargets(options: {
  durationMs: number;
  ticks: number[];
  layers: MotionLayer[];
  compositions?: Record<string, MotionComposition>;
  playheadMs?: number;
  excludeBarLayerId?: string;
  excludeKeyframeIds?: ReadonlySet<string>;
}): number[] {
  const { durationMs, ticks, layers, compositions, playheadMs, excludeBarLayerId, excludeKeyframeIds } = options;
  const set = new Set<number>([0, durationMs]);
  for (const t of ticks) set.add(Math.round(t));
  if (playheadMs !== undefined) set.add(Math.round(playheadMs));

  for (const layer of layers) {
    if (layer.id !== excludeBarLayerId) {
      const childDur = layer.kind === "comp" ? compositions?.[layer.compositionId]?.durationMs : undefined;
      const bounds = getLayerTimelineBounds(layer, childDur);
      set.add(Math.round(bounds.startMs));
      set.add(Math.round(bounds.endMs));
    }
    for (const prop of MOTION_PROPERTY_KEYS) {
      const track = layer.tracks[prop] as MotionKeyframe[] | undefined;
      if (!track) continue;
      for (const kf of track) {
        if (excludeKeyframeIds?.has(kf.id)) continue;
        set.add(Math.round(sourceTimeToParentTime(layer, kf.timeMs)));
      }
    }
  }

  return Array.from(set).sort((a, b) => a - b);
}

function snapSingleTime(
  rawMs: number,
  targets: number[],
  thresholdMs: number,
): { valueMs: number; snappedToMs: number | null } {
  let bestTarget: number | null = null;
  let bestDist = thresholdMs;
  for (const target of targets) {
    const dist = Math.abs(rawMs - target);
    if (dist <= bestDist) {
      bestDist = dist;
      bestTarget = target;
    }
  }
  return bestTarget !== null
    ? { valueMs: bestTarget, snappedToMs: bestTarget }
    : { valueMs: Math.round(rawMs), snappedToMs: null };
}

function snapBarMove(
  rawStartMs: number,
  barDurationMs: number,
  targets: number[],
  thresholdMs: number,
): { startMs: number; snappedToMs: number | null } {
  const rawEndMs = rawStartMs + barDurationMs;
  const leftSnap = snapSingleTime(rawStartMs, targets, thresholdMs);
  const rightSnap = snapSingleTime(rawEndMs, targets, thresholdMs);

  const leftDist = leftSnap.snappedToMs !== null ? Math.abs(rawStartMs - leftSnap.snappedToMs) : Infinity;
  const rightDist = rightSnap.snappedToMs !== null ? Math.abs(rawEndMs - rightSnap.snappedToMs) : Infinity;

  if (leftDist === Infinity && rightDist === Infinity) {
    return { startMs: Math.round(rawStartMs), snappedToMs: null };
  }
  if (leftDist <= rightDist && leftSnap.snappedToMs !== null) {
    return { startMs: Math.round(leftSnap.snappedToMs), snappedToMs: leftSnap.snappedToMs };
  }
  return {
    startMs: Math.round(rightSnap.snappedToMs! - barDurationMs),
    snappedToMs: rightSnap.snappedToMs,
  };
}

export function resolveDefaultKeyframeTarget(
  layers: MotionLayer[],
  selectedLayerIds: string[],
  activeTrackTarget: TimelineTrackTarget | null,
  playheadMs: number,
): TimelineTrackTarget | null {
  const hasSelection = selectedLayerIds.length > 0;
  if (
    activeTrackTarget &&
    layers.some((l) => l.id === activeTrackTarget.layerId) &&
    (!hasSelection || selectedLayerIds.includes(activeTrackTarget.layerId))
  ) {
    return activeTrackTarget;
  }
  const targetLayer =
    layers.find((l) => selectedLayerIds.includes(l.id)) ?? layers[0];
  if (!targetLayer) return null;

  const supported = MOTION_PROPERTY_KEYS.filter((key) =>
    MOTION_PROPERTY_REGISTRY[key].supportedKinds.includes(targetLayer.kind),
  );
  const sourceNow = parentTimeToSourceTime(targetLayer, playheadMs);

  const animatedWithoutKfNow = supported.find((prop) => {
    const track = targetLayer.tracks[prop] as MotionKeyframe[] | undefined;
    if (!track || track.length === 0) return false;
    return !track.some((kf) => Math.abs(kf.timeMs - sourceNow) <= Math.max(MOTION_EPSILON, 1));
  });
  if (animatedWithoutKfNow) {
    return { layerId: targetLayer.id, property: animatedWithoutKfNow };
  }

  const firstWithoutKfNow = supported.find((prop) => {
    const track = targetLayer.tracks[prop] as MotionKeyframe[] | undefined;
    return !track?.some((kf) => Math.abs(kf.timeMs - sourceNow) <= Math.max(MOTION_EPSILON, 1));
  });
  return { layerId: targetLayer.id, property: firstWithoutKfNow ?? supported[0] ?? "x" };
}

function LayerKindIcon({ kind }: { kind: MotionLayer["kind"] }) {
  switch (kind) {
    case "rect":
      return <RectIcon />;
    case "ellipse":
      return <EllipseIcon />;
    case "path":
      return <PenIcon />;
    case "text":
      return <TextIcon />;
    case "image":
      return <ImageIcon />;
    case "comp":
      return <CompIcon />;
  }
}

export function MotionTimeline({
  composition,
  compositions,
  playheadMs,
  isPlaying,
  loop,
  timeUnit,
  selectedLayerIds,
  expandedLayerIds,
  selectedSpans,
  activeTrackTarget,
  layersColumnWidth = 228,
  onResizeLayersColumn,
  isNestedComp = false,
  rootCompName,
  onBackToMainComp,
  onSeek,
  onTogglePlay,
  onToggleLoop,
  onChangeTimeUnit,
  onSelectLayers,
  onToggleExpandLayer,
  onReorderLayer,
  onReorderLayerTo,
  onOpenComp,
  onPreviewMoveBar,
  onPreviewTrimLeft,
  onPreviewTrimRight,
  onToggleKeyframe,
  onToggleKeyframeProps,
  onInsertKeyframeAtTime,
  onInsertKeyframePropsAtTime,
  onSelectTrackTarget,
  onPreviewMoveKeyframe,
  onPreviewMoveKeyframeGroup,
  onDeleteKeyframe,
  onDeleteKeyframeGroup,
  onSelectSpans,
  onCommitGesture,
}: MotionTimelineProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const rulerRef = useRef<HTMLDivElement>(null);
  const rowsScrollRef = useRef<HTMLDivElement>(null);
  const playheadMsRef = useRef(playheadMs);

  const [marquee, setMarquee] = useState<{
    startX: number;
    startY: number;
    currX: number;
    currY: number;
    additive: boolean;
    baseSpans: TimelineSpanSelection[];
  } | null>(null);
  const [pinnedTracksByLayer, setPinnedTracksByLayer] = useState<
    Record<string, MotionPropertyKey[]>
  >({});
  const [attrMenuLayerId, setAttrMenuLayerId] = useState<string | null>(null);

  const selectedSpanKeys = useMemo(
    () => new Set(selectedSpans.map(timelineSpanKey)),
    [selectedSpans],
  );

  const selectOrToggleSpan = (span: TimelineSpanSelection, additive: boolean) => {
    const key = timelineSpanKey(span);
    if (!additive) {
      onSelectSpans([span]);
      return;
    }
    if (selectedSpanKeys.has(key)) {
      onSelectSpans(selectedSpans.filter((s) => timelineSpanKey(s) !== key));
    } else {
      onSelectSpans([...selectedSpans, span]);
    }
  };

  const allCompositionSpans = useMemo<TimelineSpanSelection[]>(() => {
    const list: TimelineSpanSelection[] = [];
    for (const layer of composition.layers) {
      const supported = TIMELINE_TRACK_GROUPS.filter((g) =>
        MOTION_PROPERTY_REGISTRY[g.primaryProp].supportedKinds.includes(layer.kind),
      );
      for (const group of supported) {
        const entries = buildCombinedKeyframes(layer, group);
        for (let i = 0; i < entries.length - 1; i++) {
          list.push({
            layerId: layer.id,
            property: entries[i].primaryProp,
            fromKeyframeId: entries[i].primaryKf.id,
          });
        }
      }
    }
    return list;
  }, [composition.layers]);

  const startLayersColResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !onResizeLayersColumn) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startW = layersColumnWidth;
    const onMove = (ev: PointerEvent) => {
      onResizeLayersColumn(Math.max(160, Math.min(380, Math.round(startW + ev.clientX - startX))));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const handleMarqueePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (
      target.closest("[data-keyframe-diamond]") ||
      target.closest("[data-span-bar]") ||
      target.closest("button")
    ) {
      return;
    }
    const container = rowsScrollRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const startX = e.clientX - rect.left + container.scrollLeft;
    const startY = e.clientY - rect.top + container.scrollTop;
    const additive = e.shiftKey || e.metaKey || e.ctrlKey;
    const baseSpans = additive ? selectedSpans : [];
    let lastClientX = e.clientX;
    let lastClientY = e.clientY;
    let autoScrollRaf = 0;

    setMarquee({ startX, startY, currX: startX, currY: startY, additive, baseSpans });

    const updateMarqueeSelection = () => {
      const cRect = container.getBoundingClientRect();
      const currX = lastClientX - cRect.left + container.scrollLeft;
      const currY = lastClientY - cRect.top + container.scrollTop;
      setMarquee((prev) => (prev ? { ...prev, currX, currY } : null));

      const left = Math.min(startX, currX);
      const right = Math.max(startX, currX);
      const top = Math.min(startY, currY);
      const bottom = Math.max(startY, currY);
      if (right - left < 4 && bottom - top < 4) return;

      const hitMap = new Map<string, TimelineSpanSelection>();
      for (const s of baseSpans) hitMap.set(timelineSpanKey(s), s);
      const els = container.querySelectorAll<HTMLElement>("[data-span-layer]");
      for (const el of els) {
        const b = el.getBoundingClientRect();
        const elLeft = b.left - cRect.left + container.scrollLeft;
        const elRight = b.right - cRect.left + container.scrollLeft;
        const elTop = b.top - cRect.top + container.scrollTop;
        const elBottom = b.bottom - cRect.top + container.scrollTop;
        const intersects = !(elRight < left || elLeft > right || elBottom < top || elTop > bottom);
        if (!intersects) continue;
        const layerId = el.dataset.spanLayer;
        const property = el.dataset.spanProp as MotionPropertyKey | undefined;
        const fromKeyframeId = el.dataset.spanFrom;
        if (layerId && property && fromKeyframeId) {
          const item: TimelineSpanSelection = { layerId, property, fromKeyframeId };
          hitMap.set(timelineSpanKey(item), item);
        }
      }
      onSelectSpans([...hitMap.values()]);
    };

    const EDGE_ZONE_PX = 34;
    const MAX_SCROLL_PX = 14;
    const tickAutoScroll = () => {
      const cRect = container.getBoundingClientRect();
      let deltaY = 0;
      if (lastClientY > cRect.bottom - EDGE_ZONE_PX) {
        const ratio = Math.min(1.5, Math.max(0.15, (lastClientY - (cRect.bottom - EDGE_ZONE_PX)) / EDGE_ZONE_PX));
        deltaY = Math.round(ratio * MAX_SCROLL_PX);
      } else if (lastClientY < cRect.top + EDGE_ZONE_PX) {
        const ratio = Math.min(1.5, Math.max(0.15, (cRect.top + EDGE_ZONE_PX - lastClientY) / EDGE_ZONE_PX));
        deltaY = -Math.round(ratio * MAX_SCROLL_PX);
      }
      if (deltaY !== 0) {
        const prevTop = container.scrollTop;
        container.scrollTop = prevTop + deltaY;
        if (container.scrollTop !== prevTop) {
          updateMarqueeSelection();
        }
      }
      autoScrollRaf = requestAnimationFrame(tickAutoScroll);
    };
    autoScrollRaf = requestAnimationFrame(tickAutoScroll);

    const onMove = (ev: PointerEvent) => {
      lastClientX = ev.clientX;
      lastClientY = ev.clientY;
      updateMarqueeSelection();
    };

    const onUp = () => {
      cancelAnimationFrame(autoScrollRaf);
      setMarquee(null);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };
  playheadMsRef.current = playheadMs;
  const onSeekRef = useRef(onSeek);
  onSeekRef.current = onSeek;
  const dragRef = useRef<TimelineDrag | null>(null);
  const skipNextBlurCommitRef = useRef(false);
  const [timeDraft, setTimeDraft] = useState<string | null>(null);
  const [timeInvalid, setTimeInvalid] = useState(false);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [snapGuideMs, setSnapGuideMs] = useState<number | null>(null);
  const [rowDrag, setRowDrag] = useState<{
    layerId: string;
    fromIndex: number;
    targetIndex: number;
  } | null>(null);
  const rowDragRef = useRef<{ layerId: string; fromIndex: number; targetIndex: number } | null>(null);
  rowDragRef.current = rowDrag;

  // Cancel row drag cleanly on Escape
  useEffect(() => {
    if (!rowDrag) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        rowDragRef.current = null;
        setRowDrag(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [rowDrag]);

  const selectedSet = useMemo(() => new Set(selectedLayerIds), [selectedLayerIds]);
  const expandedSet = useMemo(() => new Set(expandedLayerIds), [expandedLayerIds]);

  const durationMs = Math.max(100, composition.durationMs);
  const playheadPct = Math.max(0, Math.min(100, (playheadMs / durationMs) * 100));
  const snapGuidePct =
    snapGuideMs !== null ? Math.max(0, Math.min(100, (snapGuideMs / durationMs) * 100)) : null;

  const ticks = useMemo(() => {
    const count = 8;
    return Array.from({ length: count + 1 }, (_, i) => Math.round((i / count) * durationMs));
  }, [durationMs]);

  const resolvedKeyframeTarget = useMemo(
    () => resolveDefaultKeyframeTarget(composition.layers, selectedLayerIds, activeTrackTarget, playheadMs),
    [activeTrackTarget, composition.layers, playheadMs, selectedLayerIds],
  );

  const clientXToMs = (clientX: number, rect: DOMRect) => {
    const ratio = (clientX - rect.left) / Math.max(1, rect.width);
    return Math.round(Math.max(0, Math.min(durationMs, ratio * durationMs)));
  };

  const handleRulerPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { kind: "scrub" };
    const rawMs = clientXToMs(e.clientX, rect);
    if (snapEnabled && !e.altKey) {
      const thresholdMs = (SCRUB_SNAP_THRESHOLD_PX / Math.max(1, rect.width)) * durationMs;
      const targets = collectSnapTargets({ durationMs, ticks, layers: composition.layers, compositions });
      const snapped = snapSingleTime(rawMs, targets, thresholdMs);
      setSnapGuideMs(snapped.snappedToMs);
      onSeek(Math.max(0, Math.min(durationMs, snapped.valueMs)));
    } else {
      setSnapGuideMs(null);
      onSeek(rawMs);
    }
  };

  const handleRulerPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.kind !== "scrub") return;
    const rect = e.currentTarget.getBoundingClientRect();
    const rawMs = clientXToMs(e.clientX, rect);
    if (snapEnabled && !e.altKey) {
      const thresholdMs = (SCRUB_SNAP_THRESHOLD_PX / Math.max(1, rect.width)) * durationMs;
      const targets = collectSnapTargets({ durationMs, ticks, layers: composition.layers, compositions });
      const snapped = snapSingleTime(rawMs, targets, thresholdMs);
      setSnapGuideMs(snapped.snappedToMs);
      onSeek(Math.max(0, Math.min(durationMs, snapped.valueMs)));
    } else {
      setSnapGuideMs(null);
      onSeek(rawMs);
    }
  };

  const handlePointerUpGlobal = (e: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    setSnapGuideMs(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (drag.kind !== "scrub") {
      onCommitGesture();
    }
  };

  const startRowDrag = (e: ReactPointerEvent<HTMLButtonElement>, layerId: string, fromIndex: number) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const next = { layerId, fromIndex, targetIndex: fromIndex };
    rowDragRef.current = next;
    setRowDrag(next);
  };

  const handleRowDragMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const active = rowDragRef.current;
    if (!active) return;
    const container = rowsScrollRef.current;
    if (!container) return;

    // Gentle auto-scroll near top/bottom edges of the scrollable layer list
    const containerRect = container.getBoundingClientRect();
    const edgeZone = 26;
    if (e.clientY < containerRect.top + edgeZone) {
      container.scrollTop = Math.max(0, container.scrollTop - 10);
    } else if (e.clientY > containerRect.bottom - edgeZone) {
      container.scrollTop += 10;
    }

    const rowEls = Array.from(container.querySelectorAll<HTMLElement>("[data-timeline-layer-id]"));
    if (rowEls.length === 0) return;

    let targetIndex = rowEls.length - 1;
    for (let i = 0; i < rowEls.length; i++) {
      const rect = rowEls[i].getBoundingClientRect();
      const midY = rect.top + rect.height / 2;
      if (e.clientY < midY) {
        targetIndex = i;
        break;
      }
    }

    if (targetIndex !== active.targetIndex) {
      const updated = { ...active, targetIndex };
      rowDragRef.current = updated;
      setRowDrag(updated);
    }
  };

  const handleRowDragUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const active = rowDragRef.current;
    rowDragRef.current = null;
    setRowDrag(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (active && active.targetIndex !== active.fromIndex) {
      onReorderLayerTo(active.layerId, active.targetIndex);
    }
  };

  const handleRowDragCancel = (e: ReactPointerEvent<HTMLButtonElement>) => {
    rowDragRef.current = null;
    setRowDrag(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const startBarDrag = (
    e: ReactPointerEvent<HTMLDivElement>,
    kind: "bar-move" | "bar-trim-l" | "bar-trim-r",
    layer: MotionLayer,
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (!selectedSet.has(layer.id)) {
      onSelectLayers([layer.id]);
    }
    const trackEl = e.currentTarget.closest<HTMLElement>("[data-timeline-lane]");
    const trackWidth = trackEl?.getBoundingClientRect().width ?? 400;
    const childDurationMs =
      layer.kind === "comp" ? compositions?.[layer.compositionId]?.durationMs : undefined;
    const bounds = getLayerTimelineBounds(layer, childDurationMs);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (kind === "bar-trim-r") {
      dragRef.current = { kind, layerId: layer.id, startClientX: e.clientX, origEndMs: bounds.endMs, trackWidth };
    } else if (kind === "bar-move") {
      dragRef.current = {
        kind,
        layerId: layer.id,
        startClientX: e.clientX,
        origStartMs: bounds.startMs,
        barDurationMs: bounds.durationMs,
        trackWidth,
      };
    } else {
      dragRef.current = { kind, layerId: layer.id, startClientX: e.clientX, origStartMs: bounds.startMs, trackWidth };
    }
  };

  const handleBarPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const shouldSnap = snapEnabled && !e.altKey;

    if (drag.kind === "bar-move") {
      const deltaMs = ((e.clientX - drag.startClientX) / Math.max(1, drag.trackWidth)) * durationMs;
      const rawStartMs = drag.origStartMs + deltaMs;
      if (shouldSnap) {
        const thresholdMs = (SNAP_THRESHOLD_PX / Math.max(1, drag.trackWidth)) * durationMs;
        const targets = collectSnapTargets({
          durationMs,
          ticks,
          layers: composition.layers,
          compositions,
          playheadMs,
          excludeBarLayerId: drag.layerId,
        });
        const snapped = snapBarMove(rawStartMs, drag.barDurationMs, targets, thresholdMs);
        setSnapGuideMs(snapped.snappedToMs);
        onPreviewMoveBar(drag.layerId, snapped.startMs);
      } else {
        setSnapGuideMs(null);
        onPreviewMoveBar(drag.layerId, Math.round(rawStartMs));
      }
    } else if (drag.kind === "bar-trim-l") {
      const deltaMs = ((e.clientX - drag.startClientX) / Math.max(1, drag.trackWidth)) * durationMs;
      const rawStartMs = drag.origStartMs + deltaMs;
      if (shouldSnap) {
        const thresholdMs = (SNAP_THRESHOLD_PX / Math.max(1, drag.trackWidth)) * durationMs;
        const targets = collectSnapTargets({
          durationMs,
          ticks,
          layers: composition.layers,
          compositions,
          playheadMs,
          excludeBarLayerId: drag.layerId,
        });
        const snapped = snapSingleTime(rawStartMs, targets, thresholdMs);
        setSnapGuideMs(snapped.snappedToMs);
        onPreviewTrimLeft(drag.layerId, snapped.valueMs);
      } else {
        setSnapGuideMs(null);
        onPreviewTrimLeft(drag.layerId, Math.round(rawStartMs));
      }
    } else if (drag.kind === "bar-trim-r") {
      const deltaMs = ((e.clientX - drag.startClientX) / Math.max(1, drag.trackWidth)) * durationMs;
      const rawEndMs = drag.origEndMs + deltaMs;
      if (shouldSnap) {
        const thresholdMs = (SNAP_THRESHOLD_PX / Math.max(1, drag.trackWidth)) * durationMs;
        const targets = collectSnapTargets({
          durationMs,
          ticks,
          layers: composition.layers,
          compositions,
          playheadMs,
          excludeBarLayerId: drag.layerId,
        });
        const snapped = snapSingleTime(rawEndMs, targets, thresholdMs);
        setSnapGuideMs(snapped.snappedToMs);
        onPreviewTrimRight(drag.layerId, snapped.valueMs);
      } else {
        setSnapGuideMs(null);
        onPreviewTrimRight(drag.layerId, Math.round(rawEndMs));
      }
    }
  };

  useEffect(() => {
    const el = sectionRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.altKey) {
        const rawDelta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        if (Math.abs(rawDelta) < 1) return;
        e.preventDefault();
        const stepMs = Math.sign(rawDelta) * Math.max(10, Math.round((Math.abs(rawDelta) / 100) * 50));
        onSeekRef.current(Math.max(0, Math.min(durationMs, Math.round(playheadMsRef.current + stepMs))));
        return;
      }
      if (e.shiftKey && !e.ctrlKey && !e.metaKey) {
        const container = rowsScrollRef.current;
        if (!container) return;
        const rawDelta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
        if (Math.abs(rawDelta) < 1) return;
        e.preventDefault();
        container.scrollTop += rawDelta;
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [durationMs]);

  const startKeyframeDrag = (
    e: ReactPointerEvent<HTMLButtonElement>,
    layer: MotionLayer,
    entry: CombinedKeyframeEntry,
    entries: CombinedKeyframeEntry[],
    idx: number,
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const lane = e.currentTarget.closest<HTMLElement>("[data-timeline-lane]");
    const rect = lane?.getBoundingClientRect();
    const parentTime = sourceTimeToParentTime(layer, entry.timeMs);
    onSeek(Math.max(0, Math.min(durationMs, Math.round(parentTime))));
    // Select outgoing span (or previous span if this is the final keyframe)
    if (entries.length >= 2) {
      const spanEntry = idx < entries.length - 1 ? entries[idx] : entries[idx - 1];
      selectOrToggleSpan(
        {
          layerId: layer.id,
          property: spanEntry.primaryProp,
          fromKeyframeId: spanEntry.primaryKf.id,
        },
        e.shiftKey || e.metaKey || e.ctrlKey,
      );
    }
    if (!rect) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      kind: "keyframe",
      layer,
      members: entry.members.map((m) => ({ prop: m.prop, keyframeId: m.kf.id })),
      trackRect: rect,
    };
  };

  const handleKeyframePointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.kind !== "keyframe") return;
    const rawParentMs = clientXToMs(e.clientX, drag.trackRect);
    let nextParentMs = rawParentMs;
    if (snapEnabled && !e.altKey) {
      const thresholdMs = (SNAP_THRESHOLD_PX / Math.max(1, drag.trackRect.width)) * durationMs;
      const excludeIds = new Set(drag.members.map((m) => m.keyframeId));
      const targets = collectSnapTargets({
        durationMs,
        ticks,
        layers: composition.layers,
        compositions,
        playheadMs,
        excludeKeyframeIds: excludeIds,
      });
      const snapped = snapSingleTime(rawParentMs, targets, thresholdMs);
      setSnapGuideMs(snapped.snappedToMs);
      nextParentMs = Math.max(0, Math.min(durationMs, snapped.valueMs));
    } else {
      setSnapGuideMs(null);
    }
    const nextSourceMs = Math.max(0, Math.round(parentTimeToSourceTime(drag.layer, nextParentMs)));
    if (onPreviewMoveKeyframeGroup) {
      onPreviewMoveKeyframeGroup(drag.layer.id, drag.members, nextSourceMs);
    } else {
      for (const m of drag.members) {
        onPreviewMoveKeyframe(drag.layer.id, m.prop, m.keyframeId, nextSourceMs);
      }
    }
  };

  return (
    <section
      ref={sectionRef}
      aria-label="Motion Timeline"
      className="flex min-h-0 flex-1 flex-col bg-white dark:bg-zinc-950"
    >
      {/* Transport Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200/80 px-3 py-1.5 dark:border-zinc-800/80">
        <div className="flex items-center gap-1.5">
          {isNestedComp && onBackToMainComp ? (
            <button
              type="button"
              data-testid="back-to-main-comp-btn"
              onClick={onBackToMainComp}
              title={`Return to main composition (${rootCompName ?? "Main Comp"})`}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-sky-500/50 bg-sky-500/10 px-2.5 text-xs font-medium text-sky-700 transition-colors duration-150 hover:bg-sky-500/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:text-sky-300"
            >
              <span aria-hidden="true">←</span>
              <span>Back to Main Comp</span>
            </button>
          ) : null}

          <button
            type="button"
            aria-label={isPlaying ? "Pause" : "Play"}
            onClick={onTogglePlay}
            className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md bg-pink-600 px-2.5 text-xs font-medium text-white transition-colors duration-150 hover:bg-pink-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:bg-pink-500 dark:text-zinc-950 dark:hover:bg-pink-400"
          >
            {isPlaying ? <PauseIcon /> : <PlayIcon />}
            <span>{isPlaying ? "Pause" : "Play"}</span>
          </button>

          <button
            type="button"
            aria-label="Loop playback"
            aria-pressed={loop}
            onClick={onToggleLoop}
            className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${
              loop
                ? "border-pink-500/60 bg-pink-500/10 text-pink-700 dark:text-pink-300"
                : "border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400"
            }`}
          >
            <LoopIcon />
            <span>Loop</span>
          </button>

          <button
            type="button"
            data-testid="timeline-snap-toggle"
            aria-label="Snap to timeline guides"
            aria-pressed={snapEnabled}
            title={snapEnabled ? "Snapping enabled (hold Alt while dragging to bypass)" : "Snapping disabled"}
            onClick={() => setSnapEnabled((s) => !s)}
            className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${
              snapEnabled
                ? "border-sky-500/60 bg-sky-500/10 text-sky-700 dark:text-sky-300"
                : "border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400"
            }`}
          >
            <MagnetIcon />
            <span>Snap</span>
          </button>

          <button
            type="button"
            data-testid="add-keyframe-btn"
            aria-label="Add keyframe at playhead"
            disabled={!resolvedKeyframeTarget}
            title={
              resolvedKeyframeTarget
                ? `Add ${MOTION_PROPERTY_REGISTRY[resolvedKeyframeTarget.property].label} keyframe at ${formatTimeValue(playheadMs, timeUnit)} (K)`
                : "Add a layer to create keyframes"
            }
            onClick={() => {
              if (!resolvedKeyframeTarget) return;
              const props = getPairedPropsForProperty(resolvedKeyframeTarget.property);
              if (onInsertKeyframePropsAtTime && props.length > 1) {
                onInsertKeyframePropsAtTime(resolvedKeyframeTarget.layerId, props, playheadMs);
              } else {
                onInsertKeyframeAtTime(
                  resolvedKeyframeTarget.layerId,
                  resolvedKeyframeTarget.property,
                  playheadMs,
                );
              }
            }}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-amber-500/50 bg-amber-500/10 px-2 text-xs font-medium text-amber-700 transition-colors duration-150 hover:bg-amber-500/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 disabled:cursor-not-allowed disabled:border-zinc-200 disabled:bg-zinc-50 disabled:text-zinc-400 dark:text-amber-300 dark:disabled:border-zinc-800 dark:disabled:bg-zinc-900 dark:disabled:text-zinc-600"
          >
            <KeyframeDiamond filled={false} />
            <span>+ Keyframe</span>
          </button>

          {allCompositionSpans.length > 1 ? (
            <button
              type="button"
              data-testid="select-all-spans-btn"
              aria-pressed={
                selectedSpans.length === allCompositionSpans.length && allCompositionSpans.length > 0
              }
              title="Highlight all keyframe spans in this composition to set easing for all"
              onClick={() => {
                if (selectedSpans.length === allCompositionSpans.length) {
                  onSelectSpans([]);
                } else {
                  onSelectSpans(allCompositionSpans);
                }
              }}
              className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${
                selectedSpans.length > 1
                  ? "border-pink-500/60 bg-pink-500/10 text-pink-700 dark:text-pink-300"
                  : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:border-zinc-300 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-100"
              }`}
            >
              <span>
                {selectedSpans.length === allCompositionSpans.length
                  ? `All Spans (${allCompositionSpans.length})`
                  : `Select All Spans (${allCompositionSpans.length})`}
              </span>
            </button>
          ) : null}

          <div
            className="inline-flex rounded-md border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-900"
            role="group"
            aria-label="Time display unit"
          >
            {(["ms", "s"] as const).map((unit) => (
              <button
                key={unit}
                type="button"
                aria-pressed={timeUnit === unit}
                onClick={() => {
                  setTimeDraft(null);
                  setTimeInvalid(false);
                  onChangeTimeUnit(unit);
                }}
                className={`cursor-pointer rounded px-2 py-0.5 font-mono text-[11px] font-medium ${
                  timeUnit === unit
                    ? "bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                    : "text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
                }`}
              >
                {unit}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
            <span>Playhead</span>
            <input
              type="text"
              aria-label="Playhead time"
              aria-invalid={timeInvalid || undefined}
              value={timeDraft ?? formatTimeValue(playheadMs, timeUnit)}
              onFocus={(e) => {
                skipNextBlurCommitRef.current = false;
                setTimeInvalid(false);
                setTimeDraft(formatTimeValue(playheadMs, timeUnit));
                e.currentTarget.select();
              }}
              onChange={(e) => {
                setTimeDraft(e.target.value);
                setTimeInvalid(false);
              }}
              onBlur={() => {
                if (skipNextBlurCommitRef.current) {
                  skipNextBlurCommitRef.current = false;
                  return;
                }
                if (timeDraft !== null) {
                  const parsed = parseTimeInput(timeDraft, timeUnit);
                  if (parsed !== null) {
                    onSeek(Math.max(0, Math.min(durationMs, parsed)));
                  }
                  setTimeDraft(null);
                  setTimeInvalid(false);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  const parsed = parseTimeInput(e.currentTarget.value, timeUnit);
                  if (parsed !== null) {
                    onSeek(Math.max(0, Math.min(durationMs, parsed)));
                    skipNextBlurCommitRef.current = true;
                    setTimeDraft(null);
                    setTimeInvalid(false);
                    e.currentTarget.blur();
                  } else {
                    setTimeInvalid(true);
                  }
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  skipNextBlurCommitRef.current = true;
                  setTimeDraft(null);
                  setTimeInvalid(false);
                  e.currentTarget.blur();
                }
              }}
              className={`w-22 rounded-md border bg-zinc-50 px-2 py-0.5 font-mono text-xs tabular-nums text-zinc-900 focus:bg-white focus:outline-none dark:bg-zinc-900 dark:text-zinc-100 ${
                timeInvalid
                  ? "border-rose-500 focus:border-rose-500"
                  : "border-zinc-200 focus:border-pink-500 dark:border-zinc-800"
              }`}
            />
          </label>
          <span className="font-mono text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">
            / {formatTimeValue(durationMs, timeUnit)}
          </span>
        </div>
      </div>

      {/* Ruler Row */}
      <div className="flex shrink-0 border-b border-zinc-200/80 bg-zinc-50/80 dark:border-zinc-800/80 dark:bg-zinc-900/60">
        <div
          style={{ width: layersColumnWidth }}
          className="relative flex shrink-0 items-center justify-between border-r border-zinc-200/80 px-3 py-1.5 text-[11px] font-medium text-zinc-500 dark:border-zinc-800/80 dark:text-zinc-400"
        >
          <span>Layers ({composition.layers.length})</span>
          <span className="font-mono text-[10px]">Front → Back</span>
          {onResizeLayersColumn ? (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize layers column"
              aria-valuemin={160}
              aria-valuemax={380}
              aria-valuenow={layersColumnWidth}
              data-testid="resize-layers-column"
              title="Drag to resize layers column (double-click to reset)"
              onPointerDown={startLayersColResize}
              onDoubleClick={() => onResizeLayersColumn(228)}
              className="absolute top-0 -right-1 bottom-0 z-30 w-2 cursor-col-resize transition-colors hover:bg-pink-500/40"
            />
          ) : null}
        </div>
        <div
          ref={rulerRef}
          role="slider"
          aria-label="Timeline scrub ruler"
          aria-valuemin={0}
          aria-valuemax={durationMs}
          aria-valuenow={Math.round(playheadMs)}
          tabIndex={0}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 100 : 25;
            if (e.key === "ArrowRight") {
              e.preventDefault();
              onSeek(Math.min(durationMs, playheadMs + step));
            } else if (e.key === "ArrowLeft") {
              e.preventDefault();
              onSeek(Math.max(0, playheadMs - step));
            }
          }}
          onPointerDown={handleRulerPointerDown}
          onPointerMove={handleRulerPointerMove}
          onPointerUp={handlePointerUpGlobal}
          onPointerCancel={handlePointerUpGlobal}
          className="relative h-7 flex-1 cursor-ew-resize touch-none select-none overflow-hidden"
        >
          {ticks.map((ms, i) => {
            const pct = (ms / durationMs) * 100;
            return (
              <div
                key={i}
                style={{ left: `${pct}%` }}
                className="pointer-events-none absolute top-0 bottom-0 border-l border-zinc-300/70 dark:border-zinc-700/70"
              >
                <span className="ml-1 font-mono text-[10px] tabular-nums text-zinc-500 dark:text-zinc-400">
                  {formatTimeValue(ms, timeUnit)}
                </span>
              </div>
            );
          })}
          {/* Snap guide on ruler */}
          {snapGuidePct !== null ? (
            <div
              data-testid="timeline-snap-guide"
              data-snap-ms={snapGuideMs ?? undefined}
              style={{ left: `${snapGuidePct}%` }}
              className="pointer-events-none absolute top-0 bottom-0 z-20 w-px bg-sky-500 dark:bg-sky-400"
            />
          ) : null}
          {/* Playhead thumb on ruler */}
          <div
            style={{ left: `${playheadPct}%` }}
            className="pointer-events-none absolute top-0 bottom-0 -translate-x-1/2"
          >
            <div className="h-3 w-2.5 rounded-b-sm bg-pink-600 dark:bg-pink-500" />
          </div>
        </div>
      </div>

      {/* Layer Rows + Expandable Tracks */}
      <div ref={rowsScrollRef} className="relative min-h-[120px] flex-1 overflow-y-auto">
        {marquee ? (
          <div
            data-testid="timeline-marquee-box"
            style={{
              left: Math.min(marquee.startX, marquee.currX),
              top: Math.min(marquee.startY, marquee.currY),
              width: Math.abs(marquee.currX - marquee.startX),
              height: Math.abs(marquee.currY - marquee.startY),
            }}
            className="pointer-events-none absolute z-40 rounded-xs border border-pink-500 bg-pink-500/15"
          />
        ) : null}
        {composition.layers.length === 0 ? (
          <div className="flex h-full items-center justify-center px-4 py-8 text-xs text-zinc-500 dark:text-zinc-400">
            No layers yet. Add a Rectangle, Ellipse, Pen Path, Text, or Image from the canvas toolbar.
          </div>
        ) : (
          <div className="divide-y divide-zinc-200/70 dark:divide-zinc-800/70">
            {composition.layers.map((layer, layerIndex) => {
              const isSelected = selectedSet.has(layer.id);
              const isExpanded = expandedSet.has(layer.id);
              const childDurationMs =
                layer.kind === "comp" ? compositions?.[layer.compositionId]?.durationMs : undefined;
              const bounds = getLayerTimelineBounds(layer, childDurationMs);
              const leftPct = (bounds.startMs / durationMs) * 100;
              const widthPct = Math.max(1.5, (bounds.durationMs / durationMs) * 100);
              const isDraggingThisRow = rowDrag?.layerId === layer.id;
              const showDropBefore =
                rowDrag !== null &&
                rowDrag.targetIndex === layerIndex &&
                rowDrag.fromIndex > layerIndex;
              const showDropAfter =
                rowDrag !== null &&
                rowDrag.targetIndex === layerIndex &&
                rowDrag.fromIndex < layerIndex;

              const supportedGroups = TIMELINE_TRACK_GROUPS.filter((group) =>
                MOTION_PROPERTY_REGISTRY[group.primaryProp].supportedKinds.includes(layer.kind),
              );

              return (
                <div
                  key={layer.id}
                  data-timeline-layer-id={layer.id}
                  className={`relative ${isDraggingThisRow ? "opacity-55" : ""}`}
                >
                  {showDropBefore ? (
                    <div
                      data-testid="layer-reorder-indicator"
                      className="pointer-events-none absolute top-0 right-0 left-0 z-30 h-0.5 bg-pink-500"
                    />
                  ) : null}
                  {/* Main Layer Row */}
                  <div
                    className={`flex min-h-[34px] items-stretch ${
                      isSelected ? "bg-pink-500/8 dark:bg-pink-500/12" : "bg-white dark:bg-zinc-950"
                    }`}
                  >
                    <div
                      style={{ width: layersColumnWidth }}
                      className="flex shrink-0 items-center gap-0.5 border-r border-zinc-200/80 px-1.5 py-1 dark:border-zinc-800/80"
                    >
                      <button
                        type="button"
                        data-testid={`layer-drag-handle-${layer.id}`}
                        aria-label={`Drag to reorder ${layer.name}`}
                        title="Drag vertically to reorder"
                        onPointerDown={(e) => startRowDrag(e, layer.id, layerIndex)}
                        onPointerMove={handleRowDragMove}
                        onPointerUp={handleRowDragUp}
                        onPointerCancel={handleRowDragCancel}
                        className="inline-flex h-5 w-4 shrink-0 cursor-grab touch-none items-center justify-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 active:cursor-grabbing dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                      >
                        <GripIcon />
                      </button>

                      <button
                        type="button"
                        aria-label={`Expand tracks for ${layer.name}`}
                        aria-expanded={isExpanded}
                        onClick={() => onToggleExpandLayer(layer.id)}
                        className="inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                      >
                        <ChevronIcon expanded={isExpanded} />
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          if (e.shiftKey) {
                            const next = isSelected
                              ? selectedLayerIds.filter((id) => id !== layer.id)
                              : [layer.id, ...selectedLayerIds];
                            onSelectLayers(next);
                          } else {
                            onSelectLayers([layer.id]);
                          }
                        }}
                        onDoubleClick={(e) => {
                          if (layer.kind === "comp") {
                            e.stopPropagation();
                            onOpenComp(layer.compositionId);
                          }
                        }}
                        title={layer.kind === "comp" ? "Double-click to open composition" : undefined}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 truncate rounded px-1 py-0.5 text-left text-xs font-medium text-zinc-800 focus-visible:outline-2 focus-visible:outline-pink-500 dark:text-zinc-200"
                      >
                        <span className="shrink-0 text-zinc-500 dark:text-zinc-400">
                          <LayerKindIcon kind={layer.kind} />
                        </span>
                        <span className="truncate">{layer.name}</span>
                      </button>

                      {layer.kind === "comp" ? (
                        <button
                          type="button"
                          onClick={() => onOpenComp(layer.compositionId)}
                          className="shrink-0 cursor-pointer rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-sky-700 hover:bg-sky-500/25 dark:text-sky-300"
                          title="Open nested composition"
                        >
                          {layer.speed}x
                        </button>
                      ) : null}

                      <div className="flex shrink-0 items-center">
                        <button
                          type="button"
                          aria-label={`Move ${layer.name} forward`}
                          disabled={layerIndex === 0}
                          onClick={() => onReorderLayer(layer.id, -1)}
                          className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded text-zinc-400 hover:text-zinc-800 disabled:opacity-30 dark:hover:text-zinc-200"
                        >
                          <ArrowUpIcon />
                        </button>
                        <button
                          type="button"
                          aria-label={`Move ${layer.name} backward`}
                          disabled={layerIndex === composition.layers.length - 1}
                          onClick={() => onReorderLayer(layer.id, 1)}
                          className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded text-zinc-400 hover:text-zinc-800 disabled:opacity-30 dark:hover:text-zinc-200"
                        >
                          <ArrowDownIcon />
                        </button>
                      </div>
                    </div>

                    {/* Duration Bar Lane */}
                    <div
                      data-timeline-lane="true"
                      className="relative flex-1 overflow-hidden"
                    >
                      {/* Playhead vertical guide */}
                      <div
                        style={{ left: `${playheadPct}%` }}
                        className="pointer-events-none absolute top-0 bottom-0 z-20 w-px bg-pink-600/80 dark:bg-pink-500/80"
                      />
                      {snapGuidePct !== null ? (
                        <div
                          style={{ left: `${snapGuidePct}%` }}
                          className="pointer-events-none absolute top-0 bottom-0 z-20 w-px bg-sky-500/90 dark:bg-sky-400/90"
                        />
                      ) : null}

                      {/* Draggable & Trimmable Duration Bar */}
                      <div
                        data-testid={`layer-bar-${layer.id}`}
                        data-start-ms={Math.round(bounds.startMs)}
                        data-duration-ms={Math.round(bounds.durationMs)}
                        style={{
                          left: `${leftPct}%`,
                          width: `${widthPct}%`,
                        }}
                        onPointerDown={(e) => startBarDrag(e, "bar-move", layer)}
                        onPointerMove={handleBarPointerMove}
                        onPointerUp={handlePointerUpGlobal}
                        onPointerCancel={handlePointerUpGlobal}
                        onDoubleClick={(e) => {
                          if (layer.kind === "comp") {
                            e.stopPropagation();
                            onOpenComp(layer.compositionId);
                          }
                        }}
                        title={layer.kind === "comp" ? "Double-click to open composition" : undefined}
                        className={`group absolute top-1.5 bottom-1.5 flex cursor-grab items-center rounded-sm border text-[10px] font-medium select-none active:cursor-grabbing ${
                          layer.kind === "comp"
                            ? "border-sky-500/70 bg-sky-500/20 text-sky-900 dark:border-sky-400/70 dark:bg-sky-500/25 dark:text-sky-100"
                            : isSelected
                              ? "border-pink-500 bg-pink-500/20 text-pink-950 dark:border-pink-400 dark:bg-pink-500/25 dark:text-pink-100"
                              : "border-zinc-300 bg-zinc-200/80 text-zinc-800 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                        }`}
                      >
                        <div
                          data-testid={`layer-trim-left-${layer.id}`}
                          aria-label={`Trim start of ${layer.name}`}
                          onPointerDown={(e) => startBarDrag(e, "bar-trim-l", layer)}
                          onPointerMove={handleBarPointerMove}
                          onPointerUp={handlePointerUpGlobal}
                          onPointerCancel={handlePointerUpGlobal}
                          className="h-full w-2 shrink-0 cursor-ew-resize rounded-l-sm bg-black/10 hover:bg-pink-500/60 dark:bg-white/10"
                        />
                        <span className="min-w-0 flex-1 truncate px-1.5 font-mono text-[10px] tabular-nums">
                          {layer.name} ({formatTimeValue(bounds.durationMs, timeUnit)})
                        </span>
                        <div
                          data-testid={`layer-trim-right-${layer.id}`}
                          aria-label={`Trim end of ${layer.name}`}
                          onPointerDown={(e) => startBarDrag(e, "bar-trim-r", layer)}
                          onPointerMove={handleBarPointerMove}
                          onPointerUp={handlePointerUpGlobal}
                          onPointerCancel={handlePointerUpGlobal}
                          className="h-full w-2 shrink-0 cursor-ew-resize rounded-r-sm bg-black/10 hover:bg-pink-500/60 dark:bg-white/10"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Expanded Property Tracks (only keyframed / pinned / active attributes + "+ Attribute") */}
                  {isExpanded ? (() => {
                    const pinned = pinnedTracksByLayer[layer.id] ?? [];
                    const visibleGroups = supportedGroups.filter((group) => {
                      const entries = buildCombinedKeyframes(layer, group);
                      if (entries.length > 0) return true;
                      if (pinned.includes(group.primaryProp)) return true;
                      if (
                        activeTrackTarget?.layerId === layer.id &&
                        group.props.includes(activeTrackTarget.property)
                      ) {
                        return true;
                      }
                      return false;
                    });
                    const hiddenGroups = supportedGroups.filter((g) => !visibleGroups.includes(g));
                    const isAttrMenuOpen = attrMenuLayerId === layer.id;

                    return (
                    <div className="divide-y divide-zinc-200/50 bg-zinc-50/50 dark:divide-zinc-800/50 dark:bg-zinc-900/35">
                      {visibleGroups.map((group) => {
                        const prop = group.primaryProp;
                        const entries = buildCombinedKeyframes(layer, group);
                        const sourceNow = parentTimeToSourceTime(layer, playheadMs);
                        const atPlayhead = entries.some(
                          (entry) => Math.abs(entry.timeMs - sourceNow) <= Math.max(MOTION_EPSILON, 1),
                        );
                        const isTrackFocused =
                          activeTrackTarget?.layerId === layer.id &&
                          group.props.includes(activeTrackTarget.property);

                        return (
                          <div
                            key={prop}
                            tabIndex={0}
                            data-testid={`track-row-${layer.id}-${prop}`}
                            aria-label={`${layer.name} ${group.label} track`}
                            onFocus={() => onSelectTrackTarget({ layerId: layer.id, property: prop })}
                            onClick={() => onSelectTrackTarget({ layerId: layer.id, property: prop })}
                            onKeyDown={(e) => {
                              if (e.key.toLowerCase() === "k" && !e.metaKey && !e.ctrlKey && !e.altKey) {
                                e.preventDefault();
                                e.stopPropagation();
                                if (onInsertKeyframePropsAtTime && group.props.length > 1) {
                                  onInsertKeyframePropsAtTime(layer.id, group.props, playheadMs);
                                } else {
                                  onInsertKeyframeAtTime(layer.id, prop, playheadMs);
                                }
                              }
                            }}
                            className={`flex h-7 items-stretch focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-pink-500 ${
                              isTrackFocused ? "bg-pink-500/6 dark:bg-pink-500/10" : ""
                            }`}
                          >
                            <div
                              style={{ width: layersColumnWidth }}
                              className="flex shrink-0 items-center justify-between gap-1 border-r border-zinc-200/80 pr-2 pl-7 dark:border-zinc-800/80"
                            >
                              <span className="truncate text-[11px] text-zinc-600 dark:text-zinc-400">
                                {group.label}
                              </span>
                              <div className="flex items-center gap-1">
                                {entries.length > 0 ? (
                                  <span className="font-mono text-[10px] tabular-nums text-zinc-400">
                                    {entries.length}
                                  </span>
                                ) : null}
                                <button
                                  type="button"
                                  aria-label={`Toggle ${layer.name} ${group.label} keyframe`}
                                  aria-pressed={atPlayhead}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onSelectTrackTarget({ layerId: layer.id, property: prop });
                                    if (onToggleKeyframeProps && group.props.length > 1) {
                                      onToggleKeyframeProps(layer.id, group.props);
                                    } else {
                                      onToggleKeyframe(layer.id, prop);
                                    }
                                  }}
                                  className={`inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded ${
                                    atPlayhead
                                      ? "text-amber-600 dark:text-amber-400"
                                      : entries.length > 0
                                        ? "text-amber-500/80"
                                        : "text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                                  }`}
                                >
                                  <KeyframeDiamond filled={atPlayhead} />
                                </button>
                              </div>
                            </div>

                            <div
                              data-timeline-lane="true"
                              data-testid={`track-lane-${layer.id}-${prop}`}
                              onPointerDown={handleMarqueePointerDown}
                              onDoubleClick={(e) => {
                                if ((e.target as Element).closest("[data-keyframe-diamond]")) return;
                                const rect = e.currentTarget.getBoundingClientRect();
                                const clickedMs = clientXToMs(e.clientX, rect);
                                onSelectTrackTarget({ layerId: layer.id, property: prop });
                                if (onInsertKeyframePropsAtTime && group.props.length > 1) {
                                  onInsertKeyframePropsAtTime(layer.id, group.props, clickedMs);
                                } else {
                                  onInsertKeyframeAtTime(layer.id, prop, clickedMs);
                                }
                              }}
                              className="relative flex-1 cursor-crosshair overflow-hidden select-none"
                              title={`Drag to highlight keyframes · Double-click to add ${group.label} keyframe`}
                            >
                              <div
                                style={{ left: `${playheadPct}%` }}
                                className="pointer-events-none absolute top-0 bottom-0 z-10 w-px bg-pink-600/45 dark:bg-pink-500/45"
                              />
                              {snapGuidePct !== null ? (
                                <div
                                  style={{ left: `${snapGuidePct}%` }}
                                  className="pointer-events-none absolute top-0 bottom-0 z-10 w-px bg-sky-500/75 dark:bg-sky-400/75"
                                />
                              ) : null}

                              {/* Span connectors between consecutive keyframes */}
                              {entries.slice(0, -1).map((entry, idx) => {
                                const nextEntry = entries[idx + 1];
                                const fromParent = sourceTimeToParentTime(layer, entry.timeMs);
                                const toParent = sourceTimeToParentTime(layer, nextEntry.timeMs);
                                const x1 = (fromParent / durationMs) * 100;
                                const x2 = (toParent / durationMs) * 100;
                                const spanActive = selectedSpans.some(
                                  (sel) =>
                                    sel.layerId === layer.id &&
                                    group.props.includes(sel.property) &&
                                    entry.members.some((m) => m.kf.id === sel.fromKeyframeId),
                                );

                                return (
                                  <button
                                    key={`span-${entry.primaryKf.id}`}
                                    type="button"
                                    data-span-bar="true"
                                    data-span-layer={layer.id}
                                    data-span-prop={entry.primaryProp}
                                    data-span-from={entry.primaryKf.id}
                                    aria-label={`Select easing span for ${layer.name} ${group.label}`}
                                    aria-pressed={spanActive}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onSelectTrackTarget({ layerId: layer.id, property: prop });
                                      selectOrToggleSpan(
                                        {
                                          layerId: layer.id,
                                          property: entry.primaryProp,
                                          fromKeyframeId: entry.primaryKf.id,
                                        },
                                        e.shiftKey || e.metaKey || e.ctrlKey,
                                      );
                                    }}
                                    style={{
                                      left: `${Math.min(x1, x2)}%`,
                                      width: `${Math.max(0.8, Math.abs(x2 - x1))}%`,
                                    }}
                                    className={`absolute top-1/2 h-1.5 -translate-y-1/2 cursor-pointer rounded-full transition-colors ${
                                      spanActive
                                        ? "bg-pink-500 ring-2 ring-pink-500/35 dark:bg-pink-400"
                                        : "bg-amber-400/45 hover:bg-amber-400/80"
                                    }`}
                                    title="Click to select span · Shift-click to multi-select"
                                  />
                                );
                              })}

                              {/* Keyframe diamonds */}
                              {entries.map((entry, idx) => {
                                const parentMs = sourceTimeToParentTime(layer, entry.timeMs);
                                const pct = (parentMs / durationMs) * 100;
                                const spanForKf =
                                  entries.length >= 2
                                    ? idx < entries.length - 1
                                      ? entries[idx]
                                      : entries[idx - 1]
                                    : null;
                                const isSpanStart = selectedSpans.some(
                                  (sel) =>
                                    sel.layerId === layer.id &&
                                    group.props.includes(sel.property) &&
                                    (entry.members.some((m) => m.kf.id === sel.fromKeyframeId) ||
                                      (idx > 0 &&
                                        entries[idx - 1].members.some((m) => m.kf.id === sel.fromKeyframeId))),
                                );

                                return (
                                  <button
                                    key={entry.primaryKf.id}
                                    type="button"
                                    data-keyframe-diamond="true"
                                    data-span-layer={spanForKf ? layer.id : undefined}
                                    data-span-prop={spanForKf ? spanForKf.primaryProp : undefined}
                                    data-span-from={spanForKf ? spanForKf.primaryKf.id : undefined}
                                    data-testid={`kf-${layer.id}-${prop}-${idx}`}
                                    aria-label={`${layer.name} ${group.label} keyframe at ${formatTimeValue(parentMs, timeUnit)}`}
                                    style={{ left: `${pct}%` }}
                                    onPointerDown={(e) => {
                                      onSelectTrackTarget({ layerId: layer.id, property: prop });
                                      startKeyframeDrag(e, layer, entry, entries, idx);
                                    }}
                                    onPointerMove={handleKeyframePointerMove}
                                    onPointerUp={handlePointerUpGlobal}
                                    onPointerCancel={handlePointerUpGlobal}
                                    onDoubleClick={(e) => e.stopPropagation()}
                                    onContextMenu={(e) => {
                                      e.preventDefault();
                                      if (onDeleteKeyframeGroup) {
                                        onDeleteKeyframeGroup(
                                          layer.id,
                                          entry.members.map((m) => ({ prop: m.prop, keyframeId: m.kf.id })),
                                        );
                                      } else {
                                        for (const m of entry.members) {
                                          onDeleteKeyframe(layer.id, m.prop, m.kf.id);
                                        }
                                      }
                                    }}
                                    className={`absolute top-1/2 z-20 -translate-x-1/2 -translate-y-1/2 cursor-grab p-1 active:cursor-grabbing ${
                                      isSpanStart
                                        ? "text-pink-600 dark:text-pink-400"
                                        : "text-amber-500 hover:text-pink-600 dark:text-amber-400"
                                    }`}
                                    title="Drag to retime, right-click to delete"
                                  >
                                    <KeyframeDiamond filled={true} />
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}

                      {hiddenGroups.length > 0 ? (
                        <div className="flex min-h-[28px] items-center bg-zinc-50/30 dark:bg-zinc-900/20">
                          <div
                            style={{ width: layersColumnWidth }}
                            className="flex shrink-0 items-center justify-between gap-1 border-r border-zinc-200/80 py-1 pr-2 pl-7 dark:border-zinc-800/80"
                          >
                            <button
                              type="button"
                              data-testid={`add-attribute-btn-${layer.id}`}
                              aria-expanded={isAttrMenuOpen}
                              onClick={(e) => {
                                e.stopPropagation();
                                setAttrMenuLayerId((prev) => (prev === layer.id ? null : layer.id));
                              }}
                              className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-pink-600 transition-colors hover:bg-pink-500/10 focus-visible:outline-2 focus-visible:outline-pink-500 dark:text-pink-400"
                            >
                              <span>+ Attribute</span>
                            </button>
                            {visibleGroups.length === 0 ? (
                              <span className="truncate text-[10px] text-zinc-400 dark:text-zinc-500">
                                No keyframes
                              </span>
                            ) : null}
                          </div>

                          <div className="flex flex-1 flex-wrap items-center gap-1 px-2 py-1">
                            {isAttrMenuOpen ? (
                              hiddenGroups.map((group) => (
                                <button
                                  key={group.primaryProp}
                                  type="button"
                                  data-testid={`add-attr-option-${layer.id}-${group.primaryProp}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setPinnedTracksByLayer((prev) => ({
                                      ...prev,
                                      [layer.id]: prev[layer.id]?.includes(group.primaryProp)
                                        ? prev[layer.id]
                                        : [...(prev[layer.id] ?? []), group.primaryProp],
                                    }));
                                    onSelectTrackTarget({ layerId: layer.id, property: group.primaryProp });
                                    setAttrMenuLayerId(null);
                                  }}
                                  className="cursor-pointer rounded border border-zinc-200 bg-white px-2 py-0.5 text-[11px] font-medium text-zinc-700 transition-colors hover:border-pink-400 hover:text-pink-600 focus-visible:outline-2 focus-visible:outline-pink-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-pink-500 dark:hover:text-pink-300"
                                >
                                  + {group.label}
                                </button>
                              ))
                            ) : (
                              <span className="text-[10px] text-zinc-400 dark:text-zinc-500">
                                {hiddenGroups.length} unused attribute{hiddenGroups.length === 1 ? "" : "s"} hidden
                              </span>
                            )}
                          </div>
                        </div>
                      ) : null}
                    </div>
                    );
                  })() : null}
                  {showDropAfter ? (
                    <div
                      data-testid="layer-reorder-indicator"
                      className="pointer-events-none absolute right-0 bottom-0 left-0 z-30 h-0.5 bg-pink-500"
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
