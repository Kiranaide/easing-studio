import { useCallback, useEffect, useRef, useState } from "react";
import type { MotionProject } from "./motionDocument";
import { putMotionProject, type MotionProjectSummary } from "./motionProjectStorage";

export type AutosaveState =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; savedAt: number }
  | { kind: "error"; message: string };

interface UseMotionAutosaveOptions {
  /** Committed project snapshot (history.present), never gesture preview. */
  committedProject: MotionProject;
  /** Debounce interval for automatic saves after committed edits. */
  debounceMs?: number;
  /** Called after a successful save to refresh the Saved Projects list. */
  onSaved?: (summary: MotionProjectSummary) => void;
}

export interface MotionAutosaveController {
  status: AutosaveState;
  /** Call when loading/switching to a fresh, example, or stored project (resets dirty baseline). */
  resetBaseline: (project: MotionProject, alreadySaved?: boolean) => void;
  /** Immediately flush any pending autosave for the current project if dirty and not deleted. */
  flushPendingSave: () => Promise<void>;
  /** Explicit manual save (always saves, even an untouched project, and clears any deleted mark). */
  saveNow: (project: MotionProject) => Promise<{ ok: true; summary: MotionProjectSummary } | { ok: false; message: string }>;
  /** Mark a project ID as deleted so queued/in-flight autosaves cannot resurrect it. */
  markDeleted: (projectId: string) => void;
}

/**
 * Centralizes browser autosave for committed MotionProject snapshots:
 * - Saves meaningful committed edits (including undo/redo), never gesture preview frames.
 * - Never auto-creates saved entries for untouched blank/example projects.
 * - Serializes writes and drops stale queued work so older snapshots cannot overwrite newer ones.
 * - Prevents resurrecting a deleted project.
 */
