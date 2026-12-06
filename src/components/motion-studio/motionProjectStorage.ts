import {
  createMotionId,
  normalizeMotionProject,
  validateMotionProject,
  type MotionProject,
} from "./motionDocument";

/* ---------- Public Types ---------- */

export const MOTION_PROJECTS_DB_NAME = "easing-studio.motion-projects";
export const MOTION_PROJECTS_DB_VERSION = 1;
export const MOTION_PROJECTS_STORE_NAME = "projects";

export interface MotionProjectSummary {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  compositionCount: number;
  layerCount: number;
  width: number;
  height: number;
  durationMs: number;
}

export interface StoredMotionProjectRecord {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  project: MotionProject;
}

export type MotionStorageErrorCode =
  | "QUOTA_EXCEEDED"
  | "STORAGE_UNAVAILABLE"
  | "READ_FAILED"
  | "WRITE_FAILED"
  | "DELETE_FAILED"
  | "NOT_FOUND"
  | "INVALID_JSON"
  | "INVALID_PROJECT"
  | "IMAGE_READ_FAILED";

export type MotionStorageResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: MotionStorageErrorCode; message: string; issues?: string[] };

export interface ImportedMotionProject {
  project: MotionProject;
  renamedId: boolean;
}

export interface ImportedAndSavedMotionProject extends ImportedMotionProject {
  summary: MotionProjectSummary;
}

export interface MotionImageAssetData {
  src: string;
  intrinsicWidth: number;
  intrinsicHeight: number;
  mimeType: string;
  sizeBytes: number;
}

/* ---------- Internal Helpers ---------- */

const memoryFallbackStore = new Map<string, StoredMotionProjectRecord>();

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { name?: string; code?: number; message?: string };
  return (
    e.name === "QuotaExceededError" ||
    e.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    e.code === 22 ||
    e.code === 1014 ||
    (typeof e.message === "string" && /quota/i.test(e.message))
  );
}

function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "string" && err.length > 0) return err;
  return fallback;
}

export function summarizeMotionProject(
  project: MotionProject,
  timestamps?: { createdAt?: number; updatedAt?: number },
): MotionProjectSummary {
  const now = Date.now();
  const comps = Object.values(project.compositions);
  const root = project.compositions[project.rootCompositionId] ?? comps[0];
  const layerCount = comps.reduce((sum, comp) => sum + comp.layers.length, 0);

  return {
    id: project.id,
    name: project.name,
    createdAt: timestamps?.createdAt ?? now,
    updatedAt: timestamps?.updatedAt ?? now,
    compositionCount: comps.length,
    layerCount,
    width: root?.width ?? 1280,
    height: root?.height ?? 720,
    durationMs: root?.durationMs ?? 3000,
  };
}

function hasIndexedDb(): boolean {
  return typeof indexedDB !== "undefined" && indexedDB !== null;
}

function openProjectsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!hasIndexedDb()) {
      reject(new Error("IndexedDB is not available in this environment."));
      return;
    }

    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(MOTION_PROJECTS_DB_NAME, MOTION_PROJECTS_DB_VERSION);
    } catch (err) {
      reject(err);
      return;
    }

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(MOTION_PROJECTS_STORE_NAME)) {
        const store = db.createObjectStore(MOTION_PROJECTS_STORE_NAME, { keyPath: "id" });
        store.createIndex("updatedAt", "updatedAt", { unique: false });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Failed to open IndexedDB."));
    request.onblocked = () => reject(new Error("IndexedDB open request was blocked."));
  });
}

function runIdbTransaction<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(MOTION_PROJECTS_STORE_NAME, mode);
    const store = tx.objectStore(MOTION_PROJECTS_STORE_NAME);
    let resultValue: T;

    const req = executor(store);
    req.onsuccess = () => {
      resultValue = req.result;
    };
    req.onerror = () => {
      reject(req.error ?? new Error("IndexedDB request failed."));
    };
    tx.oncomplete = () => resolve(resultValue);
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed."));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted."));
  });
}

