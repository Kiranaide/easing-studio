import {
  DEFAULT_HOVER_CARD_DOCUMENT,
  normalizeHoverCardDocument,
  type HoverCardDocument,
  type LegacyHoverCardDocument,
} from "./hoverCard";

export const HOVER_CARD_STORAGE_KEY = "easing-studio.hover-card.v1";
const LEGACY_STORAGE_VERSION = 1;
const STORAGE_VERSION = 2;

interface StoredHoverCardPayload {
  version: number;
  document: Partial<HoverCardDocument> | LegacyHoverCardDocument;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseStoredHoverCardPayload(raw: string): HoverCardDocument | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    if (parsed.version !== STORAGE_VERSION && parsed.version !== LEGACY_STORAGE_VERSION) {
      return null;
    }
    if (!isRecord(parsed.document)) return null;
    const payload = parsed as unknown as StoredHoverCardPayload;
    return normalizeHoverCardDocument(payload.document);
  } catch {
    return null;
  }
}

export function loadHoverCardDocument(): HoverCardDocument {
  if (typeof window === "undefined") {
    return normalizeHoverCardDocument(DEFAULT_HOVER_CARD_DOCUMENT);
  }
  try {
    const raw = window.localStorage.getItem(HOVER_CARD_STORAGE_KEY);
    if (!raw) return normalizeHoverCardDocument(DEFAULT_HOVER_CARD_DOCUMENT);
    return parseStoredHoverCardPayload(raw) ?? normalizeHoverCardDocument(DEFAULT_HOVER_CARD_DOCUMENT);
  } catch {
    return normalizeHoverCardDocument(DEFAULT_HOVER_CARD_DOCUMENT);
  }
}

export function saveHoverCardDocument(doc: HoverCardDocument): void {
  if (typeof window === "undefined") return;
  try {
    const payload: StoredHoverCardPayload = {
      version: STORAGE_VERSION,
      document: normalizeHoverCardDocument(doc),
    };
    window.localStorage.setItem(HOVER_CARD_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore quota or privacy-mode storage errors.
  }
}

export function clearHoverCardDocument(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(HOVER_CARD_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}
