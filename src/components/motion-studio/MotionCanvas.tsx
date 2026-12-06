import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  cloneMotionPath,
  pathToSvgD,
  type MotionComposition,
  type MotionMatrix2D,
  type MotionPath,
  type MotionPathPoint,
  type MotionPropertyKey,
  type MotionVec2,
  type SampledCompositionFrame,
  type SampledMotionLayer,
} from "./motionDocument";
import {
  EllipseIcon,
  HandIcon,
  ImageIcon,
  PenIcon,
  RectIcon,
  SelectIcon,
  TextIcon,
} from "./motionIcons";
import {
  clampZoom,
  fitViewportToComp,
  round2,
  screenToWorld,
  type ViewportState,
} from "./motionViewport";

export type CanvasTool = "select" | "hand" | "rect" | "ellipse" | "pen";

export interface DrawnShapeRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface MotionCanvasProps {
  composition: MotionComposition;
  frame: SampledCompositionFrame;
  selectedLayerIds: string[];
  tool: CanvasTool;
  spacePanActive: boolean;
  fitSignal: number;
  editingPathLayerId: string | null;
  onSelectTool: (tool: CanvasTool) => void;
  onSelectLayers: (ids: string[]) => void;
  onCommitShape: (kind: "rect" | "ellipse", rect: DrawnShapeRect) => void;
  onAddText: () => void;
  onRequestImageImport: () => void;
  onCommitPenPath: (path: MotionPath) => void;
  onToggleEditPath: (layerId: string | null) => void;
  onOpenComp: (compId: string) => void;
  onSpacePanEngaged: () => void;
  onPreviewLayerProps: (
    layerId: string,
    updates: Partial<Record<MotionPropertyKey, number | string | MotionPath>>,
  ) => void;
  onCommitGesture: () => void;
  onPreviewCompSize: (width: number, height: number) => void;
}

interface ShapeDrawDraft {
  kind: "rect" | "ellipse";
  originX: number;
  originY: number;
  currentX: number;
  currentY: number;
  constrain: boolean;
}

interface KeyboardShapeDraft {
  kind: "rect" | "ellipse";
  x: number;
  y: number;
  width: number;
  height: number;
}

function resolveShapeDraftRect(draft: ShapeDrawDraft): DrawnShapeRect {
  const rawDx = draft.currentX - draft.originX;
  const rawDy = draft.currentY - draft.originY;
  let dx = rawDx;
  let dy = rawDy;
  if (draft.constrain) {
    const size = Math.max(Math.abs(rawDx), Math.abs(rawDy));
    dx = (rawDx < 0 ? -1 : 1) * size;
    dy = (rawDy < 0 ? -1 : 1) * size;
  }
  const x = Math.min(draft.originX, draft.originX + dx);
  const y = Math.min(draft.originY, draft.originY + dy);
  return {
    x: round2(x),
    y: round2(y),
    width: round2(Math.abs(dx)),
    height: round2(Math.abs(dy)),
  };
}

type DragMode =
  | { kind: "pan"; startClientX: number; startClientY: number; startPanX: number; startPanY: number }
  | {
      kind: "move";
      layerId: string;
      startWorldX: number;
      startWorldY: number;
      origX: number;
      origY: number;
    }
  | {
      kind: "scale";
      layerId: string;
      corner: "nw" | "ne" | "se" | "sw";
      startDistX: number;
      startDistY: number;
      origScaleX: number;
      origScaleY: number;
      pivotWorld: MotionVec2;
      rotationRad: number;
    }
  | {
      kind: "rotate";
      layerId: string;
      pivotWorld: MotionVec2;
      startAngle: number;
      origRotation: number;
    }
  | {
      kind: "pivot";
      layerId: string;
      invMatrix: MotionMatrix2D;
    }
  | {
      kind: "path-point";
      layerId: string;
      pointIndex: number;
      part: "anchor" | "inHandle" | "outHandle";
      invMatrix: MotionMatrix2D;
      startPath: MotionPath;
      startLocal: MotionVec2;
    }
  | {
      kind: "resize-comp";
      edge: "e" | "s" | "se";
      startWorldX: number;
      startWorldY: number;
      origW: number;
      origH: number;
    }
  | {
      kind: "pen-handle";
      pointIndex: number;
    }
  | {
      kind: "draw-shape";
      shapeKind: "rect" | "ellipse";
      startClientX: number;
      startClientY: number;
    };

function invertMatrix(m: MotionMatrix2D): MotionMatrix2D {
  const det = m.a * m.d - m.b * m.c;
  if (Math.abs(det) < 1e-8) {
    return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  }
  const invDet = 1 / det;
  return {
    a: m.d * invDet,
    b: -m.b * invDet,
    c: -m.c * invDet,
    d: m.a * invDet,
    e: (m.c * m.f - m.d * m.e) * invDet,
    f: (m.b * m.e - m.a * m.f) * invDet,
  };
}

function applyMatrix(m: MotionMatrix2D, p: MotionVec2): MotionVec2 {
  return {
    x: m.a * p.x + m.c * p.y + m.e,
    y: m.b * p.x + m.d * p.y + m.f,
  };
}

