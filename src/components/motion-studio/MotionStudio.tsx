import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import type { Curve } from "../easing";
import { MotionCanvas, type CanvasTool, type DrawnShapeRect } from "./MotionCanvas";
import { useMotionAutosave } from "./motionAutosave";
import {
  MOTION_PROPERTY_REGISTRY,
  addLayer,
  canPrecomposeLayers,
  createLayer,
  createMotionId,
  getAvailablePrecompTargets,
  getPathLocalBounds,
  insertKeyframeAtParentTime,
  moveKeyframe,
  moveLayerBar,
  parentTimeToSourceTime,
  precomposeLayers,
  removeKeyframe,
  removeLayers,
  reorderLayer,
  sampleComposition,
  setCompLayerSpeed,
  setKeyframeCurve,
  setLayerValueAtParentTime,
  sourceTimeToParentTime,
  trimLayerLeft,
  trimLayerRight,
  updateComposition,
  updateLayer,
  upsertKeyframeAtParentTime,
  type MotionKeyframe,
  type MotionLayer,
  type MotionPath,
  type MotionProject,
  type MotionPropertyKey,
  type MotionSpeed,
  type SampledCompositionFrame,
} from "./motionDocument";
import { curvesMatch, MOTION_EPSILON } from "./motionDocumentMath";
import { MotionEasingDock, type SelectedSpanInfo } from "./MotionEasingDock";
import {
  createBadgeBurstExampleProject,
  createBlankMotionProject,
  createHoverCardExampleProject,
} from "./motionExamples";
import {
  commitDiscrete,
  commitGesture,
  createMotionHistory,
  getActiveProject,
  previewGesture,
  redoMotion,
  resetMotionHistory,
  undoMotion,
} from "./motionHistory";
import { RedoIcon, UndoIcon } from "./motionIcons";
import { MotionInspector } from "./MotionInspector";
import {
  deleteMotionProject,
  downloadMotionProjectJson,
  duplicateMotionProject,
  importAndSaveMotionProjectJson,
  listMotionProjects,
  loadMotionProject,
  readImageFileAsDataUrl,
  type MotionProjectSummary,
} from "./motionProjectStorage";
import {
  MotionTimeline,
  getPairedPropsForProperty,
  resolveDefaultKeyframeTarget,
  type TimelineSpanSelection,
  type TimelineTrackTarget,
} from "./MotionTimeline";
import type { MotionExportFormat } from "./motionExport";
import { round2 } from "./motionViewport";

const MotionExportPanel = lazy(() =>
  import("./MotionExportPanel").then(({ MotionExportPanel }) => ({ default: MotionExportPanel })),
);

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function isNativeSpaceControl(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "BUTTON" || tag === "A" || tag === "SUMMARY") return true;
  const role = target.getAttribute("role");
  return (
    role === "button" ||
    role === "slider" ||
    role === "checkbox" ||
    role === "radio" ||
    role === "menuitem"
  );
}

const SHORTCUT_ITEMS: readonly { keys: string; label: string }[] = [
  { keys: "Space (tap)", label: "Play / Pause" },
  { keys: "Space + Drag", label: "Pan canvas viewport" },
  { keys: "Alt + Scroll", label: "Pan left / right (canvas) or scrub timeline" },
  { keys: "Shift + Scroll", label: "Pan up / down (canvas) or scroll timeline" },
  { keys: "V / H", label: "Select / Hand (Pan) tool" },
  { keys: "R / O / P", label: "Rectangle / Ellipse / Pen tool" },
  { keys: "T", label: "Add Text layer" },
  { keys: "0", label: "Fit composition to viewport" },
  { keys: ", / .", label: "Nudge playhead ±25ms (Shift ±100ms)" },
  { keys: "J / L", label: "Previous / Next keyframe" },
  { keys: "K", label: "Add keyframe at playhead" },
  { keys: "Delete", label: "Delete selected layer(s)" },
  { keys: "Ctrl/Cmd + Z", label: "Undo (Shift+Z Redo)" },
  { keys: "Esc", label: "Cancel draft / return to Select" },
];

const LAYOUT_STORAGE_KEY = "easing-studio.motion-layout.v1";

interface MotionLayoutSizes {
  rightPanelWidth: number;
  timelineHeight: number;
  layersColumnWidth: number;
}

const DEFAULT_LAYOUT: MotionLayoutSizes = {
  rightPanelWidth: 320,
  timelineHeight: 310,
  layersColumnWidth: 228,
};

function readSavedLayout(): MotionLayoutSizes {
  try {
    const raw = localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (!raw) return DEFAULT_LAYOUT;
    const parsed = JSON.parse(raw) as Partial<MotionLayoutSizes>;
    return {
      rightPanelWidth: Math.max(260, Math.min(540, Number(parsed.rightPanelWidth) || DEFAULT_LAYOUT.rightPanelWidth)),
      timelineHeight: Math.max(180, Math.min(540, Number(parsed.timelineHeight) || DEFAULT_LAYOUT.timelineHeight)),
      layersColumnWidth: Math.max(160, Math.min(380, Number(parsed.layersColumnWidth) || DEFAULT_LAYOUT.layersColumnWidth)),
    };
  } catch {
    return DEFAULT_LAYOUT;
  }
}