export function useMotionAutosave({
  committedProject,
  debounceMs = 280,
  onSaved,
}: UseMotionAutosaveOptions): MotionAutosaveController {
  const [status, setStatus] = useState<AutosaveState>({ kind: "idle" });

  const lastSavedRef = useRef<MotionProject>(committedProject);
  const latestCommittedRef = useRef<MotionProject>(committedProject);
  const activeProjectIdRef = useRef<string>(committedProject.id);
  const deletedIdsRef = useRef<Set<string>>(new Set());
  const pendingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const seqByProjectRef = useRef<Map<string, number>>(new Map());
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;

  const cancelPendingTimer = useCallback(() => {
    if (pendingTimerRef.current !== null) {
      clearTimeout(pendingTimerRef.current);
      pendingTimerRef.current = null;
    }
  }, []);

  const enqueuePersist = useCallback(
    (
      snapshot: MotionProject,
      options: { manual: boolean },
    ): Promise<{ ok: true; summary: MotionProjectSummary } | { ok: false; message: string }> => {
      const projectId = snapshot.id;
      if (options.manual) {
        deletedIdsRef.current.delete(projectId);
      } else if (deletedIdsRef.current.has(projectId)) {
        return Promise.resolve({ ok: false, message: "Project was deleted." });
      }

      const nextSeq = (seqByProjectRef.current.get(projectId) ?? 0) + 1;
      seqByProjectRef.current.set(projectId, nextSeq);

      const isCurrentActive = activeProjectIdRef.current === projectId;
      if (isCurrentActive) {
        setStatus({ kind: "saving" });
      }

      const run = async (): Promise<
        { ok: true; summary: MotionProjectSummary } | { ok: false; message: string }
      > => {
        // Drop stale queued work if a newer snapshot was queued or if project was deleted.
        const latestSeq = seqByProjectRef.current.get(projectId) ?? 0;
        if (nextSeq < latestSeq) {
          return { ok: false, message: "Superseded by newer snapshot." };
        }
        if (!options.manual && deletedIdsRef.current.has(projectId)) {
          return { ok: false, message: "Project was deleted." };
        }

        const res = await putMotionProject(snapshot);

        // Re-check staleness after async IndexedDB write.
        const postSeq = seqByProjectRef.current.get(projectId) ?? 0;
        if (!res.ok) {
          if (activeProjectIdRef.current === projectId && nextSeq === postSeq) {
            setStatus({ kind: "error", message: res.message });
          }
          return { ok: false, message: res.message };
        }

        if (activeProjectIdRef.current === projectId && nextSeq === postSeq) {
          lastSavedRef.current = snapshot;
          setStatus({ kind: "saved", savedAt: res.value.updatedAt });
        }
        onSavedRef.current?.(res.value);
        return { ok: true, summary: res.value };
      };

      const resultPromise = saveChainRef.current.then(run, run);
      saveChainRef.current = resultPromise.then(
        () => undefined,
        () => undefined,
      );
      return resultPromise;
    },
    [],
  );

  // Schedule debounced autosave whenever committedProject changes relative to lastSavedRef.
  useEffect(() => {
    latestCommittedRef.current = committedProject;
    if (committedProject === lastSavedRef.current) return;
    if (committedProject.id !== activeProjectIdRef.current) return;
    if (deletedIdsRef.current.has(committedProject.id)) return;

    cancelPendingTimer();
    pendingTimerRef.current = setTimeout(() => {
      pendingTimerRef.current = null;
      const snapshot = latestCommittedRef.current;
      if (snapshot === lastSavedRef.current) return;
      if (deletedIdsRef.current.has(snapshot.id)) return;
      void enqueuePersist(snapshot, { manual: false });
    }, debounceMs);

    return () => {
      cancelPendingTimer();
    };
  }, [cancelPendingTimer, committedProject, debounceMs, enqueuePersist]);

  // Flush pending autosave when page is hidden or unloading.
  useEffect(() => {
    const flushIfPending = () => {
      if (pendingTimerRef.current === null) return;
      cancelPendingTimer();
      const snapshot = latestCommittedRef.current;
      if (snapshot !== lastSavedRef.current && !deletedIdsRef.current.has(snapshot.id)) {
        void enqueuePersist(snapshot, { manual: false });
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flushIfPending();
      }
    };

    window.addEventListener("pagehide", flushIfPending);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("pagehide", flushIfPending);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      cancelPendingTimer();
    };
  }, [cancelPendingTimer, enqueuePersist]);

  const flushPendingSave = useCallback(async () => {
    cancelPendingTimer();
    const snapshot = latestCommittedRef.current;
    if (
      snapshot !== lastSavedRef.current &&
      snapshot.id === activeProjectIdRef.current &&
      !deletedIdsRef.current.has(snapshot.id)
    ) {
      await enqueuePersist(snapshot, { manual: false });
    } else {
      await saveChainRef.current;
    }
  }, [cancelPendingTimer, enqueuePersist]);

  const resetBaseline = useCallback(
    (nextProject: MotionProject, alreadySaved = false) => {
      cancelPendingTimer();
      activeProjectIdRef.current = nextProject.id;
      lastSavedRef.current = nextProject;
      latestCommittedRef.current = nextProject;
      setStatus(alreadySaved ? { kind: "saved", savedAt: Date.now() } : { kind: "idle" });
    },
    [cancelPendingTimer],
  );

  const saveNow = useCallback(
    async (project: MotionProject) => {
      cancelPendingTimer();
      activeProjectIdRef.current = project.id;
      latestCommittedRef.current = project;
      return enqueuePersist(project, { manual: true });
    },
    [cancelPendingTimer, enqueuePersist],
  );

  const markDeleted = useCallback(
    (projectId: string) => {
      deletedIdsRef.current.add(projectId);
      const bump = (seqByProjectRef.current.get(projectId) ?? 0) + 1;
      seqByProjectRef.current.set(projectId, bump);
      if (activeProjectIdRef.current === projectId) {
        cancelPendingTimer();
        setStatus({ kind: "idle" });
      }
    },
    [cancelPendingTimer],
  );

  return {
    status,
    resetBaseline,
    flushPendingSave,
    saveNow,
    markDeleted,
  };
}
