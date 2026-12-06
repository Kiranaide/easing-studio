export interface MotionHistoryState<T> {
  past: T[];
  present: T;
  future: T[];
  preview: T | null;
}

const MAX_HISTORY = 80;

export function createMotionHistory<T>(initial: T): MotionHistoryState<T> {
  return {
    past: [],
    present: initial,
    future: [],
    preview: null,
  };
}

export function getActiveProject<T>(state: MotionHistoryState<T>): T {
  return state.preview ?? state.present;
}

export function commitDiscrete<T>(state: MotionHistoryState<T>, next: T): MotionHistoryState<T> {
  if (next === state.present && state.preview === null) return state;
  const past = [...state.past, state.present];
  if (past.length > MAX_HISTORY) past.shift();
  return {
    past,
    present: next,
    future: [],
    preview: null,
  };
}

export function previewGesture<T>(state: MotionHistoryState<T>, next: T): MotionHistoryState<T> {
  return {
    ...state,
    preview: next,
  };
}

export function commitGesture<T>(
  state: MotionHistoryState<T>,
  next?: T,
): MotionHistoryState<T> {
  const finalValue = next ?? state.preview;
  if (!finalValue || finalValue === state.present) {
    return state.preview === null ? state : { ...state, preview: null };
  }
  const past = [...state.past, state.present];
  if (past.length > MAX_HISTORY) past.shift();
  return {
    past,
    present: finalValue,
    future: [],
    preview: null,
  };
}

export function undoMotion<T>(state: MotionHistoryState<T>): MotionHistoryState<T> {
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1];
  return {
    past: state.past.slice(0, -1),
    present: previous,
    future: [state.present, ...state.future],
    preview: null,
  };
}

export function redoMotion<T>(state: MotionHistoryState<T>): MotionHistoryState<T> {
  if (state.future.length === 0) return state;
  const next = state.future[0];
  return {
    past: [...state.past, state.present],
    present: next,
    future: state.future.slice(1),
    preview: null,
  };
}

export function resetMotionHistory<T>(next: T): MotionHistoryState<T> {
  return createMotionHistory(next);
}