export function MotionStudio() {
  const [history, setHistory] = useState(() =>
    createMotionHistory<MotionProject>(createBlankMotionProject()),
  );
  const project = getActiveProject(history);

  const [compStack, setCompStack] = useState<string[]>(() => [project.rootCompositionId]);
  const [playheadMs, setPlayheadMs] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [loop, setLoop] = useState(true);
  const [timeUnit, setTimeUnit] = useState<"ms" | "s">("ms");
  const [tool, setTool] = useState<CanvasTool>("select");
  const [selectedLayerIds, setSelectedLayerIds] = useState<string[]>([]);
  const [expandedLayerIds, setExpandedLayerIds] = useState<string[]>([]);
  const [editingPathLayerId, setEditingPathLayerId] = useState<string | null>(null);
  const [selectedSpans, setSelectedSpans] = useState<TimelineSpanSelection[]>([]);
  const [activeTrackTarget, setActiveTrackTarget] = useState<TimelineTrackTarget | null>(null);
  const [layout, setLayout] = useState<MotionLayoutSizes>(() => readSavedLayout());
  const [spacePanActive, setSpacePanActive] = useState(false);
  const [fitSignal, setFitSignal] = useState(0);
  const [panelView, setPanelView] = useState<"editor" | "export">("editor");
  const [exportFormat, setExportFormat] = useState<MotionExportFormat>("react");

  const [savedProjects, setSavedProjects] = useState<MotionProjectSummary[]>([]);
  const [projectsMenuOpen, setProjectsMenuOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const jsonImportRef = useRef<HTMLInputElement>(null);
  const imageImportRef = useRef<HTMLInputElement>(null);
  const replaceImageLayerIdRef = useRef<string | null>(null);
  const playheadRef = useRef(playheadMs);
  playheadRef.current = playheadMs;
  const spacePanActiveRef = useRef(spacePanActive);
  spacePanActiveRef.current = spacePanActive;
  const spaceUsedForPanRef = useRef(false);

  // Keep active comp stack valid if undo/redo or project load changes compositions
  const activeCompId = useMemo(() => {
    for (let i = compStack.length - 1; i >= 0; i--) {
      if (project.compositions[compStack[i]]) return compStack[i];
    }
    return project.rootCompositionId;
  }, [compStack, project.compositions, project.rootCompositionId]);

  const activeComp = project.compositions[activeCompId] ?? project.compositions[project.rootCompositionId];

  const validBreadcrumbs = useMemo(() => {
    const ids = compStack.filter((id) => Boolean(project.compositions[id]));
    if (ids.length === 0 || ids[0] !== project.rootCompositionId) {
      return [project.rootCompositionId];
    }
    return ids;
  }, [compStack, project.compositions, project.rootCompositionId]);

  const sampledFrame: SampledCompositionFrame = useMemo(
    () =>
      sampleComposition(project, activeComp.id, playheadMs, { includeHidden: true }) ?? {
        compositionId: activeComp.id,
        width: activeComp.width,
        height: activeComp.height,
        durationMs: activeComp.durationMs,
        timeMs: playheadMs,
        layers: [],
      },
    [activeComp.durationMs, activeComp.height, activeComp.id, activeComp.width, playheadMs, project],
  );

  const primarySampled = useMemo(() => {
    if (selectedLayerIds.length === 0) return null;
    return sampledFrame.layers.find((l) => l.layer.id === selectedLayerIds[0]) ?? null;
  }, [sampledFrame.layers, selectedLayerIds]);

  const availablePrecomps = useMemo(
    () => getAvailablePrecompTargets(project, activeComp.id),
    [activeComp.id, project],
  );

  const announce = useCallback((msg: string) => {
    setErrorMessage(null);
    setStatusMessage(msg);
  }, []);

  const refreshSavedProjects = useCallback(async () => {
    const res = await listMotionProjects();
    if (res.ok) {
      setSavedProjects(res.value);
    }
  }, []);

  const autosave = useMotionAutosave({
    committedProject: history.present,
    onSaved: () => {
      void refreshSavedProjects();
    },
  });

  useEffect(() => {
    void refreshSavedProjects();
  }, [refreshSavedProjects]);

  useEffect(() => {
    try {
      localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(layout));
    } catch {
      // Ignore storage quota errors
    }
  }, [layout]);

  const startRightPanelResize = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX;
    const startW = layout.rightPanelWidth;
    const onMove = (ev: PointerEvent) => {
      const next = Math.max(260, Math.min(540, Math.round(startW - (ev.clientX - startX))));
      setLayout((prev) => ({ ...prev, rightPanelWidth: next }));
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

  const startTimelineHeightResize = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startY = e.clientY;
    const startH = layout.timelineHeight;
    const onMove = (ev: PointerEvent) => {
      const next = Math.max(180, Math.min(540, Math.round(startH - (ev.clientY - startY))));
      setLayout((prev) => ({ ...prev, timelineHeight: next }));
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

  // Playback RAF loop
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTime = performance.now();

    const step = (now: number) => {
      const dt = Math.min(100, Math.max(0, now - lastTime));
      lastTime = now;
      const duration = Math.max(100, activeComp.durationMs);
      let next = playheadRef.current + dt;
      if (next >= duration) {
        if (loop) {
          next = next % duration;
        } else {
          setPlayheadMs(duration);
          setIsPlaying(false);
          return;
        }
      }
      setPlayheadMs(next);
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [activeComp.durationMs, isPlaying, loop]);

  // Clamp playhead when active composition duration shrinks
  useEffect(() => {
    setPlayheadMs((prev) => Math.min(prev, activeComp.durationMs));
  }, [activeComp.durationMs]);

  // Load / switch project helper (flushes pending autosave before switching)
  const loadProjectIntoEditor = useCallback(
    async (nextProject: MotionProject, label: string, alreadySaved = false) => {
      await autosave.flushPendingSave();
      autosave.resetBaseline(nextProject, alreadySaved);
      setHistory(resetMotionHistory(nextProject));
      setCompStack([nextProject.rootCompositionId]);
      setPlayheadMs(0);
      setIsPlaying(false);
      setTool("select");
      setSelectedLayerIds([]);
      setExpandedLayerIds([]);
      setEditingPathLayerId(null);
      setSelectedSpans([]);
      setActiveTrackTarget(null);
      setPanelView("editor");
      setProjectsMenuOpen(false);
      setShortcutsOpen(false);
      announce(label);
    },
    [announce, autosave],
  );

  // Resolved selected spans for Easing Dock (supports single and multi-span batch editing)
  const resolvedSelectedSpans: SelectedSpanInfo[] = useMemo(() => {
    const list: SelectedSpanInfo[] = [];
    for (const sel of selectedSpans) {
      const layer = activeComp.layers.find((l) => l.id === sel.layerId);
      if (!layer) continue;
      const track = layer.tracks[sel.property] as MotionKeyframe[] | undefined;
      if (!track || track.length < 2) continue;
      const idx = track.findIndex((kf) => kf.id === sel.fromKeyframeId);
      if (idx < 0 || idx >= track.length - 1) continue;
      const fromKf = track[idx];
      const toKf = track[idx + 1];
      list.push({
        layerId: layer.id,
        layerName: layer.name,
        property: sel.property,
        propertyLabel: MOTION_PROPERTY_REGISTRY[sel.property].label,
        fromKeyframeId: fromKf.id,
        fromMs: sourceTimeToParentTime(layer, fromKf.timeMs),
        toMs: sourceTimeToParentTime(layer, toKf.timeMs),
        curve: fromKf.curve,
      });
    }
    return list;
  }, [activeComp.layers, selectedSpans]);

  const activeSpanInfo: SelectedSpanInfo | null = resolvedSelectedSpans[0] ?? null;

  const isMixedCurve = useMemo(() => {
    if (resolvedSelectedSpans.length < 2) return false;
    const first = resolvedSelectedSpans[0].curve;
    return resolvedSelectedSpans.some((s) => !curvesMatch(s.curve, first));
  }, [resolvedSelectedSpans]);

  const handleOpenComp = useCallback(
    (compId: string) => {
      const target = project.compositions[compId];
      if (!target) return;
      setIsPlaying(false);
      setPlayheadMs(0);
      setSelectedLayerIds([]);
      setEditingPathLayerId(null);
      setSelectedSpans([]);
      setCompStack((prev) => {
        const existingIdx = prev.indexOf(compId);
        if (existingIdx !== -1) return prev.slice(0, existingIdx + 1);
        return [...prev, compId];
      });
      announce(`Opened composition ${target.name}`);
    },
    [announce, project.compositions],
  );

  const handleCommitShape = useCallback(
    (kind: "rect" | "ellipse", rect: DrawnShapeRect) => {
      const width = Math.max(4, round2(rect.width));
      const height = Math.max(4, round2(rect.height));
      const pivotX = round2(width / 2);
      const pivotY = round2(height / 2);
      const cx = round2(rect.x + pivotX);
      const cy = round2(rect.y + pivotY);

      const layer =
        kind === "rect"
          ? createLayer("rect", {
              name: `Rectangle ${activeComp.layers.length + 1}`,
              startMs: 0,
              sourceInMs: 0,
              sourceOutMs: activeComp.durationMs,
              width,
              height,
              cornerRadius: Math.min(16, Math.round(Math.min(width, height) / 4)),
              values: { x: cx, y: cy, pivotX, pivotY, fill: "#ec4899", stroke: "#fbcfe8", strokeWidth: 2 },
            })
          : createLayer("ellipse", {
              name: `Ellipse ${activeComp.layers.length + 1}`,
              startMs: 0,
              sourceInMs: 0,
              sourceOutMs: activeComp.durationMs,
              width,
              height,
              values: { x: cx, y: cy, pivotX, pivotY, fill: "#f59e0b", stroke: "#fef3c7", strokeWidth: 2 },
            });

      setHistory((h) => commitDiscrete(h, addLayer(getActiveProject(h), activeComp.id, layer, 0)));
      setSelectedLayerIds([layer.id]);
      setTool("select");
      announce(`Created ${layer.name}`);
    },
    [activeComp.durationMs, activeComp.id, activeComp.layers.length, announce],
  );

  const handleAddText = useCallback(() => {
    const cx = Math.round(activeComp.width / 2);
    const cy = Math.round(activeComp.height / 2);
    const layer = createLayer("text", {
      name: `Text ${activeComp.layers.length + 1}`,
      startMs: 0,
      sourceInMs: 0,
      sourceOutMs: activeComp.durationMs,
      text: "Motion",
      fontSize: 36,
      fontWeight: 700,
      textAlign: "center",
      values: { x: cx, y: cy, fill: "#ffffff", stroke: "transparent", strokeWidth: 0 },
    });
    setHistory((h) => commitDiscrete(h, addLayer(getActiveProject(h), activeComp.id, layer, 0)));
    setSelectedLayerIds([layer.id]);
    setTool("select");
    announce(`Added ${layer.name}`);
  }, [activeComp.durationMs, activeComp.height, activeComp.id, activeComp.layers.length, activeComp.width, announce]);

  const handleCommitPenPath = useCallback(
    (worldPath: MotionPath) => {
      if (worldPath.points.length < 2) return;
      const bounds = getPathLocalBounds(worldPath);
      const offsetX = bounds.minX;
      const offsetY = bounds.minY;
      const localPath: MotionPath = {
        closed: worldPath.closed,
        points: worldPath.points.map((pt, idx) => ({
          id: pt.id ?? `pt_${idx}`,
          x: round2(pt.x - offsetX),
          y: round2(pt.y - offsetY),
          ...(pt.inHandle
            ? { inHandle: { x: round2(pt.inHandle.x - offsetX), y: round2(pt.inHandle.y - offsetY) } }
            : {}),
          ...(pt.outHandle
            ? { outHandle: { x: round2(pt.outHandle.x - offsetX), y: round2(pt.outHandle.y - offsetY) } }
            : {}),
        })),
      };
      const pivotX = round2(bounds.width / 2);
      const pivotY = round2(bounds.height / 2);
      const layer = createLayer("path", {
        name: `Path ${activeComp.layers.length + 1}`,
        startMs: 0,
        sourceInMs: 0,
        sourceOutMs: activeComp.durationMs,
        path: localPath,
        values: {
          x: round2(offsetX + pivotX),
          y: round2(offsetY + pivotY),
          pivotX,
          pivotY,
          fill: worldPath.closed ? "#ec4899" : "transparent",
          stroke: "#f472b6",
          strokeWidth: 3,
        },
      });
      setHistory((h) => commitDiscrete(h, addLayer(getActiveProject(h), activeComp.id, layer, 0)));
      setSelectedLayerIds([layer.id]);
      announce(`Created ${layer.name}`);
    },
    [activeComp.durationMs, activeComp.id, activeComp.layers.length, announce],
  );

  const handleImageFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const res = await readImageFileAsDataUrl(file);
    if (!res.ok) {
      setErrorMessage(res.message);
      return;
    }
    const { src, intrinsicWidth, intrinsicHeight } = res.value;
    const replaceId = replaceImageLayerIdRef.current;
    replaceImageLayerIdRef.current = null;

    if (replaceId) {
      setHistory((h) =>
        commitDiscrete(
          h,
          updateLayer(getActiveProject(h), activeComp.id, replaceId, (layer) =>
            layer.kind === "image"
              ? { ...layer, src, intrinsicWidth, intrinsicHeight }
              : layer,
          ),
        ),
      );
      announce("Replaced image asset");
      return;
    }

    const maxW = activeComp.width * 0.6;
    const maxH = activeComp.height * 0.6;
    const scale = Math.min(1, maxW / Math.max(1, intrinsicWidth), maxH / Math.max(1, intrinsicHeight));
    const width = Math.max(24, Math.round(intrinsicWidth * scale));
    const height = Math.max(24, Math.round(intrinsicHeight * scale));
    const layer = createLayer("image", {
      name: file.name.replace(/\.[^.]+$/, "") || `Image ${activeComp.layers.length + 1}`,
      src,
      intrinsicWidth,
      intrinsicHeight,
      width,
      height,
      startMs: 0,
      sourceInMs: 0,
      sourceOutMs: activeComp.durationMs,
      values: {
        x: Math.round(activeComp.width / 2),
        y: Math.round(activeComp.height / 2),
        pivotX: Math.round(width / 2),
        pivotY: Math.round(height / 2),
      },
    });
    setHistory((h) => commitDiscrete(h, addLayer(getActiveProject(h), activeComp.id, layer, 0)));
    setSelectedLayerIds([layer.id]);
    announce(`Imported image ${layer.name}`);
  };

  const handleInsertKeyframeAtTime = useCallback(
    (layerId: string, prop: MotionPropertyKey, parentMs: number) => {
      const clampedMs = Math.max(0, Math.min(activeComp.durationMs, Math.round(parentMs)));
      const res = insertKeyframeAtParentTime(project, activeComp.id, layerId, prop, clampedMs);
      if (!res.keyframeId) return;
      if (res.inserted) {
        setHistory((h) => commitDiscrete(h, res.project));
        announce(`Added ${MOTION_PROPERTY_REGISTRY[prop].label} keyframe at ${clampedMs}ms`);
      } else {
        announce(`${MOTION_PROPERTY_REGISTRY[prop].label} keyframe already exists at ${clampedMs}ms`);
      }
      setIsPlaying(false);
      setPlayheadMs(clampedMs);
      setSelectedLayerIds([layerId]);
      setExpandedLayerIds((prev) => (prev.includes(layerId) ? prev : [...prev, layerId]));
      setActiveTrackTarget({ layerId, property: prop });
      if (res.spanFromKeyframeId) {
        setSelectedSpans([
          {
            layerId,
            property: prop,
            fromKeyframeId: res.spanFromKeyframeId,
          },
        ]);
      }
    },
    [activeComp.durationMs, activeComp.id, announce, project],
  );

  const handleInsertKeyframePropsAtTime = useCallback(
    (layerId: string, props: readonly MotionPropertyKey[], parentMs: number) => {
      if (props.length === 0) return;
      const clampedMs = Math.max(0, Math.min(activeComp.durationMs, Math.round(parentMs)));
      let nextProject = project;
      let anyInserted = false;
      let spanFromKfId: string | null = null;
      const primaryProp = props[0];

      for (const prop of props) {
        const res = insertKeyframeAtParentTime(nextProject, activeComp.id, layerId, prop, clampedMs);
        if (res.inserted) {
          nextProject = res.project;
          anyInserted = true;
        }
        if (prop === primaryProp && res.spanFromKeyframeId) {
          spanFromKfId = res.spanFromKeyframeId;
        }
      }

      if (anyInserted) {
        setHistory((h) => commitDiscrete(h, nextProject));
        announce(`Added ${MOTION_PROPERTY_REGISTRY[primaryProp].label} keyframe at ${clampedMs}ms`);
      } else {
        announce(`${MOTION_PROPERTY_REGISTRY[primaryProp].label} keyframe already exists at ${clampedMs}ms`);
      }
      setIsPlaying(false);
      setPlayheadMs(clampedMs);
      setSelectedLayerIds([layerId]);
      setExpandedLayerIds((prev) => (prev.includes(layerId) ? prev : [...prev, layerId]));
      setActiveTrackTarget({ layerId, property: primaryProp });
      if (spanFromKfId) {
        setSelectedSpans([
          {
            layerId,
            property: primaryProp,
            fromKeyframeId: spanFromKfId,
          },
        ]);
      }
    },
    [activeComp.durationMs, activeComp.id, announce, project],
  );

  const handleToggleKeyframeProps = useCallback(
    (layerId: string, props: readonly MotionPropertyKey[]) => {
      if (props.length === 0) return;
      const sampled = sampledFrame.layers.find((l) => l.layer.id === layerId);
      if (!sampled) return;
      const layer = sampled.layer;
      const sourceMs = parentTimeToSourceTime(layer, playheadMs);

      const existingPairs: { prop: MotionPropertyKey; id: string }[] = [];
      for (const prop of props) {
        const track = layer.tracks[prop] as MotionKeyframe[] | undefined;
        const found = track?.find((kf) => Math.abs(kf.timeMs - sourceMs) <= Math.max(MOTION_EPSILON, 1));
        if (found) existingPairs.push({ prop, id: found.id });
      }

      if (existingPairs.length === props.length) {
        setHistory((h) => {
          let next = getActiveProject(h);
          for (const item of existingPairs) {
            next = removeKeyframe(next, activeComp.id, layerId, item.prop, item.id);
          }
          return commitDiscrete(h, next);
        });
        announce(`Removed ${MOTION_PROPERTY_REGISTRY[props[0]].label} keyframes`);
      } else {
        handleInsertKeyframePropsAtTime(layerId, props, playheadMs);
      }
    },
    [activeComp.id, announce, handleInsertKeyframePropsAtTime, playheadMs, sampledFrame.layers],
  );

  const handleToggleKeyframe = useCallback(
    (layerId: string, prop: MotionPropertyKey) => {
      const sampled = sampledFrame.layers.find((l) => l.layer.id === layerId);
      if (!sampled) return;
      const layer = sampled.layer;
      const sourceMs = parentTimeToSourceTime(layer, playheadMs);
      const track = layer.tracks[prop] as MotionKeyframe[] | undefined;
      const existing = track?.find((kf) => Math.abs(kf.timeMs - sourceMs) <= Math.max(MOTION_EPSILON, 1));

      if (existing) {
        setHistory((h) =>
          commitDiscrete(h, removeKeyframe(getActiveProject(h), activeComp.id, layerId, prop, existing.id)),
        );
        announce(`Removed ${MOTION_PROPERTY_REGISTRY[prop].label} keyframe`);
      } else {
        const res = insertKeyframeAtParentTime(project, activeComp.id, layerId, prop, playheadMs);
        if (res.inserted) {
          setHistory((h) => commitDiscrete(h, res.project));
          setExpandedLayerIds((prev) => (prev.includes(layerId) ? prev : [...prev, layerId]));
          setActiveTrackTarget({ layerId, property: prop });
          if (res.spanFromKeyframeId) {
            setSelectedSpans([
              {
                layerId,
                property: prop,
                fromKeyframeId: res.spanFromKeyframeId,
              },
            ]);
          }
          announce(`Added ${MOTION_PROPERTY_REGISTRY[prop].label} keyframe`);
          return;
        }
        const val = sampled.values[prop];
        if (val === undefined) return;
        setHistory((h) =>
          commitDiscrete(
            h,
            upsertKeyframeAtParentTime(
              getActiveProject(h),
              activeComp.id,
              layerId,
              prop,
              playheadMs,
              val as never,
            ),
          ),
        );
        setExpandedLayerIds((prev) => (prev.includes(layerId) ? prev : [...prev, layerId]));
        setActiveTrackTarget({ layerId, property: prop });
        announce(`Added ${MOTION_PROPERTY_REGISTRY[prop].label} keyframe`);
      }
    },
    [activeComp.id, announce, playheadMs, project, sampledFrame.layers],
  );

  const handleEditProperty = useCallback(
    <K extends MotionPropertyKey>(
      layerId: string,
      prop: K,
      value: K extends "fill" | "stroke" ? string : K extends "path" ? MotionPath : number,
    ) => {
      setHistory((h) =>
        commitDiscrete(
          h,
          setLayerValueAtParentTime(
            getActiveProject(h),
            activeComp.id,
            layerId,
            prop,
            playheadMs,
            value as never,
          ),
        ),
      );
    },
    [activeComp.id, playheadMs],
  );

  const handlePreviewLayerProps = useCallback(
    (layerId: string, updates: Partial<Record<MotionPropertyKey, number | string | MotionPath>>) => {
      setHistory((h) => {
        let next = getActiveProject(h);
        for (const [k, v] of Object.entries(updates)) {
          if (v !== undefined) {
            next = setLayerValueAtParentTime(
              next,
              activeComp.id,
              layerId,
              k as MotionPropertyKey,
              playheadMs,
              v as never,
            );
          }
        }
        return previewGesture(h, next);
      });
    },
    [activeComp.id, playheadMs],
  );

  const handlePrecomposeSelected = useCallback(() => {
    if (selectedLayerIds.length === 0) return;
    const check = canPrecomposeLayers(project, activeComp.id, selectedLayerIds);
    if (!check.ok) {
      setErrorMessage(check.reason);
      return;
    }
    const res = precomposeLayers(project, activeComp.id, selectedLayerIds);
    if (!res) return;
    setHistory((h) => commitDiscrete(h, res.project));
    setSelectedLayerIds([res.compLayer.id]);
    setEditingPathLayerId(null);
    setSelectedSpans([]);
    announce(`Precomposed into ${res.composition.name}`);
  }, [activeComp.id, announce, project, selectedLayerIds]);

  const handleDuplicateSelected = useCallback(() => {
    if (selectedLayerIds.length === 0) return;
    let nextProject = project;
    const newIds: string[] = [];
    for (const id of selectedLayerIds) {
      const idx = nextProject.compositions[activeComp.id]?.layers.findIndex((l) => l.id === id) ?? -1;
      if (idx === -1) continue;
      const orig = nextProject.compositions[activeComp.id].layers[idx];
      const clone: MotionLayer = {
        ...structuredClone(orig),
        id: createMotionId("layer"),
        name: `${orig.name} Copy`,
        values: {
          ...structuredClone(orig.values),
          x: round2(orig.values.x + 36),
        },
      };
      nextProject = addLayer(nextProject, activeComp.id, clone, idx);
      newIds.push(clone.id);
    }
    if (newIds.length > 0) {
      setHistory((h) => commitDiscrete(h, nextProject));
      setSelectedLayerIds(newIds);
      announce(`Duplicated ${newIds.length} layer${newIds.length > 1 ? "s" : ""}`);
    }
  }, [activeComp.id, announce, project, selectedLayerIds]);

  const handleDeleteSelected = useCallback(() => {
    if (selectedLayerIds.length === 0) return;
    setHistory((h) => commitDiscrete(h, removeLayers(getActiveProject(h), activeComp.id, selectedLayerIds)));
    setSelectedLayerIds([]);
    setEditingPathLayerId(null);
    announce("Deleted selected layer");
  }, [activeComp.id, announce, selectedLayerIds]);

  const handleReorderLayer = useCallback(
    (layerId: string, delta: -1 | 1) => {
      const idx = activeComp.layers.findIndex((l) => l.id === layerId);
      if (idx === -1) return;
      const target = idx + delta;
      if (target < 0 || target >= activeComp.layers.length) return;
      setHistory((h) => commitDiscrete(h, reorderLayer(getActiveProject(h), activeComp.id, layerId, target)));
    },
    [activeComp.id, activeComp.layers],
  );

  const handleReorderLayerTo = useCallback(
    (layerId: string, targetIndex: number) => {
      const idx = activeComp.layers.findIndex((l) => l.id === layerId);
      if (idx === -1 || targetIndex === idx) return;
      if (targetIndex < 0 || targetIndex >= activeComp.layers.length) return;
      setHistory((h) => commitDiscrete(h, reorderLayer(getActiveProject(h), activeComp.id, layerId, targetIndex)));
      announce(`Reordered layer to position ${targetIndex + 1}`);
    },
    [activeComp.id, activeComp.layers, announce],
  );

  // Jump to previous / next keyframe on selected layer or active track target
  const handleJumpKeyframe = useCallback(
    (direction: -1 | 1) => {
      const targetLayerId = activeTrackTarget?.layerId ?? selectedLayerIds[0];
      const layer = activeComp.layers.find((l) => l.id === targetLayerId);
      if (!layer) return;

      const times: number[] = [];
      const props = activeTrackTarget && activeTrackTarget.layerId === layer.id
        ? [activeTrackTarget.property]
        : (Object.keys(layer.tracks) as MotionPropertyKey[]);
      for (const prop of props) {
        const track = layer.tracks[prop] as MotionKeyframe[] | undefined;
        if (!track) continue;
        for (const kf of track) {
          times.push(Math.round(sourceTimeToParentTime(layer, kf.timeMs)));
        }
      }
      const uniqueSorted = Array.from(new Set(times)).sort((a, b) => a - b);
      if (uniqueSorted.length === 0) return;

      const now = Math.round(playheadRef.current);
      const targetMs =
        direction > 0
          ? uniqueSorted.find((t) => t > now + 1)
          : [...uniqueSorted].reverse().find((t) => t < now - 1);
      if (targetMs !== undefined) {
        setIsPlaying(false);
        setPlayheadMs(Math.max(0, Math.min(activeComp.durationMs, targetMs)));
      }
    },
    [activeComp.durationMs, activeComp.layers, activeTrackTarget, selectedLayerIds],
  );

  // Global keyboard shortcuts (focus-scoped, native-safe, Space tap vs Space+drag pan)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;

      // Undo / Redo
      if ((e.metaKey || e.ctrlKey) && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === "z") {
          e.preventDefault();
          if (e.shiftKey) {
            setHistory((h) => redoMotion(h));
            announce("Redo");
          } else {
            setHistory((h) => undoMotion(h));
            announce("Undo");
          }
          return;
        }
        if (key === "y" && !e.shiftKey) {
          e.preventDefault();
          setHistory((h) => redoMotion(h));
          announce("Redo");
          return;
        }
        // Do not hijack any other Ctrl/Cmd browser shortcuts
        return;
      }

      if (e.altKey) return;

      // Spacebar: tap toggles play/pause, hold + pointer drag pans viewport without toggling
      if (e.code === "Space") {
        if (isNativeSpaceControl(e.target)) return;
        e.preventDefault();
        if (!e.repeat) {
          spaceUsedForPanRef.current = false;
          setSpacePanActive(true);
        }
        return;
      }

      if (e.key === "Escape") {
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          return;
        }
        if (projectsMenuOpen) {
          setProjectsMenuOpen(false);
          return;
        }
        if (editingPathLayerId) {
          setEditingPathLayerId(null);
          return;
        }
        if (tool !== "select") {
          setTool("select");
          return;
        }
        if (selectedLayerIds.length > 0) {
          setSelectedLayerIds([]);
        }
        return;
      }

      if (e.key === "?" || (e.key === "/" && e.shiftKey)) {
        e.preventDefault();
        setShortcutsOpen((o) => !o);
        return;
      }

      const lower = e.key.toLowerCase();

      if (lower === "," || lower === ".") {
        e.preventDefault();
        const delta = (e.shiftKey ? 100 : 25) * (lower === "." ? 1 : -1);
        setIsPlaying(false);
        setPlayheadMs((prev) => Math.max(0, Math.min(activeComp.durationMs, Math.round(prev + delta))));
        return;
      }

      if (e.repeat) return;

      if (lower === "v") {
        e.preventDefault();
        setTool("select");
        return;
      }
      if (lower === "h") {
        e.preventDefault();
        setEditingPathLayerId(null);
        setTool("hand");
        return;
      }
      if (lower === "r") {
        e.preventDefault();
        setEditingPathLayerId(null);
        setTool("rect");
        return;
      }
      if (lower === "o") {
        e.preventDefault();
        setEditingPathLayerId(null);
        setTool("ellipse");
        return;
      }
      if (lower === "p") {
        e.preventDefault();
        setEditingPathLayerId(null);
        setTool("pen");
        return;
      }
      if (lower === "t") {
        e.preventDefault();
        handleAddText();
        return;
      }
      if (e.key === "0") {
        e.preventDefault();
        setFitSignal((n) => n + 1);
        return;
      }
      if (lower === "j") {
        e.preventDefault();
        handleJumpKeyframe(-1);
        return;
      }
      if (lower === "l") {
        e.preventDefault();
        handleJumpKeyframe(1);
        return;
      }
      if (lower === "k") {
        const target = resolveDefaultKeyframeTarget(
          activeComp.layers,
          selectedLayerIds,
          activeTrackTarget,
          playheadRef.current,
        );
        if (target) {
          e.preventDefault();
          const paired = getPairedPropsForProperty(target.property);
          if (paired.length > 1) {
            handleInsertKeyframePropsAtTime(target.layerId, paired, playheadRef.current);
          } else {
            handleInsertKeyframeAtTime(target.layerId, target.property, playheadRef.current);
          }
        }
        return;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && selectedLayerIds.length > 0) {
        if (isNativeSpaceControl(e.target)) return;
        e.preventDefault();
        handleDeleteSelected();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space" && spacePanActiveRef.current) {
        setSpacePanActive(false);
        if (!spaceUsedForPanRef.current && tool !== "pen") {
          setIsPlaying((p) => !p);
        }
        spaceUsedForPanRef.current = false;
      }
    };

    const onBlur = () => {
      if (spacePanActiveRef.current) {
        setSpacePanActive(false);
        spaceUsedForPanRef.current = false;
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [
    activeComp.durationMs,
    activeComp.layers,
    activeTrackTarget,
    announce,
    editingPathLayerId,
    handleAddText,
    handleDeleteSelected,
    handleInsertKeyframeAtTime,
    handleInsertKeyframePropsAtTime,
    handleJumpKeyframe,
    projectsMenuOpen,
    selectedLayerIds,
    shortcutsOpen,
    tool,
  ]);

  const handleAddCompInstance = useCallback(
    (targetCompId: string) => {
      const target = project.compositions[targetCompId];
      if (!target) return;
      const layer = createLayer("comp", {
        name: `${target.name} Instance`,
        compositionId: target.id,
        speed: 1,
        startMs: 0,
        sourceInMs: 0,
        sourceOutMs: target.durationMs,
        compWidth: target.width,
        compHeight: target.height,
        values: {
          x: Math.round(activeComp.width / 2),
          y: Math.round(activeComp.height / 2),
          pivotX: Math.round(target.width / 2),
          pivotY: Math.round(target.height / 2),
        },
      });
      setHistory((h) => commitDiscrete(h, addLayer(getActiveProject(h), activeComp.id, layer, 0)));
      setSelectedLayerIds([layer.id]);
      announce(`Added linked instance of ${target.name}`);
    },
    [activeComp.height, activeComp.id, activeComp.width, announce, project.compositions],
  );

  const handleSaveProject = async () => {
    const res = await autosave.saveNow(history.present);
    if (!res.ok) {
      setErrorMessage(res.message);
      return;
    }
    await refreshSavedProjects();
    announce(`Saved project "${history.present.name}"`);
  };

  const handleJsonImport = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const res = await importAndSaveMotionProjectJson(text);
      if (!res.ok) {
        setErrorMessage(res.message);
        return;
      }
      await refreshSavedProjects();
      await loadProjectIntoEditor(res.value.project, `Imported "${res.value.project.name}"`, true);
    } catch {
      setErrorMessage("Could not read JSON file.");
    }
  };

  const applyCurveToSelectedSpans = useCallback(
    (baseProject: MotionProject, curve: Curve): MotionProject => {
      if (resolvedSelectedSpans.length === 0) return baseProject;
      let next = baseProject;
      for (const span of resolvedSelectedSpans) {
        const primaryProp = span.property as MotionPropertyKey;
        next = setKeyframeCurve(
          next,
          activeComp.id,
          span.layerId,
          primaryProp,
          span.fromKeyframeId,
          curve,
        );
        const paired = getPairedPropsForProperty(primaryProp);
        if (paired.length > 1) {
          const comp = next.compositions[activeComp.id];
          const layer = comp?.layers.find((l) => l.id === span.layerId);
          const primaryTrack = layer?.tracks[primaryProp] as MotionKeyframe[] | undefined;
          const primaryKf = primaryTrack?.find((kf) => kf.id === span.fromKeyframeId);
          if (layer && primaryKf) {
            for (const siblingProp of paired) {
              if (siblingProp === primaryProp) continue;
              const siblingTrack = layer.tracks[siblingProp] as MotionKeyframe[] | undefined;
              const siblingKf = siblingTrack?.find(
                (kf) => Math.abs(kf.timeMs - primaryKf.timeMs) <= Math.max(MOTION_EPSILON, 1),
              );
              if (siblingKf) {
                next = setKeyframeCurve(
                  next,
                  activeComp.id,
                  span.layerId,
                  siblingProp,
                  siblingKf.id,
                  curve,
                );
              }
            }
          }
        }
      }
      return next;
    },
    [activeComp.id, resolvedSelectedSpans],
  );

  const handleCurvePreview = (curve: Curve) => {
    if (resolvedSelectedSpans.length === 0) return;
    setHistory((h) => previewGesture(h, applyCurveToSelectedSpans(getActiveProject(h), curve)));
  };

  const handleCurveCommit = (curve: Curve) => {
    if (resolvedSelectedSpans.length === 0) return;
    setHistory((h) => commitGesture(h, applyCurveToSelectedSpans(getActiveProject(h), curve)));
  };

  const ghostBtnCls =
    "inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-zinc-600 transition-colors duration-150 hover:bg-zinc-100 hover:text-zinc-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 disabled:cursor-not-allowed disabled:opacity-35 dark:text-zinc-400 dark:hover:bg-zinc-800/80 dark:hover:text-zinc-100";

  const templatePillBtnCls =
    "cursor-pointer rounded-md px-2 py-1 text-xs font-medium text-zinc-600 transition-colors duration-150 hover:bg-white hover:text-zinc-950 hover:shadow-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100";

  return (
    <main className="flex min-h-0 flex-1 flex-col bg-zinc-100 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      {/* Hidden File Inputs */}
      <input
        ref={jsonImportRef}
        type="file"
        accept=".json,application/json"
        aria-label="Import project JSON"
        className="sr-only"
        onChange={handleJsonImport}
      />
      <input
        ref={imageImportRef}
        type="file"
        accept="image/*"
        aria-label="Import image file"
        className="sr-only"
        onChange={handleImageFileChange}
      />

      {/* Project & Breadcrumb Workspace Header */}
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-zinc-200/90 bg-white px-4 py-2 dark:border-zinc-800/90 dark:bg-zinc-950">
        {/* Left: Project Identity + Breadcrumbs */}
        <div className="flex min-w-0 items-center gap-2.5">
          <input
            type="text"
            aria-label="Project Name"
            value={project.name}
            onChange={(e) => {
              const nextName = e.target.value;
              setHistory((h) => commitDiscrete(h, { ...getActiveProject(h), name: nextName }));
            }}
            className="w-36 rounded-md border border-transparent bg-transparent px-2 py-1 text-xs font-semibold text-zinc-900 transition-colors hover:border-zinc-200 hover:bg-zinc-50 focus:border-pink-500 focus:bg-white focus:outline-none dark:text-zinc-100 dark:hover:border-zinc-800 dark:hover:bg-zinc-900 dark:focus:bg-zinc-900"
          />

          <span className="h-4 w-px bg-zinc-200 dark:bg-zinc-800" aria-hidden="true" />

          {/* Composition Breadcrumbs */}
          <nav aria-label="Composition hierarchy" className="flex items-center gap-1 text-xs">
            {validBreadcrumbs.map((compId, idx) => {
              const comp = project.compositions[compId];
              if (!comp) return null;
              const isCurrent = compId === activeComp.id;
              return (
                <div key={compId} className="flex items-center gap-1">
                  {idx > 0 ? <span className="text-zinc-400 dark:text-zinc-600">/</span> : null}
                  <button
                    type="button"
                    aria-current={isCurrent ? "location" : undefined}
                    onClick={() => handleOpenComp(compId)}
                    className={`cursor-pointer rounded-md px-2 py-0.5 text-xs font-medium transition-colors ${
                      isCurrent
                        ? "bg-zinc-100 text-zinc-950 dark:bg-zinc-800/90 dark:text-zinc-100"
                        : "text-zinc-500 hover:bg-zinc-100/70 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-200"
                    }`}
                  >
                    {comp.name}
                  </button>
                </div>
              );
            })}
          </nav>
        </div>

        {/* Center: Primary Workspace Mode Switch */}
        <div
          role="tablist"
          aria-label="Motion Studio view"
          className="inline-flex rounded-lg border border-zinc-200/80 bg-zinc-100/80 p-0.5 dark:border-zinc-800/80 dark:bg-zinc-900/90"
        >
          <button
            type="button"
            role="tab"
            aria-selected={panelView === "editor"}
            onClick={() => setPanelView("editor")}
            className={`cursor-pointer rounded-md px-3 py-1 text-xs font-medium transition-colors duration-150 ${
              panelView === "editor"
                ? "bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
            }`}
          >
            Editor
          </button>
          <button
            type="button"
            role="tab"
            data-testid="motion-export-tab"
            aria-selected={panelView === "export"}
            onClick={() => {
              setIsPlaying(false);
              setPanelView("export");
            }}
            className={`cursor-pointer rounded-md px-3 py-1 text-xs font-medium transition-colors duration-150 ${
              panelView === "export"
                ? "bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
            }`}
          >
            Export Component
          </button>
        </div>

        {/* Right: History, Templates, Save, Utilities */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-0.5" role="group" aria-label="History">
            <button
              type="button"
              aria-label="Undo"
              title="Undo (Ctrl/Cmd+Z)"
              disabled={history.past.length === 0}
              onClick={() => setHistory((h) => undoMotion(h))}
              className={ghostBtnCls}
            >
              <UndoIcon />
            </button>
            <button
              type="button"
              aria-label="Redo"
              title="Redo (Ctrl/Cmd+Shift+Z)"
              disabled={history.future.length === 0}
              onClick={() => setHistory((h) => redoMotion(h))}
              className={ghostBtnCls}
            >
              <RedoIcon />
            </button>
          </div>

          <div
            className="inline-flex items-center gap-0.5 rounded-lg bg-zinc-100/80 p-0.5 dark:bg-zinc-900/90"
            role="group"
            aria-label="Starter templates"
          >
            <button
              type="button"
              onClick={() => {
                void loadProjectIntoEditor(createBlankMotionProject(), "Created new blank project", false);
              }}
              className={templatePillBtnCls}
            >
              New Blank
            </button>
            <button
              type="button"
              onClick={() => {
                void loadProjectIntoEditor(createBadgeBurstExampleProject(), "Loaded Badge to Burst example", false);
              }}
              className={templatePillBtnCls}
            >
              Badge Example
            </button>
            <button
              type="button"
              onClick={() => {
                void loadProjectIntoEditor(createHoverCardExampleProject(), "Loaded Hover Cards example", false);
              }}
              className={templatePillBtnCls}
            >
              Hover Cards
            </button>
          </div>

          <span className="h-4 w-px bg-zinc-200 dark:bg-zinc-800" aria-hidden="true" />

          <div className="flex items-center gap-1.5">
            <span
              data-testid="autosave-status"
              aria-live="polite"
              className={`font-mono text-[11px] ${
                autosave.status.kind === "error"
                  ? "text-rose-600 dark:text-rose-400"
                  : autosave.status.kind === "saving"
                    ? "text-amber-600 dark:text-amber-400"
                    : autosave.status.kind === "saved"
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-zinc-400 dark:text-zinc-500"
              }`}
            >
              {autosave.status.kind === "saving"
                ? "Saving…"
                : autosave.status.kind === "saved"
                  ? "Saved"
                  : autosave.status.kind === "error"
                    ? "Save error"
                    : ""}
            </span>
            <button
              type="button"
              onClick={handleSaveProject}
              className="cursor-pointer rounded-md bg-pink-600 px-2.5 py-1 text-xs font-medium text-white shadow-xs transition-colors duration-150 hover:bg-pink-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:bg-pink-500 dark:text-zinc-950 dark:hover:bg-pink-400"
            >
              Save Project
            </button>

            <div className="relative">
              <button
                type="button"
                aria-expanded={projectsMenuOpen}
                onClick={() => {
                  void refreshSavedProjects();
                  setProjectsMenuOpen((o) => !o);
                }}
                className={ghostBtnCls}
              >
                Saved ({savedProjects.length})
              </button>

              {projectsMenuOpen ? (
                <div
                  role="dialog"
                  aria-label="Saved motion projects"
                  className="absolute right-0 z-40 mt-1.5 w-72 rounded-lg border border-zinc-200 bg-white p-2 shadow-lg dark:border-zinc-800 dark:bg-zinc-900"
                >
                  <div className="mb-1.5 flex items-center justify-between px-1">
                    <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Saved in Browser
                    </span>
                    <button
                      type="button"
                      onClick={() => setProjectsMenuOpen(false)}
                      className="cursor-pointer text-[11px] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                    >
                      Close
                    </button>
                  </div>
                  {savedProjects.length === 0 ? (
                    <p className="px-1 py-3 text-xs text-zinc-500 dark:text-zinc-400">
                      No saved projects yet. Click Save Project to store it in IndexedDB.
                    </p>
                  ) : (
                    <ul className="max-h-56 space-y-1 overflow-y-auto">
                      {savedProjects.map((item) => (
                        <li
                          key={item.id}
                          className="flex items-center justify-between gap-1.5 rounded-md border border-zinc-200/70 bg-zinc-50/70 px-2 py-1.5 dark:border-zinc-800 dark:bg-zinc-950/60"
                        >
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await loadMotionProject(item.id);
                              if (res.ok) {
                                await loadProjectIntoEditor(res.value, `Opened "${res.value.name}"`, true);
                              } else {
                                setErrorMessage(res.message);
                              }
                            }}
                            className="min-w-0 flex-1 cursor-pointer text-left"
                          >
                            <div className="truncate text-xs font-medium text-zinc-900 dark:text-zinc-100">
                              {item.name}
                            </div>
                            <div className="font-mono text-[10px] text-zinc-500">
                              {item.compositionCount} comp · {item.layerCount} layers
                            </div>
                          </button>
                          <button
                            type="button"
                            aria-label={`Duplicate ${item.name}`}
                            onClick={async () => {
                              const res = await duplicateMotionProject(item.id);
                              if (res.ok) {
                                await refreshSavedProjects();
                                announce(`Duplicated "${item.name}"`);
                              }
                            }}
                            className="cursor-pointer rounded border border-zinc-200 px-1.5 py-0.5 text-[10px] text-zinc-600 hover:text-zinc-950 dark:border-zinc-700 dark:text-zinc-300"
                          >
                            Copy
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${item.name}`}
                            onClick={async () => {
                              autosave.markDeleted(item.id);
                              const res = await deleteMotionProject(item.id);
                              if (res.ok) {
                                await refreshSavedProjects();
                                announce(`Deleted "${item.name}"`);
                              }
                            }}
                            className="cursor-pointer rounded border border-zinc-200 px-1.5 py-0.5 text-[10px] text-rose-600 hover:border-rose-400 dark:border-zinc-700 dark:text-rose-400"
                          >
                            Del
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : null}
            </div>
          </div>

          <span className="h-4 w-px bg-zinc-200 dark:bg-zinc-800" aria-hidden="true" />

          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => {
                downloadMotionProjectJson(project);
                announce(`Exported "${project.name}" JSON`);
              }}
              className={ghostBtnCls}
            >
              Export JSON
            </button>
            <button
              type="button"
              onClick={() => jsonImportRef.current?.click()}
              className={ghostBtnCls}
            >
              Import JSON
            </button>

            <div className="relative">
              <button
                type="button"
                aria-expanded={shortcutsOpen}
                title="Keyboard shortcuts (?)"
                onClick={() => setShortcutsOpen((o) => !o)}
                className={ghostBtnCls}
              >
                Shortcuts
              </button>
              {shortcutsOpen ? (
                <div
                  role="dialog"
                  aria-label="Keyboard shortcuts"
                  className="absolute right-0 z-40 mt-1.5 w-72 rounded-lg border border-zinc-200 bg-white p-2.5 shadow-lg dark:border-zinc-800 dark:bg-zinc-900"
                >
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      Keyboard Shortcuts
                    </span>
                    <button
                      type="button"
                      onClick={() => setShortcutsOpen(false)}
                      className="cursor-pointer text-[11px] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                    >
                      Close
                    </button>
                  </div>
                  <dl className="space-y-1 text-[11px]">
                    {SHORTCUT_ITEMS.map((item) => (
                      <div key={item.keys} className="flex items-center justify-between gap-2">
                        <dt className="text-zinc-600 dark:text-zinc-400">{item.label}</dt>
                        <dd className="shrink-0 rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 font-mono text-[10px] text-zinc-800 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200">
                          {item.keys}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </header>

      {errorMessage ? (
        <div
          role="alert"
          className="flex items-center justify-between border-b border-rose-300 bg-rose-50 px-3 py-1.5 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200"
        >
          <span>{errorMessage}</span>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="cursor-pointer font-medium underline"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      <div aria-live="polite" className="sr-only">
        {statusMessage}
      </div>

      {panelView === "export" ? (
        <Suspense
          fallback={
            <p role="status" className="p-4 text-xs text-zinc-500 dark:text-zinc-400">
              Loading component exporter…
            </p>
          }
        >
          <MotionExportPanel
            project={project}
            initialCompId={activeComp.id}
            format={exportFormat}
            onFormatChange={setExportFormat}
            onStatus={announce}
          />
        </Suspense>
      ) : (
        <>
      {/* Upper Workspace: Canvas Stage + Contextual Inspector */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <MotionCanvas
          composition={activeComp}
          frame={sampledFrame}
          selectedLayerIds={selectedLayerIds}
          tool={tool}
          spacePanActive={spacePanActive}
          fitSignal={fitSignal}
          editingPathLayerId={editingPathLayerId}
          onSelectTool={setTool}
          onSelectLayers={setSelectedLayerIds}
          onCommitShape={handleCommitShape}
          onAddText={handleAddText}
          onRequestImageImport={() => {
            replaceImageLayerIdRef.current = null;
            imageImportRef.current?.click();
          }}
          onCommitPenPath={handleCommitPenPath}
          onToggleEditPath={setEditingPathLayerId}
          onOpenComp={handleOpenComp}
          onSpacePanEngaged={() => {
            spaceUsedForPanRef.current = true;
          }}
          onPreviewLayerProps={handlePreviewLayerProps}
          onCommitGesture={() => setHistory((h) => commitGesture(h))}
          onPreviewCompSize={(width, height) =>
            setHistory((h) =>
              previewGesture(
                h,
                updateComposition(getActiveProject(h), activeComp.id, { width, height }),
              ),
            )
          }
        />

        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize inspector and easing sidebar"
          aria-valuemin={260}
          aria-valuemax={540}
          aria-valuenow={layout.rightPanelWidth}
          tabIndex={0}
          data-testid="resize-right-panel"
          title="Drag to resize sidebar (double-click to reset)"
          onPointerDown={startRightPanelResize}
          onDoubleClick={() =>
            setLayout((prev) => ({ ...prev, rightPanelWidth: DEFAULT_LAYOUT.rightPanelWidth }))
          }
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") {
              e.preventDefault();
              setLayout((prev) => ({
                ...prev,
                rightPanelWidth: Math.min(540, prev.rightPanelWidth + 16),
              }));
            } else if (e.key === "ArrowRight") {
              e.preventDefault();
              setLayout((prev) => ({
                ...prev,
                rightPanelWidth: Math.max(260, prev.rightPanelWidth - 16),
              }));
            }
          }}
          className="group relative z-20 hidden w-2 shrink-0 cursor-col-resize touch-none select-none items-center justify-center bg-zinc-200/40 transition-colors hover:bg-pink-500/25 focus-visible:bg-pink-500/35 focus-visible:outline-none lg:flex dark:bg-zinc-800/40"
        >
          <span className="h-8 w-0.5 rounded-full bg-zinc-400/60 transition-colors group-hover:bg-pink-500 dark:bg-zinc-600/70" />
        </div>

        <div
          style={{ ["--right-panel-w" as string]: `${layout.rightPanelWidth}px` }}
          className="w-full shrink-0 lg:w-[var(--right-panel-w)]"
        >
          <MotionInspector
            composition={activeComp}
            availablePrecomps={availablePrecomps}
            selectedLayerIds={selectedLayerIds}
            primarySampled={primarySampled}
            playheadMs={playheadMs}
            editingPathLayerId={editingPathLayerId}
            onUpdateComp={(patch) =>
              setHistory((h) =>
                commitDiscrete(
                  h,
                  updateComposition(getActiveProject(h), activeComp.id, patch),
                ),
              )
            }
            onAddCompInstance={handleAddCompInstance}
            onUpdateLayerMeta={(layerId, updater) =>
              setHistory((h) =>
                commitDiscrete(h, updateLayer(getActiveProject(h), activeComp.id, layerId, updater)),
              )
            }
            onEditProperty={handleEditProperty}
            onToggleKeyframe={handleToggleKeyframe}
            onToggleKeyframeProps={handleToggleKeyframeProps}
            onSetCompSpeed={(layerId: string, speed: MotionSpeed) =>
              setHistory((h) =>
                commitDiscrete(h, setCompLayerSpeed(getActiveProject(h), activeComp.id, layerId, speed)),
              )
            }
            onOpenComp={handleOpenComp}
            onPrecomposeSelected={handlePrecomposeSelected}
            onDuplicateSelected={handleDuplicateSelected}
            onDeleteSelected={handleDeleteSelected}
            onReorderLayer={handleReorderLayer}
            onToggleEditPath={setEditingPathLayerId}
            onReplaceImage={(layerId) => {
              replaceImageLayerIdRef.current = layerId;
              imageImportRef.current?.click();
            }}
          />
        </div>
      </div>

      {/* Horizontal Splitter: Resize Timeline & Easing Dock Height */}
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize timeline dock height"
        aria-valuemin={180}
        aria-valuemax={540}
        aria-valuenow={layout.timelineHeight}
        tabIndex={0}
        data-testid="resize-timeline-height"
        title="Drag to resize timeline height (double-click to reset)"
        onPointerDown={startTimelineHeightResize}
        onDoubleClick={() =>
          setLayout((prev) => ({ ...prev, timelineHeight: DEFAULT_LAYOUT.timelineHeight }))
        }
        onKeyDown={(e) => {
          if (e.key === "ArrowUp") {
            e.preventDefault();
            setLayout((prev) => ({
              ...prev,
              timelineHeight: Math.min(540, prev.timelineHeight + 16),
            }));
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            setLayout((prev) => ({
              ...prev,
              timelineHeight: Math.max(180, prev.timelineHeight - 16),
            }));
          }
        }}
        className="group relative z-20 hidden h-2 shrink-0 cursor-row-resize touch-none select-none items-center justify-center border-t border-zinc-200 bg-zinc-100/80 transition-colors hover:bg-pink-500/25 focus-visible:bg-pink-500/35 focus-visible:outline-none lg:flex dark:border-zinc-800 dark:bg-zinc-900/80"
      >
        <span className="h-0.5 w-10 rounded-full bg-zinc-400/60 transition-colors group-hover:bg-pink-500 dark:bg-zinc-600/70" />
      </div>

      {/* Lower Workspace: Timeline + Side-by-Side Easing Curve Dock */}
      <div
        style={{ ["--timeline-h" as string]: `${layout.timelineHeight}px` }}
        className="flex min-h-[180px] shrink-0 flex-col border-t border-zinc-200 lg:h-[var(--timeline-h)] lg:flex-row lg:border-t-0 dark:border-zinc-800"
      >
        <MotionTimeline
          composition={activeComp}
          compositions={project.compositions}
          playheadMs={playheadMs}
          isPlaying={isPlaying}
          loop={loop}
          timeUnit={timeUnit}
          selectedLayerIds={selectedLayerIds}
          expandedLayerIds={expandedLayerIds}
          selectedSpans={selectedSpans}
          activeTrackTarget={activeTrackTarget}
          layersColumnWidth={layout.layersColumnWidth}
          onResizeLayersColumn={(width) =>
            setLayout((prev) => ({ ...prev, layersColumnWidth: width }))
          }
          isNestedComp={validBreadcrumbs.length > 1}
          rootCompName={project.compositions[project.rootCompositionId]?.name}
          onBackToMainComp={() => handleOpenComp(project.rootCompositionId)}
          onSeek={(ms) => {
            setIsPlaying(false);
            setPlayheadMs(ms);
          }}
          onTogglePlay={() => setIsPlaying((p) => !p)}
          onToggleLoop={() => setLoop((l) => !l)}
          onChangeTimeUnit={setTimeUnit}
          onSelectLayers={setSelectedLayerIds}
          onToggleExpandLayer={(id) =>
            setExpandedLayerIds((prev) =>
              prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
            )
          }
          onReorderLayer={handleReorderLayer}
          onReorderLayerTo={handleReorderLayerTo}
          onOpenComp={handleOpenComp}
          onPreviewMoveBar={(layerId, nextStartMs) =>
            setHistory((h) =>
              previewGesture(h, moveLayerBar(getActiveProject(h), activeComp.id, layerId, nextStartMs)),
            )
          }
          onPreviewTrimLeft={(layerId, nextStartMs) =>
            setHistory((h) =>
              previewGesture(h, trimLayerLeft(getActiveProject(h), activeComp.id, layerId, nextStartMs)),
            )
          }
          onPreviewTrimRight={(layerId, nextEndMs) =>
            setHistory((h) =>
              previewGesture(h, trimLayerRight(getActiveProject(h), activeComp.id, layerId, nextEndMs)),
            )
          }
          onToggleKeyframe={handleToggleKeyframe}
          onToggleKeyframeProps={handleToggleKeyframeProps}
          onInsertKeyframeAtTime={handleInsertKeyframeAtTime}
          onInsertKeyframePropsAtTime={handleInsertKeyframePropsAtTime}
          onSelectTrackTarget={setActiveTrackTarget}
          onPreviewMoveKeyframe={(layerId, prop, keyframeId, nextSourceMs) =>
            setHistory((h) =>
              previewGesture(
                h,
                moveKeyframe(getActiveProject(h), activeComp.id, layerId, prop, keyframeId, nextSourceMs),
              ),
            )
          }
          onPreviewMoveKeyframeGroup={(layerId, members, nextSourceMs) =>
            setHistory((h) => {
              let next = getActiveProject(h);
              for (const m of members) {
                next = moveKeyframe(next, activeComp.id, layerId, m.prop, m.keyframeId, nextSourceMs);
              }
              return previewGesture(h, next);
            })
          }
          onDeleteKeyframe={(layerId, prop, keyframeId) =>
            setHistory((h) =>
              commitDiscrete(
                h,
                removeKeyframe(getActiveProject(h), activeComp.id, layerId, prop, keyframeId),
              ),
            )
          }
          onDeleteKeyframeGroup={(layerId, members) =>
            setHistory((h) => {
              let next = getActiveProject(h);
              for (const m of members) {
                next = removeKeyframe(next, activeComp.id, layerId, m.prop, m.keyframeId);
              }
              return commitDiscrete(h, next);
            })
          }
          onSelectSpans={setSelectedSpans}
          onCommitGesture={() => setHistory((h) => commitGesture(h))}
        />

        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize span easing panel"
          aria-valuemin={260}
          aria-valuemax={540}
          aria-valuenow={layout.rightPanelWidth}
          onPointerDown={startRightPanelResize}
          onDoubleClick={() =>
            setLayout((prev) => ({ ...prev, rightPanelWidth: DEFAULT_LAYOUT.rightPanelWidth }))
          }
          title="Drag to resize sidebar (double-click to reset)"
          className="group relative z-20 hidden w-2 shrink-0 cursor-col-resize touch-none select-none items-center justify-center bg-zinc-200/40 transition-colors hover:bg-pink-500/25 lg:flex dark:bg-zinc-800/40"
        >
          <span className="h-8 w-0.5 rounded-full bg-zinc-400/60 transition-colors group-hover:bg-pink-500 dark:bg-zinc-600/70" />
        </div>

        <div
          style={{ ["--right-panel-w" as string]: `${layout.rightPanelWidth}px` }}
          className="w-full shrink-0 lg:w-[var(--right-panel-w)]"
        >
          <MotionEasingDock
            span={activeSpanInfo}
            selectedCount={resolvedSelectedSpans.length}
            isMixed={isMixedCurve}
            timeUnit={timeUnit}
            onChangeCurve={handleCurvePreview}
            onCommitCurve={handleCurveCommit}
          />
        </div>
      </div>
        </>
      )}
    </main>
  );
}