function renderSampledLayer(
  sampled: SampledMotionLayer,
  clipPrefix: string,
  interactive: boolean,
  selectedSet: Set<string>,
  onLayerPointerDown?: (e: ReactPointerEvent<SVGGElement>, sampled: SampledMotionLayer) => void,
  onLayerDoubleClick?: (sampled: SampledMotionLayer) => void,
) {
  if (!sampled.visible) return null;
  const { layer, values } = sampled;
  const isSelected = interactive && selectedSet.has(layer.id);

  let content = null;
  if (layer.kind === "rect" || layer.kind === "ellipse" || layer.kind === "path") {
    content = (
      <path
        d={sampled.svgPathD ?? ""}
        fill={values.fill}
        stroke={values.stroke === "transparent" ? "none" : values.stroke}
        strokeWidth={values.strokeWidth}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    );
  } else if (layer.kind === "text") {
    const anchor =
      layer.textAlign === "center" ? "middle" : layer.textAlign === "right" ? "end" : "start";
    const lines = layer.text.split("\n");
    const lineStep = layer.fontSize * layer.lineHeight;
    const startY = -((lines.length - 1) * lineStep) / 2;
    content = (
      <text
        x={0}
        y={startY}
        textAnchor={anchor}
        dominantBaseline="central"
        fill={values.fill}
        stroke={values.stroke !== "transparent" && values.strokeWidth > 0 ? values.stroke : "none"}
        strokeWidth={values.strokeWidth}
        fontFamily={layer.fontFamily}
        fontSize={layer.fontSize}
        fontWeight={layer.fontWeight}
        letterSpacing={layer.letterSpacing}
        style={{ userSelect: "none" }}
      >
        {lines.map((line, idx) => (
          <tspan key={idx} x={0} dy={idx === 0 ? 0 : lineStep}>
            {line || " "}
          </tspan>
        ))}
      </text>
    );
  } else if (layer.kind === "image") {
    content = (
      <image
        href={layer.src}
        x={0}
        y={0}
        width={layer.width}
        height={layer.height}
        preserveAspectRatio="none"
      />
    );
  } else if (layer.kind === "comp" && sampled.childFrame) {
    const clipId = `${clipPrefix}-clip-${layer.id}`;
    const child = sampled.childFrame;
    content = (
      <g>
        <defs>
          <clipPath id={clipId}>
            <rect x={0} y={0} width={child.width} height={child.height} />
          </clipPath>
        </defs>
        <rect
          x={0}
          y={0}
          width={child.width}
          height={child.height}
          fill="transparent"
          stroke={isSelected ? "#0ea5e9" : "rgba(14, 165, 233, 0.35)"}
          strokeWidth={isSelected ? 2 : 1}
          strokeDasharray="6 4"
        />
        <g clipPath={`url(#${clipId})`}>
          {[...child.layers]
            .reverse()
            .map((childLayer) =>
              renderSampledLayer(childLayer, `${clipPrefix}-${layer.id}`, false, selectedSet),
            )}
        </g>
      </g>
    );
  }

  return (
    <g
      key={layer.id}
      data-layer-id={interactive ? layer.id : undefined}
      data-layer-kind={layer.kind}
      data-layer-name={layer.name}
      transform={sampled.svgTransform}
      opacity={values.opacity}
      className={interactive ? "cursor-pointer" : undefined}
      onPointerDown={interactive && onLayerPointerDown ? (e) => onLayerPointerDown(e, sampled) : undefined}
      onDoubleClick={interactive && onLayerDoubleClick ? () => onLayerDoubleClick(sampled) : undefined}
    >
      {content}
    </g>
  );
}

