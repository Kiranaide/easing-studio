import { normalize, type Anchor, type Curve, type V } from "./easing";

export type SavedGraph = {
  id: string;
  name: string;
  curve: Curve;
  createdAt: number;
};

const STORAGE_KEY = "easing-studio.saved-graphs.v1";

function isFiniteVec(v: unknown): v is V {
  return (
    typeof v === "object" &&
    v !== null &&
    typeof (v as V).x === "number" &&
    typeof (v as V).y === "number" &&
    Number.isFinite((v as V).x) &&
    Number.isFinite((v as V).y)
  );
}

function isValidCurve(v: unknown): v is Curve {
  if (!Array.isArray(v) || v.length < 2) return false;
  return v.every((item) => {
    if (!isFiniteVec(item)) return false;
    const anchor = item as Anchor;
    if (anchor.i !== undefined && !isFiniteVec(anchor.i)) return false;
    if (anchor.o !== undefined && !isFiniteVec(anchor.o)) return false;
    return true;
  });
}

function isSavedGraph(v: unknown): v is SavedGraph {
  if (typeof v !== "object" || v === null) return false;
  const g = v as SavedGraph;
  return (
    typeof g.id === "string" &&
    g.id.length > 0 &&
    typeof g.name === "string" &&
    g.name.length > 0 &&
    typeof g.createdAt === "number" &&
    Number.isFinite(g.createdAt) &&
    isValidCurve(g.curve)
  );
}

function persist(graphs: SavedGraph[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(graphs));
  } catch {
    // Ignore quota/storage errors in private browsing modes.
  }
}

export function loadSavedGraphs(): SavedGraph[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isSavedGraph)
      .map((g) => ({ ...g, curve: normalize(g.curve) }));
  } catch {
    return [];
  }
}

export function saveGraph(name: string, curve: Curve): SavedGraph[] {
  const existing = loadSavedGraphs();
  const cleanName = name.trim() || `Curve ${existing.length + 1}`;
  const id =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const next: SavedGraph[] = [
    { id, name: cleanName, curve: normalize(curve), createdAt: Date.now() },
    ...existing,
  ];
  persist(next);
  return next;
}

export function deleteSavedGraph(id: string): SavedGraph[] {
  const next = loadSavedGraphs().filter((g) => g.id !== id);
  persist(next);
  return next;
}