/* ---------- IndexedDB CRUD Operations ---------- */

export async function listMotionProjects(): Promise<MotionStorageResult<MotionProjectSummary[]>> {
  if (!hasIndexedDb()) {
    const summaries = Array.from(memoryFallbackStore.values())
      .map((rec) => summarizeMotionProject(rec.project, { createdAt: rec.createdAt, updatedAt: rec.updatedAt }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
    return { ok: true, value: summaries };
  }

  let db: IDBDatabase | null = null;
  try {
    db = await openProjectsDb();
    const records = await runIdbTransaction<StoredMotionProjectRecord[]>(db, "readonly", (store) =>
      store.getAll(),
    );
    const summaries: MotionProjectSummary[] = [];
    for (const rec of records) {
      if (!rec || !rec.project) continue;
      const normalized = normalizeMotionProject(rec.project);
      if (!normalized) continue;
      summaries.push(
        summarizeMotionProject(normalized, {
          createdAt: typeof rec.createdAt === "number" ? rec.createdAt : Date.now(),
          updatedAt: typeof rec.updatedAt === "number" ? rec.updatedAt : Date.now(),
        }),
      );
    }
    summaries.sort((a, b) => b.updatedAt - a.updatedAt);
    return { ok: true, value: summaries };
  } catch (err) {
    return {
      ok: false,
      code: "READ_FAILED",
      message: errorMessage(err, "Failed to list stored motion projects."),
    };
  } finally {
    db?.close();
  }
}

export async function loadMotionProject(id: string): Promise<MotionStorageResult<MotionProject>> {
  if (!id || !id.trim()) {
    return { ok: false, code: "NOT_FOUND", message: "Project id is required." };
  }

  if (!hasIndexedDb()) {
    const rec = memoryFallbackStore.get(id);
    if (!rec) {
      return { ok: false, code: "NOT_FOUND", message: `Project "${id}" was not found.` };
    }
    const normalized = normalizeMotionProject(rec.project);
    if (!normalized) {
      return { ok: false, code: "INVALID_PROJECT", message: `Stored project "${id}" is corrupted.` };
    }
    return { ok: true, value: normalized };
  }

  let db: IDBDatabase | null = null;
  try {
    db = await openProjectsDb();
    const rec = await runIdbTransaction<StoredMotionProjectRecord | undefined>(db, "readonly", (store) =>
      store.get(id),
    );
    if (!rec) {
      return { ok: false, code: "NOT_FOUND", message: `Project "${id}" was not found.` };
    }
    const normalized = normalizeMotionProject(rec.project);
    if (!normalized) {
      return {
        ok: false,
        code: "INVALID_PROJECT",
        message: `Stored project "${id}" failed validation and could not be loaded.`,
      };
    }
    return { ok: true, value: normalized };
  } catch (err) {
    return {
      ok: false,
      code: "READ_FAILED",
      message: errorMessage(err, `Failed to load project "${id}".`),
    };
  } finally {
    db?.close();
  }
}

export async function putMotionProject(
  project: MotionProject,
): Promise<MotionStorageResult<MotionProjectSummary>> {
  const validation = validateMotionProject(project);
  if (!validation.valid) {
    return {
      ok: false,
      code: "INVALID_PROJECT",
      message: "Project failed validation before saving.",
      issues: validation.issues.map((i) => `${i.path}: ${i.message}`),
    };
  }

  const normalized = normalizeMotionProject(project);
  if (!normalized) {
    return {
      ok: false,
      code: "INVALID_PROJECT",
      message: "Project could not be normalized before saving.",
    };
  }

  const now = Date.now();

  if (!hasIndexedDb()) {
    const existing = memoryFallbackStore.get(normalized.id);
    const createdAt = existing?.createdAt ?? now;
    const record: StoredMotionProjectRecord = {
      id: normalized.id,
      name: normalized.name,
      createdAt,
      updatedAt: now,
      project: structuredClone(normalized),
    };
    memoryFallbackStore.set(normalized.id, record);
    return { ok: true, value: summarizeMotionProject(normalized, { createdAt, updatedAt: now }) };
  }

  let db: IDBDatabase | null = null;
  try {
    db = await openProjectsDb();
    const existing = await runIdbTransaction<StoredMotionProjectRecord | undefined>(db, "readonly", (store) =>
      store.get(normalized.id),
    );
    const createdAt = typeof existing?.createdAt === "number" ? existing.createdAt : now;
    const record: StoredMotionProjectRecord = {
      id: normalized.id,
      name: normalized.name,
      createdAt,
      updatedAt: now,
      project: normalized,
    };
    await runIdbTransaction(db, "readwrite", (store) => store.put(record));
    return { ok: true, value: summarizeMotionProject(normalized, { createdAt, updatedAt: now }) };
  } catch (err) {
    if (isQuotaError(err)) {
      return {
        ok: false,
        code: "QUOTA_EXCEEDED",
        message: "Browser storage quota exceeded. Try removing unused projects or using smaller images.",
      };
    }
    return {
      ok: false,
      code: "WRITE_FAILED",
      message: errorMessage(err, `Failed to save project "${normalized.name}".`),
    };
  } finally {
    db?.close();
  }
}

export async function deleteMotionProject(id: string): Promise<MotionStorageResult<void>> {
  if (!id || !id.trim()) {
    return { ok: false, code: "NOT_FOUND", message: "Project id is required." };
  }

  if (!hasIndexedDb()) {
    memoryFallbackStore.delete(id);
    return { ok: true, value: undefined };
  }

  let db: IDBDatabase | null = null;
  try {
    db = await openProjectsDb();
    await runIdbTransaction(db, "readwrite", (store) => store.delete(id));
    return { ok: true, value: undefined };
  } catch (err) {
    return {
      ok: false,
      code: "DELETE_FAILED",
      message: errorMessage(err, `Failed to delete project "${id}".`),
    };
  } finally {
    db?.close();
  }
}

export async function duplicateMotionProject(
  id: string,
  nextName?: string,
): Promise<MotionStorageResult<MotionProject>> {
  const loaded = await loadMotionProject(id);
  if (!loaded.ok) return loaded;

  const clone: MotionProject = {
    ...structuredClone(loaded.value),
    id: createMotionId("proj"),
    name: nextName?.trim() || `${loaded.value.name} (Copy)`,
  };

  const saved = await putMotionProject(clone);
  if (!saved.ok) return saved;
  return { ok: true, value: clone };
}

/* ---------- Portable Editable JSON Export & Import ---------- */

export function serializeMotionProject(
  project: MotionProject,
  options: { pretty?: boolean } = {},
): string {
  const normalized = normalizeMotionProject(project) ?? project;
  const indent = options.pretty === false ? 0 : 2;
  return JSON.stringify(normalized, null, indent);
}

export function getMotionProjectFilename(project: MotionProject): string {
  const slug = project.name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${slug || "motion-project"}.motion.json`;
}

export function createMotionProjectDownloadBlob(project: MotionProject): Blob {
  const json = serializeMotionProject(project, { pretty: true });
  return new Blob([json], { type: "application/json;charset=utf-8" });
}

export function downloadMotionProjectJson(project: MotionProject): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const blob = createMotionProjectDownloadBlob(project);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = getMotionProjectFilename(project);
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Parses and validates raw JSON text into a normalized v1 MotionProject.
 * Never executes code (JSON.parse only).
 */
export function parseAndValidateMotionProjectJson(
  raw: string,
): MotionStorageResult<MotionProject> {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    return { ok: false, code: "INVALID_JSON", message: "JSON input is empty." };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return {
      ok: false,
      code: "INVALID_JSON",
      message: errorMessage(err, "Invalid JSON syntax."),
    };
  }

  const validation = validateMotionProject(parsed);
  if (!validation.valid) {
    return {
      ok: false,
      code: "INVALID_PROJECT",
      message: "Imported JSON is not a valid Motion Studio v1 project.",
      issues: validation.issues.map((i) => `${i.path}: ${i.message}`),
    };
  }

  const normalized = normalizeMotionProject(parsed);
  if (!normalized) {
    return {
      ok: false,
      code: "INVALID_PROJECT",
      message: "Imported project could not be normalized.",
    };
  }

  return { ok: true, value: normalized };
}

/**
 * Validates and imports a project from JSON text, assigning a fresh stable ID if the project's
 * ID collides with any ID in existingIds.
 */
export function importMotionProjectJson(
  raw: string,
  existingIds?: Iterable<string>,
): MotionStorageResult<ImportedMotionProject> {
  const parsed = parseAndValidateMotionProjectJson(raw);
  if (!parsed.ok) return parsed;

  const existingSet = new Set(existingIds ?? []);
  let project = parsed.value;
  let renamedId = false;

  if (existingSet.has(project.id)) {
    let freshId = createMotionId("proj");
    while (existingSet.has(freshId)) {
      freshId = createMotionId("proj");
    }
    project = { ...project, id: freshId };
    renamedId = true;
  }

  return { ok: true, value: { project, renamedId } };
}

/**
 * Validates, resolves any ID collision against stored projects, and saves the imported project.
 */
export async function importAndSaveMotionProjectJson(
  raw: string,
): Promise<MotionStorageResult<ImportedAndSavedMotionProject>> {
  const listRes = await listMotionProjects();
  const existingIds = listRes.ok ? listRes.value.map((p) => p.id) : [];
  const imported = importMotionProjectJson(raw, existingIds);
  if (!imported.ok) return imported;

  const saved = await putMotionProject(imported.value.project);
  if (!saved.ok) return saved;

  return {
    ok: true,
    value: {
      project: imported.value.project,
      renamedId: imported.value.renamedId,
      summary: saved.value,
    },
  };
}

/* ---------- Lossless Portable Image Ingestion ---------- */

function readBlobAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    if (typeof FileReader === "undefined") {
      reject(new Error("FileReader is not available in this environment."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Failed to read file as data URL."));
      }
    };
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read image file."));
    reader.readAsDataURL(file);
  });
}

function measureImageDataUrl(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    if (typeof Image === "undefined") {
      resolve({ width: 320, height: 240 });
      return;
    }
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth > 0 ? img.naturalWidth : 320;
      const height = img.naturalHeight > 0 ? img.naturalHeight : 240;
      resolve({ width, height });
    };
    img.onerror = () => reject(new Error("The selected file could not be decoded as an image."));
    img.src = src;
  });
}

/**
 * Reads an image File/Blob losslessly into a portable data URL and measures its intrinsic dimensions.
 */
export async function readImageFileAsDataUrl(
  file: Blob,
): Promise<MotionStorageResult<MotionImageAssetData>> {
  if (!file || file.size === 0) {
    return { ok: false, code: "IMAGE_READ_FAILED", message: "Image file is empty." };
  }

  try {
    const src = await readBlobAsDataUrl(file);
    if (!src.startsWith("data:image/")) {
      return {
        ok: false,
        code: "IMAGE_READ_FAILED",
        message: "Selected file is not a supported image format.",
      };
    }
    const dims = await measureImageDataUrl(src);
    return {
      ok: true,
      value: {
        src,
        intrinsicWidth: dims.width,
        intrinsicHeight: dims.height,
        mimeType: file.type || "image/png",
        sizeBytes: file.size,
      },
    };
  } catch (err) {
    return {
      ok: false,
      code: "IMAGE_READ_FAILED",
      message: errorMessage(err, "Failed to read image file."),
    };
  }
}
