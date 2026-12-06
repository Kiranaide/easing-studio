export interface ViewportState {
  panX: number;
  panY: number;
  zoom: number;
}

export const MIN_ZOOM = 0.2;
export const MAX_ZOOM = 4;

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

export function fitViewportToComp(
  stageWidth: number,
  stageHeight: number,
  compWidth: number,
  compHeight: number,
  padding = 48,
): ViewportState {
  if (stageWidth <= 0 || stageHeight <= 0 || compWidth <= 0 || compHeight <= 0) {
    return { panX: 40, panY: 40, zoom: 1 };
  }
  const availW = Math.max(120, stageWidth - padding * 2);
  const availH = Math.max(120, stageHeight - padding * 2);
  const zoom = clampZoom(Math.min(availW / compWidth, availH / compHeight, 1.25));
  const panX = (stageWidth - compWidth * zoom) / 2;
  const panY = (stageHeight - compHeight * zoom) / 2;
  return { panX, panY, zoom };
}

export function screenToWorld(
  clientX: number,
  clientY: number,
  stageRect: DOMRect,
  viewport: ViewportState,
): { x: number; y: number } {
  return {
    x: (clientX - stageRect.left - viewport.panX) / viewport.zoom,
    y: (clientY - stageRect.top - viewport.panY) / viewport.zoom,
  };
}

export function formatTimeValue(ms: number, unit: "ms" | "s"): string {
  const safe = Math.max(0, Math.round(ms));
  if (unit === "s") {
    const decimals = safe % 10 === 0 ? 2 : 3;
    return `${(safe / 1000).toFixed(decimals)}s`;
  }
  return `${safe}ms`;
}

export function parseTimeInput(raw: string, unit: "ms" | "s"): number | null {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  if (trimmed.endsWith("ms")) {
    const numStr = trimmed.slice(0, -2).trim();
    if (!numStr) return null;
    const n = Number(numStr);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
  }
  if (trimmed.endsWith("s")) {
    const numStr = trimmed.slice(0, -1).trim();
    if (!numStr) return null;
    const n = Number(numStr);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 1000) : null;
  }
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(unit === "s" ? n * 1000 : n);
}

export const SPEED_PRESETS = [0.25, 0.5, 0.75, 1, 2] as const;

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
