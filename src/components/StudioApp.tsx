import { useEffect, useState } from "react";
import EasingStudio from "./EasingStudio";
import { HoverCardStudio } from "./hover-card/HoverCardStudio";
import { MotionStudio } from "./motion-studio/MotionStudio";

type StudioMode = "easing" | "hover-card" | "motion-studio";

const HOVER_CARD_HASH = "#hover-card";
const MOTION_STUDIO_HASH = "#motion-studio";

function readInitialMode(): StudioMode {
  if (typeof window === "undefined") return "easing";
  if (window.location.hash === HOVER_CARD_HASH) return "hover-card";
  if (window.location.hash === MOTION_STUDIO_HASH) return "motion-studio";
  return "easing";
}

export function StudioApp() {
  const [mode, setMode] = useState<StudioMode>(readInitialMode);

  useEffect(() => {
    const onHashChange = () => {
      setMode(readInitialMode());
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const selectMode = (next: StudioMode) => {
    setMode(next);
    if (typeof window === "undefined") return;
    const nextHash =
      next === "hover-card"
        ? HOVER_CARD_HASH
        : next === "motion-studio"
          ? MOTION_STUDIO_HASH
          : "";
    if (window.location.hash !== nextHash) {
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${window.location.search}${nextHash}`,
      );
    }
  };

  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh lg:overflow-hidden">
      <header className="shrink-0 border-b border-zinc-200/80 bg-white/85 px-3 py-2 backdrop-blur-xs sm:px-4 dark:border-zinc-800/80 dark:bg-zinc-950/85">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-pink-600 text-[10px] font-semibold text-white dark:bg-pink-500 dark:text-zinc-950"
            >
              E
            </span>
            <span className="text-xs font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
              Easing Studio
            </span>
          </div>

          <nav aria-label="Studio workspace">
            <div className="inline-flex rounded-lg border border-zinc-200 bg-zinc-100/80 p-0.5 dark:border-zinc-800 dark:bg-zinc-900">
              <button
                type="button"
                aria-current={mode === "easing" ? "page" : undefined}
                onClick={() => selectMode("easing")}
                className={`cursor-pointer rounded-md px-3 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${
                  mode === "easing"
                    ? "bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                    : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                }`}
              >
                Easing Curve
              </button>
              <button
                type="button"
                aria-current={mode === "hover-card" ? "page" : undefined}
                onClick={() => selectMode("hover-card")}
                className={`cursor-pointer rounded-md px-3 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${
                  mode === "hover-card"
                    ? "bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                    : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                }`}
              >
                Hover Card
              </button>
              <button
                type="button"
                aria-current={mode === "motion-studio" ? "page" : undefined}
                onClick={() => selectMode("motion-studio")}
                className={`cursor-pointer rounded-md px-3 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${
                  mode === "motion-studio"
                    ? "bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                    : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                }`}
              >
                Motion Studio
              </button>
            </div>
          </nav>
        </div>
      </header>

      {mode === "easing" ? (
        <EasingStudio />
      ) : mode === "hover-card" ? (
        <HoverCardStudio />
      ) : (
        <MotionStudio />
      )}
    </div>
  );
}

export default StudioApp;
