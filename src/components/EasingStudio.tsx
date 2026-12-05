import { useEffect, useId, useMemo, useRef, useState } from "react";
import { CurveEditor } from "./CurveEditor";
import {
  BASIC_PROPS,
  EXPORT_FORMATS,
  FX_PROPS,
  PRESETS,
  PROP_REGISTRY,
  WAVY,
  addPoint,
  flip,
  generate,
  segments,
  toWaapi,
  yAt,
  type Curve,
  type Format,
  type Prop,
  type PropCategory,
} from "./easing";
import { FxDemo, type FxProp } from "./FxDemos";
import { GraphTour, hasSeenTour, markTourSeen } from "./GraphTour";
import { parseImportedCurve } from "./importers";
import { deleteSavedGraph, loadSavedGraphs, saveGraph, type SavedGraph } from "./storage";

const IMPORT_FORMAT_HINTS = [
  "CSS cubic-bezier()",
  "CSS linear()",
  "@keyframes",
  "Tailwind",
  "Motion",
  "GSAP",
  "Anime.js",
  "After Effects",
  "Premiere Pro",
  "JSON",
];

const iconBtn =
  "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors duration-150 hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800/80 dark:hover:text-zinc-100";

const fieldClass =
  "w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-sm text-zinc-900 transition-colors duration-150 placeholder:text-zinc-400 hover:border-zinc-300 focus:border-pink-500 focus:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-500/25 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:border-zinc-700 dark:focus:border-pink-500 dark:focus:bg-zinc-950";

function Thumb({ curve }: { curve: Curve }) {
  const tx = (x: number) => 4 + x * 36;
  const ty = (y: number) => 27 - y * 18;
  const d =
    `M${tx(curve[0].x)} ${ty(curve[0].y)}` +
    segments(curve)
      .map(([, b, c, e]) => `C${tx(b.x)} ${ty(b.y)} ${tx(c.x)} ${ty(c.y)} ${tx(e.x)} ${ty(e.y)}`)
      .join("");
  return (
    <svg width="44" height="32" viewBox="0 0 44 32" aria-hidden="true" className="shrink-0">
      <path d={d} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" />
    </svg>
  );
}

function ReplayIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M3.25 6.5A5 5 0 1 1 4.4 11.4M3.25 3.25v3.25h3.25"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 3.25v9.5M3.25 8h9.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function FlipIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M3.5 5.5h9m0 0L10 3m2.5 2.5L10 8M12.5 10.5h-9m0 0L6 8m-2.5 2.5L6 13"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SaveIcon({ saved }: { saved: boolean }) {
  if (saved) {
    return (
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M3.5 8.5 6.5 11.5 12.5 4.75"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M4 2.75h6.5l2.75 2.75v7.75a1 1 0 0 1-1 1H3.75a1 1 0 0 1-1-1V3.75a1 1 0 0 1 1-1Zm1.5 0v3.5h4.5v-3.5M5.25 13.25V9.5h5.5v3.75"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ImportIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M8 2.75v7m0 0 2.5-2.5M8 9.75 5.5 7.25M3 11.25v1a1.25 1.25 0 0 0 1.25 1.25h7.5A1.25 1.25 0 0 0 13 12.25v-1"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M8 2.75v7.5m0 0 2.75-2.75M8 10.25 5.25 7.5M3 12.75h10"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CopyIcon({ copied }: { copied: boolean }) {
  if (copied) {
    return (
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M3.5 8.5 6.5 11.5 12.5 4.75"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.5" stroke="currentColor" strokeWidth="1.4" />
      <path
        d="M10.5 5.5V4a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5"
        stroke="currentColor"
        strokeWidth="1.4"
      />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="m4.25 4.25 7.5 7.5m0-7.5-7.5 7.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function TourIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.4" />
      <path
        d="M6.4 6.2a1.75 1.75 0 0 1 3.3.8c0 1-1.2 1.3-1.5 1.8-.1.2-.2.4-.2.7"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <circle cx="8" cy="11.5" r="0.8" fill="currentColor" />
    </svg>
  );
}

export default function EasingStudio() {
  const [curve, setCurve] = useState<Curve>(WAVY);
  const [committed, setCommitted] = useState<Curve>(WAVY);
  const [activePreset, setActivePreset] = useState<string | null>("Wavy");
  const [activeSavedId, setActiveSavedId] = useState<string | null>(null);
  const [libraryTab, setLibraryTab] = useState<"examples" | "saved">("examples");
  const [savedGraphs, setSavedGraphs] = useState<SavedGraph[]>(() => loadSavedGraphs());
  const [justSaved, setJustSaved] = useState(false);

  const [format, setFormat] = useState<Format>("linear");
  const [demoView, setDemoView] = useState<"preview" | "scroll" | "code">("preview");
  const [scrollProgress, setScrollProgress] = useState(0);
  const [name, setName] = useState("wavy");
  const [propCategory, setPropCategory] = useState<PropCategory>("basic");
  const [prop, setProp] = useState<Prop>("translateX");
  const [fxProgress, setFxProgress] = useState({ t: 0, y: 0 });
  const [duration, setDuration] = useState(700);
  const [tolerance, setTolerance] = useState(0.003);
  const [copied, setCopied] = useState(false);
  const [replayTick, setReplayTick] = useState(0);
  const [liveStatus, setLiveStatus] = useState("");

  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const [tourOpen, setTourOpen] = useState(() => !hasSeenTour());

  const boxRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const importBtnRef = useRef<HTMLButtonElement>(null);
  const importInputRef = useRef<HTMLTextAreaElement>(null);

  const nameId = useId();
  const durationId = useId();
  const toleranceId = useId();
  const importTitleId = useId();
  const importTextareaId = useId();

  const { code, count } = useMemo(
    () => generate(curve, { name, prop, duration, tolerance }, format),
    [curve, name, prop, duration, tolerance, format],
  );

  // Preview animation: replays on curve commit, setting change, or manual replay.
  useEffect(() => {
    if (demoView !== "preview") return;
    const isFx = PROP_REGISTRY[prop].category === "fx";
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion && replayTick === 0) {
      if (isFx) setFxProgress({ t: 1, y: yAt(committed, 1) });
      return;
    }

    if (isFx) {
      let rafId = 0;
      let holdTimer: number | undefined;
      let startTs = 0;

      const startCycle = () => {
        startTs = 0;
        const tick = (now: number) => {
          if (!startTs) startTs = now;
          const t = Math.min(1, (now - startTs) / duration);
          setFxProgress({ t, y: yAt(committed, t) });
          if (t < 1) {
            rafId = window.requestAnimationFrame(tick);
          } else if (!reducedMotion) {
            holdTimer = window.setTimeout(startCycle, 700);
          }
        };
        rafId = window.requestAnimationFrame(tick);
      };

      holdTimer = window.setTimeout(startCycle, replayTick > 0 ? 0 : 120);
      return () => {
        window.cancelAnimationFrame(rafId);
        window.clearTimeout(holdTimer);
      };
    }

    let anim: Animation | undefined;
    let timer: number | undefined;

    const run = () => {
      const el = boxRef.current;
      if (!el) return;
      anim?.cancel();
      for (const stale of el.getAnimations()) stale.cancel();
      const { frames, easing } = toWaapi(
        committed,
        prop,
        format === "keyframes" ? "keyframes" : "linear",
        tolerance,
      );
      anim = el.animate(frames, { duration, fill: "both", easing });
      if (!reducedMotion) {
        anim.onfinish = () => {
          timer = window.setTimeout(run, 650);
        };
      }
    };

    timer = window.setTimeout(run, replayTick > 0 ? 0 : 120);
    return () => {
      window.clearTimeout(timer);
      anim?.cancel();
      boxRef.current?.getAnimations().forEach((a) => a.cancel());
    };
  }, [committed, prop, duration, tolerance, format, demoView, replayTick]);

  // Modal focus management + Escape key close.
  useEffect(() => {
    if (!importOpen) return;
    importInputRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setImportOpen(false);
        setImportError(null);
        importBtnRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [importOpen]);

  const applyCurve = (next: Curve, presetName: string | null = null, savedId: string | null = null) => {
    setCurve(next);
    setCommitted(next);
    setActivePreset(presetName);
    setActiveSavedId(savedId);
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setLiveStatus("Export code copied to clipboard");
    window.setTimeout(() => setCopied(false), 1400);
  };

  const handleSaveGraph = () => {
    const label = name.trim() || activePreset || `Curve ${savedGraphs.length + 1}`;
    const updated = saveGraph(label, curve);
    setSavedGraphs(updated);
    setActiveSavedId(updated[0]?.id ?? null);
    setActivePreset(null);
    setJustSaved(true);
    setLiveStatus(`Saved curve "${label}"`);
    window.setTimeout(() => setJustSaved(false), 1400);
  };

  const handleDeleteSaved = (id: string, label: string) => {
    const updated = deleteSavedGraph(id);
    setSavedGraphs(updated);
    if (activeSavedId === id) setActiveSavedId(null);
    setLiveStatus(`Deleted saved curve "${label}"`);
  };

  const handleCloseImport = () => {
    setImportOpen(false);
    setImportError(null);
    importBtnRef.current?.focus();
  };

  const handleCloseTour = () => {
    markTourSeen();
    setTourOpen(false);
  };

  const handleOpenTour = () => {
    setImportOpen(false);
    setImportError(null);
    setTourOpen(true);
  };

  const handleImportSubmit = () => {
    const result = parseImportedCurve(importText);
    if (!result.ok) {
      setImportError(result.error);
      return;
    }
    applyCurve(result.curve, null, null);
    if (result.name) setName(result.name);
    setImportText("");
    setImportError(null);
    setImportOpen(false);
    setLiveStatus(`Imported curve from ${result.source}`);
    importBtnRef.current?.focus();
  };

  const handleDownloadPrfpset = () => {
    const slug = (name.trim() || "easing").replace(/[^a-z0-9-]/gi, "-").toLowerCase();
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<PremiereData Version="3">\n${code}\n</PremiereData>\n`;
    const blob = new Blob([xml], { type: "application/xml" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slug}.prfpset`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setLiveStatus(`Downloaded ${slug}.prfpset`);
  };

  const handleAutoScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const maxScroll = el.scrollHeight - el.clientHeight;
    if (maxScroll <= 0) return;
    const target = scrollProgress > 0.85 ? 0 : maxScroll;
    el.scrollTo({ top: target, behavior: "smooth" });
  };

  const scrollEasedY = useMemo(() => yAt(committed, scrollProgress), [committed, scrollProgress]);
  const activePropSpec = PROP_REGISTRY[prop];
  const scrollStyle = useMemo(
    () => ({ [activePropSpec.cssProp]: activePropSpec.formatCss(scrollEasedY) }),
    [activePropSpec, scrollEasedY],
  );

  const activeFormat = EXPORT_FORMATS.find((t) => t.id === format) ?? EXPORT_FORMATS[0];
  const countLabel = `${count} ${activeFormat.unit}`;
  const activeSavedName = savedGraphs.find((g) => g.id === activeSavedId)?.name;
  const headerBadge = activePreset ?? activeSavedName ?? (name.trim() || "custom");

  return (
    <main className="min-h-dvh p-3 sm:p-4 lg:h-dvh lg:overflow-hidden">
      <div className="mx-auto h-full max-w-[1440px] rounded-2xl border border-zinc-200/90 bg-zinc-50/75 p-2.5 shadow-xs sm:p-3 dark:border-zinc-800/90 dark:bg-zinc-900/40">
        <div className="grid h-full grid-cols-1 gap-2.5 sm:gap-3 lg:grid-cols-[minmax(0,1.45fr)_minmax(380px,1fr)]">
          {/* LEFT COLUMN: DEMO */}
          <section
            data-tour="demo-panel"
            aria-labelledby="demo-heading"
            className="flex min-h-[440px] flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900 lg:min-h-0"
          >
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200/80 px-4 py-3 dark:border-zinc-800/80">
              <div className="flex items-center gap-2.5">
                <h1 id="demo-heading" className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                  Demo
                </h1>
                <span className="max-w-[180px] truncate rounded-md bg-zinc-100 px-2 py-0.5 font-mono text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                  {headerBadge}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <div
                  className="inline-flex rounded-lg border border-zinc-200 bg-zinc-100/80 p-0.5 dark:border-zinc-800 dark:bg-zinc-950"
                  role="tablist"
                  aria-label="Demo view mode"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={demoView === "preview"}
                    onClick={() => setDemoView("preview")}
                    className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${
                      demoView === "preview"
                        ? "bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                        : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                    }`}
                  >
                    Stage
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={demoView === "scroll"}
                    onClick={() => setDemoView("scroll")}
                    className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${
                      demoView === "scroll"
                        ? "bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                        : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                    }`}
                  >
                    Scroll
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={demoView === "code"}
                    onClick={() => setDemoView("code")}
                    className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${
                      demoView === "code"
                        ? "bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                        : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                    }`}
                  >
                    Code
                  </button>
                </div>

                {demoView === "preview" ? (
                  <button
                    type="button"
                    onClick={() => setReplayTick((t) => t + 1)}
                    className={iconBtn}
                    title="Replay animation"
                  >
                    <ReplayIcon />
                    <span>Replay</span>
                  </button>
                ) : null}

                {demoView === "scroll" ? (
                  <button
                    type="button"
                    onClick={handleAutoScroll}
                    className={iconBtn}
                    title="Scroll through track"
                  >
                    <ReplayIcon />
                    <span>{scrollProgress > 0.85 ? "Top" : "Scroll"}</span>
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-pink-600 px-3 py-1.5 text-xs font-medium text-white transition-colors duration-150 hover:bg-pink-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:bg-pink-500 dark:text-zinc-950 dark:hover:bg-pink-400"
                >
                  <CopyIcon copied={copied} />
                  <span>{copied ? "Copied" : "Copy"}</span>
                </button>
              </div>
            </header>

            {demoView === "preview" ? (
              <div
                key={prop}
                className="studio-stage-grid relative flex flex-1 flex-col items-center justify-center overflow-hidden bg-zinc-50/70 p-6 text-zinc-400/75 dark:bg-zinc-950/70 dark:text-zinc-600/50"
              >
                {prop === "translateX" ? (
                  <div className="relative flex w-full max-w-[360px] flex-col items-center">
                    <div className="relative h-24 w-[312px]">
                      <div
                        aria-hidden="true"
                        className="absolute left-9 top-1/2 h-px w-[240px] -translate-y-1/2 bg-zinc-300 dark:bg-zinc-700"
                      />
                      <div
                        aria-hidden="true"
                        className="absolute left-0 top-1/2 size-18 -translate-y-1/2 rounded-2xl border border-dashed border-zinc-300 bg-white/40 dark:border-zinc-700 dark:bg-zinc-900/40"
                      />
                      <div
                        aria-hidden="true"
                        className="absolute left-[240px] top-1/2 size-18 -translate-y-1/2 rounded-2xl border border-dashed border-pink-500/45 bg-pink-500/5"
                      />
                      <div
                        ref={boxRef}
                        className="absolute left-0 top-1/2 size-18 -translate-y-1/2 rounded-2xl bg-pink-600 shadow-md shadow-pink-600/20 dark:bg-pink-500 dark:shadow-pink-500/20"
                      />
                    </div>
                    <div
                      aria-hidden="true"
                      className="mt-3 flex w-[312px] justify-between px-4 font-mono text-[11px] text-zinc-500 dark:text-zinc-400"
                    >
                      <span>0px</span>
                      <span>240px</span>
                    </div>
                  </div>
                ) : null}

                {prop === "translateY" ? (
                  <div className="relative flex items-center gap-4">
                    <div className="relative h-[212px] w-24">
                      <div
                        aria-hidden="true"
                        className="absolute left-1/2 top-9 h-[140px] w-px -translate-x-1/2 bg-zinc-300 dark:bg-zinc-700"
                      />
                      <div
                        aria-hidden="true"
                        className="absolute left-1/2 top-0 size-18 -translate-x-1/2 rounded-2xl border border-dashed border-zinc-300 bg-white/40 dark:border-zinc-700 dark:bg-zinc-900/40"
                      />
                      <div
                        aria-hidden="true"
                        className="absolute left-1/2 top-[140px] size-18 -translate-x-1/2 rounded-2xl border border-dashed border-pink-500/45 bg-pink-500/5"
                      />
                      <div
                        ref={boxRef}
                        className="absolute left-1/2 top-0 size-18 -translate-x-1/2 rounded-2xl bg-pink-600 shadow-md shadow-pink-600/20 dark:bg-pink-500 dark:shadow-pink-500/20"
                      />
                    </div>
                    <div
                      aria-hidden="true"
                      className="flex h-[212px] flex-col justify-between py-6 font-mono text-[11px] text-zinc-500 dark:text-zinc-400"
                    >
                      <span>0px</span>
                      <span>140px</span>
                    </div>
                  </div>
                ) : null}

                {prop === "scale" ? (
                  <div className="relative flex flex-col items-center">
                    <div className="relative flex size-52 items-center justify-center">
                      <div
                        aria-hidden="true"
                        className="absolute size-[128px] rounded-2xl border border-dashed border-pink-500/45 bg-pink-500/5"
                      />
                      <div
                        aria-hidden="true"
                        className="absolute size-20 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700"
                      />
                      <div
                        ref={boxRef}
                        className="size-20 rounded-2xl bg-pink-600 shadow-md shadow-pink-600/20 dark:bg-pink-500 dark:shadow-pink-500/20"
                      />
                    </div>
                    <span aria-hidden="true" className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      1.0× → 1.6×
                    </span>
                  </div>
                ) : null}

                {prop === "rotate" ? (
                  <div className="relative flex flex-col items-center">
                    <div className="relative flex size-52 items-center justify-center">
                      <div
                        aria-hidden="true"
                        className="absolute size-36 rounded-full border border-dashed border-zinc-300 dark:border-zinc-700"
                      />
                      <div
                        ref={boxRef}
                        className="relative flex size-24 items-start justify-center rounded-2xl bg-pink-600 pt-2.5 shadow-md shadow-pink-600/20 dark:bg-pink-500 dark:shadow-pink-500/20"
                      >
                        <span className="h-3 w-1.5 rounded-full bg-white/90 dark:bg-zinc-950/90" />
                      </div>
                    </div>
                    <span aria-hidden="true" className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      0° → 90°
                    </span>
                  </div>
                ) : null}

                {prop === "opacity" ? (
                  <div className="relative flex flex-col items-center">
                    <div className="relative flex size-44 items-center justify-center">
                      <div
                        aria-hidden="true"
                        className="studio-checkerboard absolute size-28 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700"
                      />
                      <div
                        ref={boxRef}
                        className="relative size-28 rounded-2xl bg-pink-600 shadow-md shadow-pink-600/20 dark:bg-pink-500 dark:shadow-pink-500/20"
                      />
                    </div>
                    <span aria-hidden="true" className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      0% → 100%
                    </span>
                  </div>
                ) : null}

                {prop === "borderRadius" ? (
                  <div className="relative flex flex-col items-center">
                    <div className="relative flex size-48 items-center justify-center">
                      <div
                        aria-hidden="true"
                        className="absolute size-24 border border-dashed border-zinc-300 dark:border-zinc-700"
                      />
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute z-10 size-24 rounded-full border border-dashed border-white/60 dark:border-zinc-950/60"
                      />
                      <div
                        ref={boxRef}
                        className="size-24 bg-pink-600 shadow-md shadow-pink-600/20 dark:bg-pink-500 dark:shadow-pink-500/20"
                      />
                    </div>
                    <span aria-hidden="true" className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      0px → 48px
                    </span>
                  </div>
                ) : null}

                {prop === "skewX" ? (
                  <div className="relative flex flex-col items-center">
                    <div className="relative flex size-48 items-center justify-center">
                      <div
                        aria-hidden="true"
                        className="absolute size-24 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700"
                      />
                      <div
                        ref={boxRef}
                        className="flex size-24 items-center justify-center gap-2 rounded-2xl bg-pink-600 shadow-md shadow-pink-600/20 dark:bg-pink-500 dark:shadow-pink-500/20"
                      >
                        <span className="h-10 w-1 rounded-full bg-white/85 dark:bg-zinc-950/85" />
                        <span className="h-10 w-1 rounded-full bg-white/85 dark:bg-zinc-950/85" />
                        <span className="h-10 w-1 rounded-full bg-white/85 dark:bg-zinc-950/85" />
                      </div>
                    </div>
                    <span aria-hidden="true" className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      0° → 24°
                    </span>
                  </div>
                ) : null}

                {prop === "blur" ? (
                  <div className="relative flex flex-col items-center">
                    <div className="relative flex size-48 items-center justify-center">
                      <div
                        aria-hidden="true"
                        className="absolute size-28 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700"
                      />
                      <div
                        ref={boxRef}
                        className="flex size-24 items-center justify-center rounded-2xl bg-pink-600 font-mono text-2xl font-semibold tracking-tight text-white shadow-md shadow-pink-600/20 dark:bg-pink-500 dark:text-zinc-950 dark:shadow-pink-500/20"
                      >
                        Aa
                      </div>
                    </div>
                    <span aria-hidden="true" className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      0px → 12px
                    </span>
                  </div>
                ) : null}

                {prop === "clipMask" ? (
                  <div className="relative flex flex-col items-center">
                    <div className="relative flex h-36 w-72 items-center justify-center overflow-hidden rounded-2xl">
                      <div
                        aria-hidden="true"
                        className="absolute inset-0 rounded-2xl border border-dashed border-zinc-300 bg-white/40 dark:border-zinc-700 dark:bg-zinc-900/40"
                      />
                      <div
                        ref={boxRef}
                        className="flex h-full w-full flex-col justify-between rounded-2xl bg-pink-600 p-5 text-white shadow-md shadow-pink-600/20 will-change-[clip-path] dark:bg-pink-500 dark:text-zinc-950 dark:shadow-pink-500/20"
                      >
                        <span className="font-mono text-[11px] uppercase tracking-widest opacity-80">
                          clip-path reveal
                        </span>
                        <span className="text-xl font-semibold tracking-tight">Curtain Mask</span>
                      </div>
                    </div>
                    <span aria-hidden="true" className="mt-3 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      inset(0 100% 0 0) → inset(0 0 0 0)
                    </span>
                  </div>
                ) : null}

                {prop === "textRise" ? (
                  <div className="relative flex flex-col items-center">
                    <div className="relative overflow-hidden border-b border-dashed border-pink-500/60 px-4 py-2">
                      <div
                        ref={boxRef}
                        className="text-3xl font-semibold tracking-tight text-zinc-900 sm:text-4xl dark:text-zinc-100"
                      >
                        Easing Studio
                      </div>
                    </div>
                    <span aria-hidden="true" className="mt-3 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      masked baseline rise · 110% → 0%
                    </span>
                  </div>
                ) : null}

                {prop === "textTracking" ? (
                  <div className="relative flex flex-col items-center">
                    <div className="relative flex min-w-[260px] items-center justify-center rounded-xl border border-dashed border-zinc-300 px-6 py-5 dark:border-zinc-700">
                      <div
                        ref={boxRef}
                        className="font-mono text-2xl font-semibold uppercase text-pink-600 dark:text-pink-400"
                      >
                        MOTION
                      </div>
                    </div>
                    <span aria-hidden="true" className="mt-3 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      letter-spacing · 0.32em → -0.02em
                    </span>
                  </div>
                ) : null}

                {prop === "flipY" ? (
                  <div className="relative flex flex-col items-center">
                    <div className="relative flex size-48 items-center justify-center">
                      <div
                        aria-hidden="true"
                        className="absolute size-28 rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700"
                      />
                      <div
                        ref={boxRef}
                        className="flex size-24 items-center justify-center rounded-2xl bg-pink-600 font-mono text-lg font-semibold text-white shadow-md shadow-pink-600/20 dark:bg-pink-500 dark:text-zinc-950 dark:shadow-pink-500/20"
                      >
                        3D
                      </div>
                    </div>
                    <span aria-hidden="true" className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      rotateY · 0° → 180°
                    </span>
                  </div>
                ) : null}
                {activePropSpec.category === "fx" ? (
                  <FxDemo
                    prop={prop as FxProp}
                    curve={committed}
                    t={fxProgress.t}
                    y={fxProgress.y}
                  />
                ) : null}
              </div>
            ) : demoView === "scroll" ? (
              <div
                ref={scrollContainerRef}
                aria-label="Scroll-driven easing preview"
                onScroll={(e) => {
                  const el = e.currentTarget;
                  const max = el.scrollHeight - el.clientHeight;
                  setScrollProgress(max > 0 ? Math.min(1, Math.max(0, el.scrollTop / max)) : 0);
                }}
                className="studio-stage-grid relative min-h-0 flex-1 overflow-y-auto bg-zinc-50/70 text-zinc-400/75 dark:bg-zinc-950/70 dark:text-zinc-600/50"
              >
                <div className="relative h-[320%]">
                  <div className="sticky top-0 flex h-[360px] flex-col items-center justify-between p-6 lg:h-[calc(100dvh-160px)]">
                    <div className="flex w-full max-w-md items-center justify-between gap-3 rounded-lg border border-zinc-200/90 bg-white/90 px-3 py-2 font-mono text-[11px] tabular-nums text-zinc-600 backdrop-blur-xs dark:border-zinc-800 dark:bg-zinc-900/90 dark:text-zinc-300">
                      <span>scroll t = {scrollProgress.toFixed(2)}</span>
                      <div className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                        <div
                          className="h-full rounded-full bg-pink-600 dark:bg-pink-500"
                          style={{ width: `${Math.min(100, Math.max(0, scrollEasedY * 100))}%` }}
                        />
                      </div>
                      <span>y(t) = {scrollEasedY.toFixed(2)}</span>
                    </div>

                    <div className="flex flex-1 items-center justify-center">
                      {activePropSpec.category === "fx" ? (
                        <FxDemo
                          prop={prop as FxProp}
                          curve={committed}
                          t={scrollProgress}
                          y={scrollEasedY}
                        />
                      ) : prop === "textRise" ? (
                        <div className="overflow-hidden border-b border-dashed border-pink-500/60 px-4 py-2">
                          <div
                            style={scrollStyle}
                            className="text-3xl font-semibold tracking-tight text-zinc-900 sm:text-4xl dark:text-zinc-100"
                          >
                            Easing Studio
                          </div>
                        </div>
                      ) : prop === "textTracking" ? (
                        <div
                          style={scrollStyle}
                          className="font-mono text-3xl font-semibold uppercase text-pink-600 dark:text-pink-400"
                        >
                          MOTION
                        </div>
                      ) : prop === "clipMask" ? (
                        <div className="relative flex h-36 w-72 items-center justify-center">
                          <div
                            aria-hidden="true"
                            className="absolute inset-0 rounded-2xl border border-dashed border-zinc-300 bg-white/40 dark:border-zinc-700 dark:bg-zinc-900/40"
                          />
                          <div
                            style={scrollStyle}
                            className="flex h-full w-full flex-col justify-between rounded-2xl bg-pink-600 p-5 text-white shadow-md dark:bg-pink-500 dark:text-zinc-950"
                          >
                            <span className="font-mono text-[11px] uppercase tracking-widest opacity-80">
                              scroll mask
                            </span>
                            <span className="text-xl font-semibold tracking-tight">Curtain Reveal</span>
                          </div>
                        </div>
                      ) : (
                        <div
                          style={scrollStyle}
                          className="flex size-24 items-center justify-center rounded-2xl bg-pink-600 font-mono text-sm font-semibold text-white shadow-md shadow-pink-600/20 dark:bg-pink-500 dark:text-zinc-950 dark:shadow-pink-500/20"
                        >
                          {activePropSpec.label}
                        </div>
                      )}
                    </div>

                    <p className="font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      Scroll inside this stage to scrub the easing curve (0% → 100%)
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col bg-zinc-50/70 p-4 dark:bg-zinc-950/70">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Export format">
                    {EXPORT_FORMATS.map((t) => {
                      const active = format === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setFormat(t.id)}
                          className={`cursor-pointer rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${
                            active
                              ? "border-pink-600 bg-pink-600 text-white dark:border-pink-500 dark:bg-pink-500 dark:text-zinc-950"
                              : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 hover:text-zinc-950 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:text-zinc-100"
                          }`}
                        >
                          {t.label}
                        </button>
                      );
                    })}
                  </div>

                  {format === "premiere" ? (
                    <button
                      type="button"
                      onClick={handleDownloadPrfpset}
                      className={iconBtn}
                    >
                      <DownloadIcon />
                      <span>Download .prfpset</span>
                    </button>
                  ) : null}
                </div>
                <pre className="min-h-0 flex-1 overflow-auto rounded-lg border border-zinc-200 bg-white p-3.5 font-mono text-[12.5px] leading-relaxed text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
                  <code>{code}</code>
                </pre>
              </div>
            )}

            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200/80 px-4 py-2.5 text-xs text-zinc-500 dark:border-zinc-800/80 dark:text-zinc-400">
              <div className="flex items-center gap-2 font-mono tabular-nums">
                <span className="text-zinc-700 dark:text-zinc-300">{activeFormat.label}</span>
                <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">
                  ·
                </span>
                <span>{countLabel}</span>
                <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">
                  ·
                </span>
                <span>{duration}ms</span>
              </div>
              <span className="sr-only" aria-live="polite">
                {liveStatus}
              </span>
              <button
                type="button"
                onClick={() => setDemoView(demoView === "preview" ? "code" : "preview")}
                className="cursor-pointer font-medium text-zinc-600 underline-offset-4 transition-colors hover:text-zinc-950 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:text-zinc-400 dark:hover:text-zinc-100"
              >
                {demoView === "preview" ? "Inspect code" : "Back to stage"}
              </button>
            </footer>
          </section>

          {/* RIGHT COLUMN: GRAPH (TOP) + PROPS (BOTTOM) */}
          <div className="grid min-h-0 grid-rows-[minmax(0,1.35fr)_auto] gap-2.5 sm:gap-3">
            {/* TOP-RIGHT: GRAPH */}
            <section
              aria-labelledby="graph-heading"
              className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
            >
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200/80 px-3.5 py-2.5 dark:border-zinc-800/80">
                <div className="flex items-center gap-2">
                  <h2 id="graph-heading" className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                    Graph
                  </h2>
                  <button
                    type="button"
                    onClick={handleOpenTour}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-600 transition-colors duration-150 hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:bg-zinc-800/80 dark:hover:text-zinc-100"
                    title="Start interactive graph tour"
                  >
                    <TourIcon />
                    <span>Tour</span>
                  </button>
                </div>
                <div data-tour="graph-actions" className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    className={iconBtn}
                    onClick={handleSaveGraph}
                    title="Save current curve to browser storage"
                  >
                    <SaveIcon saved={justSaved} />
                    <span>{justSaved ? "Saved" : "Save"}</span>
                  </button>
                  <button
                    ref={importBtnRef}
                    type="button"
                    className={iconBtn}
                    onClick={() => {
                      if (tourOpen) {
                        markTourSeen();
                        setTourOpen(false);
                      }
                      setImportError(null);
                      setImportOpen(true);
                    }}
                    title="Import curve from Tailwind, CSS, After Effects, or Premiere Pro"
                  >
                    <ImportIcon />
                    <span>Import</span>
                  </button>
                  <button
                    type="button"
                    className={iconBtn}
                    onClick={() => applyCurve(addPoint(curve))}
                    title="Split widest segment"
                  >
                    <PlusIcon />
                    <span>Add</span>
                  </button>
                  <button
                    type="button"
                    className={iconBtn}
                    onClick={() => applyCurve(flip(curve))}
                    title="Flip curve horizontally and vertically"
                  >
                    <FlipIcon />
                    <span>Flip</span>
                  </button>
                </div>
              </header>

              {/* Presets / Saved Switcher & Strip */}
              <div data-tour="graph-library" className="border-b border-zinc-200/60 dark:border-zinc-800/60">
                <div className="flex items-center justify-between px-3 pt-2">
                  <div
                    className="inline-flex rounded-md border border-zinc-200 bg-zinc-100/80 p-0.5 dark:border-zinc-800 dark:bg-zinc-950"
                    role="tablist"
                    aria-label="Curve library"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={libraryTab === "examples"}
                      onClick={() => setLibraryTab("examples")}
                      className={`cursor-pointer rounded px-2 py-0.5 text-[11px] font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${
                        libraryTab === "examples"
                          ? "bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                          : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                      }`}
                    >
                      Examples ({PRESETS.length})
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={libraryTab === "saved"}
                      onClick={() => setLibraryTab("saved")}
                      className={`cursor-pointer rounded px-2 py-0.5 text-[11px] font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${
                        libraryTab === "saved"
                          ? "bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                          : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                      }`}
                    >
                      Saved ({savedGraphs.length})
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto px-3 py-2">
                  {libraryTab === "examples" ? (
                    PRESETS.map((p) => {
                      const isActive = activePreset === p.name;
                      return (
                        <button
                          key={p.name}
                          type="button"
                          title={p.name}
                          aria-pressed={isActive}
                          onClick={() => {
                            applyCurve(p.curve, p.name, null);
                            setName(p.name.toLowerCase().replace(/\s+/g, "-"));
                          }}
                          className={`flex shrink-0 cursor-pointer flex-col items-center gap-0.5 rounded-lg border px-2 py-1 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${
                            isActive
                              ? "border-pink-500 bg-pink-50 text-pink-700 dark:border-pink-500/80 dark:bg-pink-500/15 dark:text-pink-300"
                              : "border-zinc-200 bg-zinc-50/70 text-zinc-600 hover:border-zinc-300 hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-200"
                          }`}
                        >
                          <Thumb curve={p.curve} />
                          <span className="max-w-[66px] truncate text-[10px] font-medium leading-tight">
                            {p.name}
                          </span>
                        </button>
                      );
                    })
                  ) : savedGraphs.length === 0 ? (
                    <p className="py-2 text-xs text-zinc-500 dark:text-zinc-400">
                      No saved curves yet. Click <span className="font-medium text-zinc-700 dark:text-zinc-300">Save</span> above to store the current curve.
                    </p>
                  ) : (
                    savedGraphs.map((item) => {
                      const isActive = activeSavedId === item.id;
                      return (
                        <div key={item.id} className="group relative shrink-0">
                          <button
                            type="button"
                            title={item.name}
                            aria-pressed={isActive}
                            onClick={() => {
                              applyCurve(item.curve, null, item.id);
                              setName(item.name.toLowerCase().replace(/\s+/g, "-"));
                            }}
                            className={`flex cursor-pointer flex-col items-center gap-0.5 rounded-lg border px-2.5 py-1 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${
                              isActive
                                ? "border-pink-500 bg-pink-50 text-pink-700 dark:border-pink-500/80 dark:bg-pink-500/15 dark:text-pink-300"
                                : "border-zinc-200 bg-zinc-50/70 text-zinc-600 hover:border-zinc-300 hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-200"
                            }`}
                          >
                            <Thumb curve={item.curve} />
                            <span className="max-w-[68px] truncate text-[10px] font-medium leading-tight">
                              {item.name}
                            </span>
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete saved curve ${item.name}`}
                            title={`Delete ${item.name}`}
                            onClick={() => handleDeleteSaved(item.id, item.name)}
                            className="absolute -right-1 -top-1 flex size-4 cursor-pointer items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-500 opacity-0 shadow-xs transition-opacity hover:border-pink-500 hover:text-pink-600 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-pink-500 group-hover:opacity-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-pink-500 dark:hover:text-pink-400"
                          >
                            <CloseIcon />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <div data-tour="graph-canvas" className="flex min-h-[240px] flex-1 items-center justify-center p-1.5">
                <CurveEditor
                  curve={curve}
                  onChange={(next) => {
                    setCurve(next);
                    setActivePreset(null);
                    setActiveSavedId(null);
                  }}
                  onCommit={setCommitted}
                  className="h-full w-full"
                />
              </div>

              <p className="border-t border-zinc-200/60 px-3.5 py-2 text-xs text-zinc-500 dark:border-zinc-800/60 dark:text-zinc-400">
                Drag anchors &amp; handles · Double-click graph to add · Right-click anchor to delete
              </p>
            </section>

            {/* BOTTOM-RIGHT: PROPS */}
            <section
              data-tour="props-panel"
              aria-labelledby="props-heading"
              className="flex flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
            >
              <header className="flex items-center justify-between gap-2 border-b border-zinc-200/80 px-4 py-2.5 dark:border-zinc-800/80">
                <h2 id="props-heading" className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                  Props
                </h2>
                <span className="font-mono text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                  {prop}
                </span>
              </header>

              <div className="space-y-3 p-4">
                {/* Animated properties grouped by Basic (12) and Text & SVG (5) */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                      Property
                    </span>
                    <div
                      className="inline-flex rounded-md border border-zinc-200 bg-zinc-100/80 p-0.5 dark:border-zinc-800 dark:bg-zinc-950"
                      role="tablist"
                      aria-label="Property category"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={propCategory === "basic"}
                        onClick={() => {
                          setPropCategory("basic");
                          if (PROP_REGISTRY[prop].category !== "basic") setProp("translateX");
                        }}
                        className={`cursor-pointer rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                          propCategory === "basic"
                            ? "bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                            : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                        }`}
                      >
                        Basic ({BASIC_PROPS.length})
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={propCategory === "fx"}
                        onClick={() => {
                          setPropCategory("fx");
                          if (PROP_REGISTRY[prop].category !== "fx") setProp("splitText");
                        }}
                        className={`cursor-pointer rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                          propCategory === "fx"
                            ? "bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                            : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                        }`}
                      >
                        Text &amp; SVG ({FX_PROPS.length})
                      </button>
                    </div>
                  </div>
                  <div
                    className={`grid gap-1 rounded-lg border border-zinc-200 bg-zinc-100/80 p-1 dark:border-zinc-800 dark:bg-zinc-950 ${
                      propCategory === "basic" ? "grid-cols-4" : "grid-cols-3"
                    }`}
                    role="group"
                    aria-label="Animated property"
                  >
                    {(propCategory === "basic" ? BASIC_PROPS : FX_PROPS).map((opt) => {
                      const active = prop === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setProp(opt.id)}
                          className={`cursor-pointer truncate rounded-md px-1.5 py-1.5 text-[11px] font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${
                            active
                              ? "bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                              : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Name + Duration row */}
                <div className="grid grid-cols-2 gap-3">
                  <label htmlFor={nameId} className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Name</span>
                    <input
                      id={nameId}
                      type="text"
                      className={`${fieldClass} font-mono`}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="wavy"
                    />
                  </label>

                  <label htmlFor={durationId} className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Duration (ms)</span>
                    <input
                      id={durationId}
                      type="number"
                      min={100}
                      max={5000}
                      step={50}
                      className={`${fieldClass} font-mono tabular-nums`}
                      value={duration}
                      onChange={(e) => setDuration(Math.max(100, Number(e.target.value) || 700))}
                    />
                  </label>
                </div>

                {/* Tolerance slider */}
                <label htmlFor={toleranceId} className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-500 dark:text-zinc-400">Tolerance</span>
                    <span className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                      {tolerance.toFixed(4)} <span className="text-zinc-400 dark:text-zinc-500">({countLabel})</span>
                    </span>
                  </div>
                  <input
                    id={toleranceId}
                    type="range"
                    min={0.0005}
                    max={0.02}
                    step={0.0005}
                    value={tolerance}
                    onChange={(e) => setTolerance(Number(e.target.value))}
                    className="h-2 w-full cursor-pointer accent-pink-600 dark:accent-pink-500"
                  />
                </label>
              </div>
            </section>
          </div>
        </div>
      </div>

      {/* IMPORT CURVE MODAL */}
      {importOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/50 p-4 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleCloseImport();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={importTitleId}
            className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-zinc-900"
          >
            <header className="flex items-center justify-between border-b border-zinc-200/80 px-5 py-3.5 dark:border-zinc-800/80">
              <h2 id={importTitleId} className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                Import Curve
              </h2>
              <button
                type="button"
                aria-label="Close import dialog"
                onClick={handleCloseImport}
                className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 focus-visible:outline-2 focus-visible:outline-pink-500 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
              >
                <CloseIcon />
              </button>
            </header>

            <div className="space-y-3 p-5">
              <div className="flex flex-wrap gap-1.5" aria-label="Supported formats">
                {IMPORT_FORMAT_HINTS.map((hint) => (
                  <span
                    key={hint}
                    className="rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 font-mono text-[11px] text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400"
                  >
                    {hint}
                  </span>
                ))}
              </div>

              <label htmlFor={importTextareaId} className="block">
                <span className="sr-only">Paste easing code or keyframe data</span>
                <textarea
                  ref={importInputRef}
                  id={importTextareaId}
                  rows={8}
                  value={importText}
                  onChange={(e) => {
                    setImportText(e.target.value);
                    if (importError) setImportError(null);
                  }}
                  placeholder={`Paste CSS, Tailwind, Motion, GSAP CustomEase, Anime.js, After Effects Keyframe Data, or Premiere Pro XML...`}
                  className={`${fieldClass} resize-y font-mono text-xs leading-relaxed`}
                />
              </label>

              {importError ? (
                <p
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
                >
                  {importError}
                </p>
              ) : null}
            </div>

            <footer className="flex items-center justify-end gap-2 border-t border-zinc-200/80 px-5 py-3.5 dark:border-zinc-800/80">
              <button type="button" onClick={handleCloseImport} className={iconBtn}>
                Cancel
              </button>
              <button
                type="button"
                onClick={handleImportSubmit}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-pink-600 px-3.5 py-1.5 text-xs font-medium text-white transition-colors duration-150 hover:bg-pink-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:bg-pink-500 dark:text-zinc-950 dark:hover:bg-pink-400"
              >
                Import Curve
              </button>
            </footer>
          </div>
        </div>
      ) : null}
      <GraphTour open={tourOpen} onClose={handleCloseTour} />
    </main>
  );
}
