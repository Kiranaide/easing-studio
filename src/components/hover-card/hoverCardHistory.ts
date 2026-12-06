import { normalizeHoverCardDocument, type HoverCardDocument, type HoverCardTrackId } from "./hoverCard";

export type HoverCardSelection =
  | {
      kind: "keyframe";
      track: HoverCardTrackId;
      keyframeId: string;
    }
  | {
      kind: "interval";
      track: HoverCardTrackId;
      startKeyframeId: string;
    }
  | null;

export interface HoverCardHistoryState {
  past: HoverCardDocument[];
  present: HoverCardDocument;
  future: HoverCardDocument[];
  /** Live preview document during an active pointer drag gesture. */
  draft: HoverCardDocument | null;
}

const MAX_HISTORY_ENTRIES = 100;

function docsEqual(a: HoverCardDocument, b: HoverCardDocument): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function createHoverCardHistory(initial: HoverCardDocument): HoverCardHistoryState {
  return {
    past: [],
    present: normalizeHoverCardDocument(initial),
    future: [],
    draft: null,
  };
}

export function getActiveDocument(state: HoverCardHistoryState): HoverCardDocument {
  return state.draft ?? state.present;
}

export function previewGesture(
  state: HoverCardHistoryState,
  nextDoc: HoverCardDocument,
): HoverCardHistoryState {
  return {
    ...state,
    draft: normalizeHoverCardDocument(nextDoc),
  };
}

export function commitGesture(
  state: HoverCardHistoryState,
  finalDoc?: HoverCardDocument,
): HoverCardHistoryState {
  const candidate = finalDoc ? normalizeHoverCardDocument(finalDoc) : state.draft;
  if (!candidate || docsEqual(state.present, candidate)) {
    return state.draft === null ? state : { ...state, draft: null };
  }

  const nextPast =
    state.past.length >= MAX_HISTORY_ENTRIES
      ? [...state.past.slice(state.past.length - MAX_HISTORY_ENTRIES + 1), state.present]
      : [...state.past, state.present];

  return {
    past: nextPast,
    present: candidate,
    future: [],
    draft: null,
  };
}

export function cancelGesture(state: HoverCardHistoryState): HoverCardHistoryState {
  if (state.draft === null) return state;
  return { ...state, draft: null };
}

export function commitDiscreteChange(
  state: HoverCardHistoryState,
  nextDoc: HoverCardDocument,
): HoverCardHistoryState {
  const normalized = normalizeHoverCardDocument(nextDoc);
  if (docsEqual(state.present, normalized) && state.draft === null) {
    return state;
  }
  const nextPast =
    state.past.length >= MAX_HISTORY_ENTRIES
      ? [...state.past.slice(state.past.length - MAX_HISTORY_ENTRIES + 1), state.present]
      : [...state.past, state.present];

  return {
    past: nextPast,
    present: normalized,
    future: [],
    draft: null,
  };
}

export function undoHistory(state: HoverCardHistoryState): HoverCardHistoryState {
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1];
  return {
    past: state.past.slice(0, -1),
    present: previous,
    future: [state.present, ...state.future],
    draft: null,
  };
}

export function redoHistory(state: HoverCardHistoryState): HoverCardHistoryState {
  if (state.future.length === 0) return state;
  const next = state.future[0];
  return {
    past: [...state.past, state.present],
    present: next,
    future: state.future.slice(1),
    draft: null,
  };
}

export function reconcileSelection(
  doc: HoverCardDocument,
  selection: HoverCardSelection,
): HoverCardSelection {
  if (!selection) return null;
  const track = selection.track === "growth" ? doc.growth : doc.reveal.tracks[selection.track];
  if (selection.kind === "keyframe") {
    return track.some((kf) => kf.id === selection.keyframeId) ? selection : null;
  }
  const idx = track.findIndex((kf) => kf.id === selection.startKeyframeId);
  return idx !== -1 && idx < track.length - 1 ? selection : null;
}