export function MotionCanvas({
  composition,
  frame,
  selectedLayerIds,
  tool,
  spacePanActive,
  fitSignal,
  editingPathLayerId,
  onSelectTool,
  onSelectLayers,
  onCommitShape,
  onAddText,
  onRequestImageImport,
  onCommitPenPath,
  onToggleEditPath,
  onOpenComp,
  onSpacePanEngaged,
  onPreviewLayerProps,
  onCommitGesture,
  onPreviewCompSize,
}: MotionCanvasProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState<ViewportState>({ panX: 48, panY: 36, zoom: 0.72 });
  const [isPanning, setIsPanning] = useState(false);
  const [stageFocused, setStageFocused] = useState(false);
  const [penPoints, setPenPoints] = useState<MotionPathPoint[]>([]);
  const [shapeDraft, setShapeDraft] = useState<ShapeDrawDraft | null>(null);
  const [kbShapeDraft, setKbShapeDraft] = useState<KeyboardShapeDraft | null>(null);
  const dragRef = useRef<DragMode | null>(null);
  const shapeDraftRef = useRef<ShapeDrawDraft | null>(null);
  shapeDraftRef.current = shapeDraft;
  const hasFittedCompRef = useRef<string | null>(null);
  const autoFitRef = useRef(true);
  const pointerFocusRef = useRef(false);

  const selectedSet = useMemo(() => new Set(selectedLayerIds), [selectedLayerIds]);

  const primarySelected = useMemo(() => {
    if (selectedLayerIds.length === 0) return null;
    return frame.layers.find((l) => l.layer.id === selectedLayerIds[0]) ?? null;
  }, [frame.layers, selectedLayerIds]);

  const editingPathSampled = useMemo(() => {
    if (!editingPathLayerId) return null;
    return frame.layers.find((l) => l.layer.id === editingPathLayerId && l.layer.kind === "path") ?? null;
  }, [editingPathLayerId, frame.layers]);

  const fitView = useCallback(() => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    autoFitRef.current = true;
    setViewport(fitViewportToComp(rect.width, rect.height, composition.width, composition.height, 44));
  }, [composition.height, composition.width]);

  const fitViewRef = useRef(fitView);
  fitViewRef.current = fitView;

  // Fit when switching to a different composition (never on deliberate frame resize).
  useEffect(() => {
    if (hasFittedCompRef.current !== composition.id) {
      hasFittedCompRef.current = composition.id;
      autoFitRef.current = true;
      const raf = requestAnimationFrame(() => fitViewRef.current());
      return () => cancelAnimationFrame(raf);
    }
  }, [composition.id]);

  // Automatically re-scale the preview when the canvas stage container resizes (e.g. split-pane drag or window resize).
  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let lastW = Math.round(el.getBoundingClientRect().width);
    let lastH = Math.round(el.getBoundingClientRect().height);
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (!box) return;
      const w = Math.round(box.width);
      const h = Math.round(box.height);
      if (w < 1 || h < 1 || (w === lastW && h === lastH)) return;
      lastW = w;
      lastH = h;
      if (autoFitRef.current) {
        fitViewRef.current();
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Explicit keyboard/external Fit request.
  useEffect(() => {
    if (fitSignal > 0) {
      fitViewRef.current();
    }
  }, [fitSignal]);

  // Keep keyboard placement draft synchronized with active shape tool.
  useEffect(() => {
    if (tool === "rect" || tool === "ellipse") {
      const w = tool === "rect" ? 180 : 140;
      const h = tool === "rect" ? 120 : 140;
      setKbShapeDraft({
        kind: tool,
        x: round2(composition.width / 2 - w / 2),
        y: round2(composition.height / 2 - h / 2),
        width: w,
        height: h,
      });
    } else {
      setKbShapeDraft(null);
      setShapeDraft(null);
    }
    if (tool !== "pen") {
      setPenPoints([]);
    }
  }, [composition.height, composition.width, tool]);

  // Pen & shape draw Escape/Enter handling (only when not typing in an input).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        (e.target instanceof HTMLElement && e.target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "Escape") {
        if (dragRef.current?.kind === "draw-shape" || shapeDraftRef.current) {
          dragRef.current = null;
          setShapeDraft(null);
          return;
        }
        if (tool === "pen" && penPoints.length > 0) {
          setPenPoints([]);
          onSelectTool("select");
          return;
        }
      }
      if (tool === "pen" && e.key === "Enter" && penPoints.length >= 2) {
        e.preventDefault();
        onCommitPenPath({ points: penPoints, closed: false });
        setPenPoints([]);
        onSelectTool("select");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onCommitPenPath, onSelectTool, penPoints, tool]);

  const getWorldPoint = useCallback(
    (clientX: number, clientY: number) => {
      const rect = stageRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return screenToWorld(clientX, clientY, rect, viewport);
    },
    [viewport],
  );

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.altKey) {
        const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        if (Math.abs(delta) < 1) return;
        e.preventDefault();
        autoFitRef.current = false;
        setViewport((prev) => ({
          ...prev,
          panX: prev.panX - delta,
        }));
        return;
      }
      if (e.shiftKey && !e.ctrlKey && !e.metaKey) {
        const delta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
        if (Math.abs(delta) < 1) return;
        e.preventDefault();
        autoFitRef.current = false;
        setViewport((prev) => ({
          ...prev,
          panY: prev.panY - delta,
        }));
        return;
      }
      if (!e.ctrlKey && !e.metaKey && Math.abs(e.deltaY) < 4) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      autoFitRef.current = false;
      setViewport((prev) => {
        const nextZoom = clampZoom(prev.zoom * factor);
        const cx = e.clientX - rect.left;
        const cy = e.clientY - rect.top;
        const worldX = (cx - prev.panX) / prev.zoom;
        const worldY = (cy - prev.panY) / prev.zoom;
        return {
          zoom: nextZoom,
          panX: cx - worldX * nextZoom,
          panY: cy - worldY * nextZoom,
        };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const isPanMode = spacePanActive || tool === "hand";

  const handleStageKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (tool !== "rect" && tool !== "ellipse") return;
    if (!kbShapeDraft) return;
    const step = 20;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      e.stopPropagation();
      setStageFocused(true);
      setKbShapeDraft((prev) => {
        if (!prev) return prev;
        if (e.shiftKey) {
          const dw = e.key === "ArrowRight" ? step : e.key === "ArrowLeft" ? -step : 0;
          const dh = e.key === "ArrowDown" ? step : e.key === "ArrowUp" ? -step : 0;
          return {
            ...prev,
            width: Math.max(20, round2(prev.width + dw)),
            height: Math.max(20, round2(prev.height + dh)),
          };
        }
        const dx = e.key === "ArrowRight" ? step : e.key === "ArrowLeft" ? -step : 0;
        const dy = e.key === "ArrowDown" ? step : e.key === "ArrowUp" ? -step : 0;
        return {
          ...prev,
          x: round2(prev.x + dx),
          y: round2(prev.y + dy),
        };
      });
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      onCommitShape(kbShapeDraft.kind, {
        x: kbShapeDraft.x,
        y: kbShapeDraft.y,
        width: kbShapeDraft.width,
        height: kbShapeDraft.height,
      });
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setShapeDraft(null);
      onSelectTool("select");
    }
  };

  const handleStagePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    stageRef.current?.focus({ preventScroll: true });

    if (e.button === 1 || (e.button === 0 && isPanMode)) {
      e.preventDefault();
      if (spacePanActive) {
        onSpacePanEngaged();
      }
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsPanning(true);
      dragRef.current = {
        kind: "pan",
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPanX: viewport.panX,
        startPanY: viewport.panY,
      };
      return;
    }

    if (e.button !== 0) return;

    if (tool === "rect" || tool === "ellipse") {
      e.preventDefault();
      const world = getWorldPoint(e.clientX, e.clientY);
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = {
        kind: "draw-shape",
        shapeKind: tool,
        startClientX: e.clientX,
        startClientY: e.clientY,
      };
      setShapeDraft({
        kind: tool,
        originX: round2(world.x),
        originY: round2(world.y),
        currentX: round2(world.x),
        currentY: round2(world.y),
        constrain: e.shiftKey,
      });
      return;
    }

    if (tool === "pen") {
      e.preventDefault();
      const world = getWorldPoint(e.clientX, e.clientY);
      // Close path if clicking near first point when >= 3 points exist.
      if (penPoints.length >= 3) {
        const first = penPoints[0];
        const dist = Math.hypot(world.x - first.x, world.y - first.y);
        if (dist <= 14 / viewport.zoom) {
          onCommitPenPath({ points: penPoints, closed: true });
          setPenPoints([]);
          onSelectTool("select");
          return;
        }
      }

      const nextPoint: MotionPathPoint = {
        id: `pt_${penPoints.length}`,
        x: round2(world.x),
        y: round2(world.y),
      };
      const nextIndex = penPoints.length;
      setPenPoints((prev) => [...prev, nextPoint]);
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = { kind: "pen-handle", pointIndex: nextIndex };
      return;
    }

    // Clicked empty background -> clear selection.
    if (e.target === e.currentTarget || (e.target as Element).getAttribute("data-canvas-bg") === "true") {
      onSelectLayers([]);
      onToggleEditPath(null);
    }
  };

  const handleLayerPointerDown = (e: ReactPointerEvent<SVGGElement>, sampled: SampledMotionLayer) => {
    if (tool !== "select" || spacePanActive || e.button !== 0) return;
    e.stopPropagation();
    stageRef.current?.focus({ preventScroll: true });

    const id = sampled.layer.id;
    if (e.shiftKey) {
      const next = selectedSet.has(id)
        ? selectedLayerIds.filter((item) => item !== id)
        : [id, ...selectedLayerIds];
      onSelectLayers(next);
      return;
    }

    if (!selectedSet.has(id)) {
      onSelectLayers([id]);
    }
    if (editingPathLayerId && editingPathLayerId !== id) {
      onToggleEditPath(null);
    }

    const world = getWorldPoint(e.clientX, e.clientY);
    stageRef.current?.setPointerCapture(e.pointerId);
    dragRef.current = {
      kind: "move",
      layerId: id,
      startWorldX: world.x,
      startWorldY: world.y,
      origX: sampled.values.x,
      origY: sampled.values.y,
    };
  };

  const handleLayerDoubleClick = (sampled: SampledMotionLayer) => {
    if (sampled.layer.kind === "comp") {
      onOpenComp(sampled.layer.compositionId);
    } else if (sampled.layer.kind === "path") {
      onSelectLayers([sampled.layer.id]);
      onToggleEditPath(editingPathLayerId === sampled.layer.id ? null : sampled.layer.id);
    }
  };

  const handleStagePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;

    if (drag.kind === "pan") {
      autoFitRef.current = false;
      setViewport((prev) => ({
        ...prev,
        panX: drag.startPanX + (e.clientX - drag.startClientX),
        panY: drag.startPanY + (e.clientY - drag.startClientY),
      }));
      return;
    }

    const world = getWorldPoint(e.clientX, e.clientY);

    if (drag.kind === "draw-shape") {
      setShapeDraft((prev) =>
        prev
          ? {
              ...prev,
              currentX: round2(world.x),
              currentY: round2(world.y),
              constrain: e.shiftKey,
            }
          : prev,
      );
      return;
    }

    if (drag.kind === "pen-handle") {
      setPenPoints((prev) =>
        prev.map((pt, idx) => {
          if (idx !== drag.pointIndex) return pt;
          const dx = world.x - pt.x;
          const dy = world.y - pt.y;
          if (Math.hypot(dx, dy) < 4 / viewport.zoom) return pt;
          return {
            ...pt,
            outHandle: { x: round2(pt.x + dx), y: round2(pt.y + dy) },
            inHandle: { x: round2(pt.x - dx), y: round2(pt.y - dy) },
          };
        }),
      );
      return;
    }

    if (drag.kind === "move") {
      onPreviewLayerProps(drag.layerId, {
        x: round2(drag.origX + (world.x - drag.startWorldX)),
        y: round2(drag.origY + (world.y - drag.startWorldY)),
      });
      return;
    }

    if (drag.kind === "scale") {
      const dx = world.x - drag.pivotWorld.x;
      const dy = world.y - drag.pivotWorld.y;
      const cos = Math.cos(-drag.rotationRad);
      const sin = Math.sin(-drag.rotationRad);
      const localDx = dx * cos - dy * sin;
      const localDy = dx * sin + dy * cos;
      const rawScaleX = Math.abs(drag.startDistX) > 4 ? (localDx / drag.startDistX) * drag.origScaleX : drag.origScaleX;
      const rawScaleY = Math.abs(drag.startDistY) > 4 ? (localDy / drag.startDistY) * drag.origScaleY : drag.origScaleY;
      onPreviewLayerProps(drag.layerId, {
        scaleX: round2(Math.max(0.05, Math.min(10, rawScaleX))),
        scaleY: round2(Math.max(0.05, Math.min(10, rawScaleY))),
      });
      return;
    }

    if (drag.kind === "rotate") {
      const angle = Math.atan2(world.y - drag.pivotWorld.y, world.x - drag.pivotWorld.x);
      const deltaDeg = ((angle - drag.startAngle) * 180) / Math.PI;
      onPreviewLayerProps(drag.layerId, {
        rotation: round2(drag.origRotation + deltaDeg),
      });
      return;
    }

    if (drag.kind === "pivot") {
      const local = applyMatrix(drag.invMatrix, world);
      onPreviewLayerProps(drag.layerId, {
        pivotX: round2(local.x),
        pivotY: round2(local.y),
      });
      return;
    }

    if (drag.kind === "path-point") {
      const local = applyMatrix(drag.invMatrix, world);
      const next = cloneMotionPath(drag.startPath);
      const pt = next.points[drag.pointIndex];
      if (!pt) return;
      if (drag.part === "anchor") {
        const dx = local.x - drag.startLocal.x;
        const dy = local.y - drag.startLocal.y;
        pt.x = round2(pt.x + dx);
        pt.y = round2(pt.y + dy);
        if (pt.inHandle) {
          pt.inHandle.x = round2(pt.inHandle.x + dx);
          pt.inHandle.y = round2(pt.inHandle.y + dy);
        }
        if (pt.outHandle) {
          pt.outHandle.x = round2(pt.outHandle.x + dx);
          pt.outHandle.y = round2(pt.outHandle.y + dy);
        }
      } else if (drag.part === "inHandle") {
        pt.inHandle = { x: round2(local.x), y: round2(local.y) };
      } else if (drag.part === "outHandle") {
        pt.outHandle = { x: round2(local.x), y: round2(local.y) };
      }
      onPreviewLayerProps(drag.layerId, { path: next });
      return;
    }

    if (drag.kind === "resize-comp") {
      const nextW = drag.edge === "s" ? drag.origW : Math.max(120, Math.round(drag.origW + (world.x - drag.startWorldX)));
      const nextH = drag.edge === "e" ? drag.origH : Math.max(120, Math.round(drag.origH + (world.y - drag.startWorldY)));
      onPreviewCompSize(nextW, nextH);
    }
  };

  const handleStagePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    setIsPanning(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (drag.kind === "draw-shape") {
      const draft = shapeDraftRef.current;
      setShapeDraft(null);
      if (draft) {
        const pointerDist = Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY);
        const rect = resolveShapeDraftRect(draft);
        if (pointerDist >= 6 && rect.width >= 4 && rect.height >= 4) {
          onCommitShape(draft.kind, rect);
        }
      }
      return;
    }
    if (drag.kind !== "pan" && drag.kind !== "pen-handle") {
      onCommitGesture();
    }
  };

  const handleStagePointerCancel = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    setIsPanning(false);
    setShapeDraft(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (drag && drag.kind !== "pan" && drag.kind !== "pen-handle" && drag.kind !== "draw-shape") {
      onCommitGesture();
    }
  };

  const startScaleDrag = (
    e: ReactPointerEvent<SVGRectElement>,
    sampled: SampledMotionLayer,
    corner: "nw" | "ne" | "se" | "sw",
  ) => {
    e.stopPropagation();
    const world = getWorldPoint(e.clientX, e.clientY);
    const pivotWorld = { x: sampled.values.x, y: sampled.values.y };
    const rotationRad = (sampled.values.rotation * Math.PI) / 180;
    const dx = world.x - pivotWorld.x;
    const dy = world.y - pivotWorld.y;
    const cos = Math.cos(-rotationRad);
    const sin = Math.sin(-rotationRad);
    stageRef.current?.setPointerCapture(e.pointerId);
    dragRef.current = {
      kind: "scale",
      layerId: sampled.layer.id,
      corner,
      startDistX: dx * cos - dy * sin,
      startDistY: dx * sin + dy * cos,
      origScaleX: sampled.values.scaleX,
      origScaleY: sampled.values.scaleY,
      pivotWorld,
      rotationRad,
    };
  };

  const startRotateDrag = (e: ReactPointerEvent<SVGCircleElement>, sampled: SampledMotionLayer) => {
    e.stopPropagation();
    const world = getWorldPoint(e.clientX, e.clientY);
    const pivotWorld = { x: sampled.values.x, y: sampled.values.y };
    stageRef.current?.setPointerCapture(e.pointerId);
    dragRef.current = {
      kind: "rotate",
      layerId: sampled.layer.id,
      pivotWorld,
      startAngle: Math.atan2(world.y - pivotWorld.y, world.x - pivotWorld.x),
      origRotation: sampled.values.rotation,
    };
  };

  const startPivotDrag = (e: ReactPointerEvent<SVGGElement>, sampled: SampledMotionLayer) => {
    e.stopPropagation();
    stageRef.current?.setPointerCapture(e.pointerId);
    dragRef.current = {
      kind: "pivot",
      layerId: sampled.layer.id,
      invMatrix: invertMatrix(sampled.matrix),
    };
  };

  const startPathPointDrag = (
    e: ReactPointerEvent<SVGElement>,
    sampled: SampledMotionLayer,
    pointIndex: number,
    part: "anchor" | "inHandle" | "outHandle",
  ) => {
    e.stopPropagation();
    const currentPath = sampled.values.path;
    if (!currentPath) return;
    const invMatrix = invertMatrix(sampled.matrix);
    const world = getWorldPoint(e.clientX, e.clientY);
    const startLocal = applyMatrix(invMatrix, world);
    stageRef.current?.setPointerCapture(e.pointerId);
    dragRef.current = {
      kind: "path-point",
      layerId: sampled.layer.id,
      pointIndex,
      part,
      invMatrix,
      startPath: cloneMotionPath(currentPath),
      startLocal,
    };
  };

  const startCompResize = (e: ReactPointerEvent<SVGRectElement>, edge: "e" | "s" | "se") => {
    e.stopPropagation();
    const world = getWorldPoint(e.clientX, e.clientY);
    stageRef.current?.setPointerCapture(e.pointerId);
    dragRef.current = {
      kind: "resize-comp",
      edge,
      startWorldX: world.x,
      startWorldY: world.y,
      origW: composition.width,
      origH: composition.height,
    };
  };

  const handleSize = 8 / viewport.zoom;
  const strokeUnit = 1.25 / viewport.zoom;

  const toolBtnClass = (active = false) =>
    `inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${
      active
        ? "border-pink-500 bg-pink-600 text-white dark:border-pink-400 dark:bg-pink-500 dark:text-zinc-950"
        : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 hover:text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:text-zinc-100"
    }`;

  return (
    <section aria-label="2D Motion Canvas" className="flex min-h-0 flex-1 flex-col bg-zinc-100 dark:bg-zinc-950">
      {/* Canvas Tool Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200/80 bg-white/90 px-3 py-1.5 dark:border-zinc-800/80 dark:bg-zinc-950/90">
        <div className="flex flex-wrap items-center gap-1" role="toolbar" aria-label="Canvas creation tools">
          <button
            type="button"
            aria-pressed={tool === "select"}
            title="Select tool (V)"
            onClick={() => {
              setPenPoints([]);
              setShapeDraft(null);
              onSelectTool("select");
            }}
            className={toolBtnClass(tool === "select")}
          >
            <SelectIcon />
            <span>Select</span>
          </button>
          <button
            type="button"
            aria-pressed={tool === "hand"}
            title="Hand / Pan tool (H or hold Space)"
            onClick={() => {
              setPenPoints([]);
              setShapeDraft(null);
              onToggleEditPath(null);
              onSelectTool("hand");
            }}
            className={toolBtnClass(tool === "hand")}
          >
            <HandIcon />
            <span>Hand</span>
          </button>
          <button
            type="button"
            aria-pressed={tool === "pen"}
            title="Pen tool (P)"
            onClick={() => {
              setShapeDraft(null);
              onToggleEditPath(null);
              onSelectTool(tool === "pen" ? "select" : "pen");
            }}
            className={toolBtnClass(tool === "pen")}
          >
            <PenIcon />
            <span>Pen</span>
          </button>

          <span className="mx-1 h-4 w-px bg-zinc-200 dark:bg-zinc-800" aria-hidden="true" />

          <button
            type="button"
            aria-pressed={tool === "rect"}
            title="Rectangle tool (R) — drag on canvas or focus canvas and press Enter"
            onClick={() => {
              setPenPoints([]);
              onToggleEditPath(null);
              onSelectTool("rect");
            }}
            className={toolBtnClass(tool === "rect")}
          >
            <RectIcon />
            <span>Rectangle</span>
          </button>
          <button
            type="button"
            aria-pressed={tool === "ellipse"}
            title="Ellipse tool (O) — drag on canvas or focus canvas and press Enter"
            onClick={() => {
              setPenPoints([]);
              onToggleEditPath(null);
              onSelectTool("ellipse");
            }}
            className={toolBtnClass(tool === "ellipse")}
          >
            <EllipseIcon />
            <span>Ellipse</span>
          </button>
          <button type="button" title="Add Text layer (T)" onClick={onAddText} className={toolBtnClass(false)}>
            <TextIcon />
            <span>Text</span>
          </button>
          <button type="button" title="Import image" onClick={onRequestImageImport} className={toolBtnClass(false)}>
            <ImageIcon />
            <span>Image</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {tool === "pen" && penPoints.length > 0 ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={penPoints.length < 2}
                onClick={() => {
                  onCommitPenPath({ points: penPoints, closed: true });
                  setPenPoints([]);
                  onSelectTool("select");
                }}
                className="cursor-pointer rounded-md bg-pink-600 px-2 py-1 text-[11px] font-medium text-white disabled:opacity-40 dark:bg-pink-500 dark:text-zinc-950"
              >
                Close Path
              </button>
              <button
                type="button"
                disabled={penPoints.length < 2}
                onClick={() => {
                  onCommitPenPath({ points: penPoints, closed: false });
                  setPenPoints([]);
                  onSelectTool("select");
                }}
                className="cursor-pointer rounded-md border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 disabled:opacity-40 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
              >
                Finish Open
              </button>
              <button
                type="button"
                onClick={() => {
                  setPenPoints([]);
                  onSelectTool("select");
                }}
                className="cursor-pointer rounded-md border border-zinc-200 px-2 py-1 text-[11px] text-zinc-600 dark:border-zinc-800 dark:text-zinc-400"
              >
                Cancel
              </button>
            </div>
          ) : null}

          <div className="inline-flex items-center rounded-md border border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900">
            <button
              type="button"
              aria-label="Zoom out"
              onClick={() => {
                autoFitRef.current = false;
                setViewport((v) => ({ ...v, zoom: clampZoom(v.zoom / 1.2) }));
              }}
              className="cursor-pointer px-2 py-0.5 text-xs text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
            >
              −
            </button>
            <span
              aria-label="Canvas zoom percentage"
              className="min-w-[44px] text-center font-mono text-[11px] tabular-nums text-zinc-700 dark:text-zinc-300"
            >
              {Math.round(viewport.zoom * 100)}%
            </span>
            <button
              type="button"
              aria-label="Zoom in"
              onClick={() => {
                autoFitRef.current = false;
                setViewport((v) => ({ ...v, zoom: clampZoom(v.zoom * 1.2) }));
              }}
              className="cursor-pointer px-2 py-0.5 text-xs text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
            >
              +
            </button>
            <button
              type="button"
              onClick={fitView}
              className="cursor-pointer border-l border-zinc-200 px-2 py-0.5 text-[11px] font-medium text-zinc-600 hover:text-zinc-950 dark:border-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-100"
            >
              Fit
            </button>
          </div>
        </div>
      </div>

      {/* Disjoint 2D Free Canvas */}
      <div
        ref={stageRef}
        tabIndex={0}
        data-testid="motion-canvas-stage"
        aria-label={`${composition.name} canvas stage`}
        className={`studio-stage-grid relative min-h-[140px] flex-1 overflow-hidden touch-none select-none text-zinc-400 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-pink-500/70 dark:text-zinc-600 ${
          isPanning
            ? "cursor-grabbing"
            : isPanMode
              ? "cursor-grab active:cursor-grabbing"
              : tool === "pen" || tool === "rect" || tool === "ellipse"
                ? "cursor-crosshair"
                : "cursor-default"
        }`}
        onFocus={() => {
          if (pointerFocusRef.current) {
            pointerFocusRef.current = false;
            return;
          }
          setStageFocused(true);
        }}
        onBlur={() => {
          pointerFocusRef.current = false;
          setStageFocused(false);
        }}
        onKeyDown={handleStageKeyDown}
        onPointerDown={(e) => {
          pointerFocusRef.current = true;
          setStageFocused(false);
          handleStagePointerDown(e);
        }}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        onPointerCancel={handleStagePointerCancel}
      >
        <svg className="block h-full w-full overflow-visible" role="group" aria-label={`${composition.name} stage`}>
          <rect width="100%" height="100%" fill="transparent" data-canvas-bg="true" />
          <g
            data-testid="canvas-camera"
            data-pan-x={Math.round(viewport.panX)}
            data-pan-y={Math.round(viewport.panY)}
            data-zoom={round2(viewport.zoom)}
            transform={`translate(${viewport.panX} ${viewport.panY}) scale(${viewport.zoom})`}
          >
            {/* Composition Frame */}
            <rect
              data-testid="composition-frame"
              data-canvas-bg="true"
              x={0}
              y={0}
              width={composition.width}
              height={composition.height}
              fill={composition.background ?? "#18181b"}
              stroke="#ec4899"
              strokeWidth={strokeUnit}
              strokeOpacity={0.75}
            />

            {/* Composition frame readout label */}
            <text
              x={0}
              y={-8 / viewport.zoom}
              fontSize={11 / viewport.zoom}
              fontFamily="var(--font-mono)"
              className="fill-zinc-600 dark:fill-zinc-400"
              style={{ pointerEvents: "none", userSelect: "none" }}
            >
              {composition.name} ({composition.width}×{composition.height})
            </text>

            {/* Scene layers rendered back-to-front so layers[0] is frontmost */}
            {[...frame.layers]
              .reverse()
              .map((sampled) =>
                renderSampledLayer(
                  sampled,
                  composition.id,
                  true,
                  selectedSet,
                  handleLayerPointerDown,
                  handleLayerDoubleClick,
                ),
              )}

            {/* Composition frame resize handles */}
            <rect
              data-testid="comp-resize-se"
              aria-label="Resize composition frame"
              x={composition.width - handleSize / 2}
              y={composition.height - handleSize / 2}
              width={handleSize}
              height={handleSize}
              rx={1.5 / viewport.zoom}
              fill="#ec4899"
              stroke="#ffffff"
              strokeWidth={strokeUnit}
              className="cursor-nwse-resize"
              onPointerDown={(e) => startCompResize(e, "se")}
            />
            <rect
              data-testid="comp-resize-e"
              x={composition.width - handleSize / 2}
              y={composition.height / 2 - handleSize / 2}
              width={handleSize}
              height={handleSize}
              rx={1.5 / viewport.zoom}
              fill="#ffffff"
              stroke="#ec4899"
              strokeWidth={strokeUnit}
              className="cursor-ew-resize"
              onPointerDown={(e) => startCompResize(e, "e")}
            />
            <rect
              data-testid="comp-resize-s"
              x={composition.width / 2 - handleSize / 2}
              y={composition.height - handleSize / 2}
              width={handleSize}
              height={handleSize}
              rx={1.5 / viewport.zoom}
              fill="#ffffff"
              stroke="#ec4899"
              strokeWidth={strokeUnit}
              className="cursor-ns-resize"
              onPointerDown={(e) => startCompResize(e, "s")}
            />

            {/* Active Shape Draw / Keyboard Placement Preview */}
            {shapeDraft
              ? (() => {
                  const r = resolveShapeDraftRect(shapeDraft);
                  return (
                    <g data-testid="shape-draw-preview" pointerEvents="none">
                      {shapeDraft.kind === "rect" ? (
                        <rect
                          x={r.x}
                          y={r.y}
                          width={r.width}
                          height={r.height}
                          rx={Math.min(16, r.width / 2, r.height / 2)}
                          fill="rgba(236, 72, 153, 0.2)"
                          stroke="#ec4899"
                          strokeWidth={1.5 / viewport.zoom}
                          strokeDasharray={`${5 / viewport.zoom} ${3 / viewport.zoom}`}
                        />
                      ) : (
                        <ellipse
                          cx={r.x + r.width / 2}
                          cy={r.y + r.height / 2}
                          rx={r.width / 2}
                          ry={r.height / 2}
                          fill="rgba(245, 158, 11, 0.2)"
                          stroke="#f59e0b"
                          strokeWidth={1.5 / viewport.zoom}
                          strokeDasharray={`${5 / viewport.zoom} ${3 / viewport.zoom}`}
                        />
                      )}
                      {r.width >= 4 || r.height >= 4 ? (
                        <text
                          x={r.x + r.width / 2}
                          y={r.y - 8 / viewport.zoom}
                          textAnchor="middle"
                          fontSize={11 / viewport.zoom}
                          fontFamily="var(--font-mono)"
                          fill="#ec4899"
                        >
                          {Math.round(r.width)}×{Math.round(r.height)}
                        </text>
                      ) : null}
                    </g>
                  );
                })()
              : stageFocused && kbShapeDraft && (tool === "rect" || tool === "ellipse")
                ? (
                    <g data-testid="keyboard-shape-preview" pointerEvents="none">
                      {kbShapeDraft.kind === "rect" ? (
                        <rect
                          x={kbShapeDraft.x}
                          y={kbShapeDraft.y}
                          width={kbShapeDraft.width}
                          height={kbShapeDraft.height}
                          rx={Math.min(16, kbShapeDraft.width / 2, kbShapeDraft.height / 2)}
                          fill="rgba(236, 72, 153, 0.14)"
                          stroke="#ec4899"
                          strokeWidth={1.5 / viewport.zoom}
                          strokeDasharray={`${4 / viewport.zoom} ${3 / viewport.zoom}`}
                        />
                      ) : (
                        <ellipse
                          cx={kbShapeDraft.x + kbShapeDraft.width / 2}
                          cy={kbShapeDraft.y + kbShapeDraft.height / 2}
                          rx={kbShapeDraft.width / 2}
                          ry={kbShapeDraft.height / 2}
                          fill="rgba(245, 158, 11, 0.14)"
                          stroke="#f59e0b"
                          strokeWidth={1.5 / viewport.zoom}
                          strokeDasharray={`${4 / viewport.zoom} ${3 / viewport.zoom}`}
                        />
                      )}
                      <text
                        x={kbShapeDraft.x + kbShapeDraft.width / 2}
                        y={kbShapeDraft.y - 8 / viewport.zoom}
                        textAnchor="middle"
                        fontSize={11 / viewport.zoom}
                        fontFamily="var(--font-mono)"
                        fill="#ec4899"
                      >
                        {Math.round(kbShapeDraft.width)}×{Math.round(kbShapeDraft.height)} · Enter to place
                      </text>
                    </g>
                  )
                : null}

            {/* Active Pen Tool preview */}
            {tool === "pen" && penPoints.length > 0 ? (
              <g>
                <path
                  d={pathToSvgD({ points: penPoints, closed: false })}
                  fill="none"
                  stroke="#f59e0b"
                  strokeWidth={2 / viewport.zoom}
                />
                {penPoints.map((pt, i) => (
                  <g key={i}>
                    {pt.inHandle ? (
                      <>
                        <line
                          x1={pt.x}
                          y1={pt.y}
                          x2={pt.inHandle.x}
                          y2={pt.inHandle.y}
                          stroke="#ec4899"
                          strokeWidth={strokeUnit}
                        />
                        <circle cx={pt.inHandle.x} cy={pt.inHandle.y} r={3.5 / viewport.zoom} fill="#ec4899" />
                      </>
                    ) : null}
                    {pt.outHandle ? (
                      <>
                        <line
                          x1={pt.x}
                          y1={pt.y}
                          x2={pt.outHandle.x}
                          y2={pt.outHandle.y}
                          stroke="#ec4899"
                          strokeWidth={strokeUnit}
                        />
                        <circle cx={pt.outHandle.x} cy={pt.outHandle.y} r={3.5 / viewport.zoom} fill="#ec4899" />
                      </>
                    ) : null}
                    <rect
                      x={pt.x - handleSize / 2}
                      y={pt.y - handleSize / 2}
                      width={handleSize}
                      height={handleSize}
                      fill={i === 0 ? "#f59e0b" : "#ffffff"}
                      stroke="#ec4899"
                      strokeWidth={strokeUnit}
                    />
                  </g>
                ))}
              </g>
            ) : null}

            {/* Selection transform box + pivot + rotation handle */}
            {primarySelected && primarySelected.visible && !editingPathSampled && tool === "select" ? (
              (() => {
                const wb = primarySelected.worldBounds;
                const [c0, c1, c2, c3] = wb.corners;
                const topMidX = (c0.x + c1.x) / 2;
                const topMidY = (c0.y + c1.y) / 2;
                const rotRad = (primarySelected.values.rotation * Math.PI) / 180;
                const rotHandleX = topMidX + Math.sin(rotRad) * (24 / viewport.zoom);
                const rotHandleY = topMidY - Math.cos(rotRad) * (24 / viewport.zoom);
                const pivotX = primarySelected.values.x;
                const pivotY = primarySelected.values.y;

                return (
                  <g data-testid="selection-overlay">
                    <polygon
                      points={wb.corners.map((c) => `${c.x},${c.y}`).join(" ")}
                      fill="none"
                      stroke="#ec4899"
                      strokeWidth={strokeUnit}
                    />
                    <line
                      x1={topMidX}
                      y1={topMidY}
                      x2={rotHandleX}
                      y2={rotHandleY}
                      stroke="#ec4899"
                      strokeWidth={strokeUnit}
                    />
                    <circle
                      data-testid="rotate-handle"
                      cx={rotHandleX}
                      cy={rotHandleY}
                      r={5 / viewport.zoom}
                      fill="#ffffff"
                      stroke="#ec4899"
                      strokeWidth={strokeUnit}
                      className="cursor-grab active:cursor-grabbing"
                      onPointerDown={(e) => startRotateDrag(e, primarySelected)}
                    />
                    {(
                      [
                        ["nw", c0],
                        ["ne", c1],
                        ["se", c2],
                        ["sw", c3],
                      ] as const
                    ).map(([corner, pt]) => (
                      <rect
                        key={corner}
                        data-testid={`scale-handle-${corner}`}
                        x={pt.x - handleSize / 2}
                        y={pt.y - handleSize / 2}
                        width={handleSize}
                        height={handleSize}
                        rx={1.5 / viewport.zoom}
                        fill="#ffffff"
                        stroke="#ec4899"
                        strokeWidth={strokeUnit}
                        className="cursor-nwse-resize"
                        onPointerDown={(e) => startScaleDrag(e, primarySelected, corner)}
                      />
                    ))}
                    {/* Pivot crosshair */}
                    <g
                      data-testid="pivot-handle"
                      className="cursor-move"
                      onPointerDown={(e) => startPivotDrag(e, primarySelected)}
                    >
                      <circle
                        cx={pivotX}
                        cy={pivotY}
                        r={6 / viewport.zoom}
                        fill="rgba(245, 158, 11, 0.2)"
                        stroke="#f59e0b"
                        strokeWidth={strokeUnit}
                      />
                      <line
                        x1={pivotX - 7 / viewport.zoom}
                        y1={pivotY}
                        x2={pivotX + 7 / viewport.zoom}
                        y2={pivotY}
                        stroke="#f59e0b"
                        strokeWidth={strokeUnit}
                      />
                      <line
                        x1={pivotX}
                        y1={pivotY - 7 / viewport.zoom}
                        x2={pivotX}
                        y2={pivotY + 7 / viewport.zoom}
                        stroke="#f59e0b"
                        strokeWidth={strokeUnit}
                      />
                    </g>
                  </g>
                );
              })()
            ) : null}

            {/* Direct Path Anchor & Handle Editor Overlay */}
            {editingPathSampled && editingPathSampled.values.path ? (
              <g data-testid="path-edit-overlay">
                {editingPathSampled.values.path.points.map((pt, idx) => {
                  const anchorW = applyMatrix(editingPathSampled.matrix, pt);
                  const inW = pt.inHandle ? applyMatrix(editingPathSampled.matrix, pt.inHandle) : null;
                  const outW = pt.outHandle ? applyMatrix(editingPathSampled.matrix, pt.outHandle) : null;
                  return (
                    <g key={pt.id ?? idx}>
                      {inW ? (
                        <>
                          <line
                            x1={anchorW.x}
                            y1={anchorW.y}
                            x2={inW.x}
                            y2={inW.y}
                            stroke="#f59e0b"
                            strokeWidth={strokeUnit}
                          />
                          <circle
                            data-testid={`path-in-handle-${idx}`}
                            cx={inW.x}
                            cy={inW.y}
                            r={4.5 / viewport.zoom}
                            fill="#f59e0b"
                            stroke="#ffffff"
                            strokeWidth={strokeUnit}
                            className="cursor-grab active:cursor-grabbing"
                            onPointerDown={(e) => startPathPointDrag(e, editingPathSampled, idx, "inHandle")}
                          />
                        </>
                      ) : null}
                      {outW ? (
                        <>
                          <line
                            x1={anchorW.x}
                            y1={anchorW.y}
                            x2={outW.x}
                            y2={outW.y}
                            stroke="#f59e0b"
                            strokeWidth={strokeUnit}
                          />
                          <circle
                            data-testid={`path-out-handle-${idx}`}
                            cx={outW.x}
                            cy={outW.y}
                            r={4.5 / viewport.zoom}
                            fill="#f59e0b"
                            stroke="#ffffff"
                            strokeWidth={strokeUnit}
                            className="cursor-grab active:cursor-grabbing"
                            onPointerDown={(e) => startPathPointDrag(e, editingPathSampled, idx, "outHandle")}
                          />
                        </>
                      ) : null}
                      <rect
                        data-testid={`path-anchor-${idx}`}
                        x={anchorW.x - handleSize / 2}
                        y={anchorW.y - handleSize / 2}
                        width={handleSize}
                        height={handleSize}
                        rx={1.5 / viewport.zoom}
                        fill="#ec4899"
                        stroke="#ffffff"
                        strokeWidth={strokeUnit}
                        className="cursor-move"
                        onPointerDown={(e) => startPathPointDrag(e, editingPathSampled, idx, "anchor")}
                      />
                    </g>
                  );
                })}
              </g>
            ) : null}
          </g>
        </svg>

        {tool === "pen" ? (
          <div className="pointer-events-none absolute bottom-2 left-3 rounded-md border border-zinc-200/90 bg-white/90 px-2.5 py-1 text-[11px] text-zinc-700 shadow-xs dark:border-zinc-800 dark:bg-zinc-900/90 dark:text-zinc-300">
            Click to add anchor, drag for Bezier handles, click first anchor to close, or press Enter.
          </div>
        ) : tool === "rect" || tool === "ellipse" ? (
          <div className="pointer-events-none absolute bottom-2 left-3 rounded-md border border-zinc-200/90 bg-white/90 px-2.5 py-1 text-[11px] text-zinc-700 shadow-xs dark:border-zinc-800 dark:bg-zinc-900/90 dark:text-zinc-300">
            Drag on canvas to draw {tool === "rect" ? "rectangle" : "ellipse"} (Shift constrains). Or focus canvas: Arrows move, Shift+Arrows resize, Enter places, Esc cancels.
          </div>
        ) : tool === "hand" || spacePanActive ? (
          <div className="pointer-events-none absolute bottom-2 left-3 rounded-md border border-zinc-200/90 bg-white/90 px-2.5 py-1 text-[11px] text-zinc-700 shadow-xs dark:border-zinc-800 dark:bg-zinc-900/90 dark:text-zinc-300">
            Drag anywhere to pan the viewport. Click Fit or press 0 to recenter.
          </div>
        ) : editingPathSampled ? (
          <div className="pointer-events-none absolute bottom-2 left-3 rounded-md border border-amber-500/40 bg-white/90 px-2.5 py-1 text-[11px] text-zinc-700 shadow-xs dark:bg-zinc-900/90 dark:text-zinc-200">
            Editing outline for {editingPathSampled.layer.name} — drag anchors &amp; handles.
          </div>
        ) : null}
      </div>
    </section>
  );
}
