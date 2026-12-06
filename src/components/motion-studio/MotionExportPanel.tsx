import { useEffect, useMemo, useState } from "react";
import type { MotionProject } from "./motionDocument";
import {
  exportMotionComposition,
  MOTION_EXPORT_FORMATS,
  MOTION_EXPORT_TRIGGERS,
  toKebabCaseName,
  type MotionExportFile,
  type MotionExportFileId,
  type MotionExportFormat,
  type MotionExportTrigger,
} from "./motionExport";
import { createZipBlob } from "./motionExportZip";

export interface MotionExportPanelProps {
  project: MotionProject;
  initialCompId: string;
  format: MotionExportFormat;
  onFormatChange: (format: MotionExportFormat) => void;
  onStatus: (message: string) => void;
}

const selectCls =
  "w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-2 text-xs font-medium text-zinc-900 transition-colors hover:border-zinc-300 focus:border-pink-500 focus:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-500/20 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:border-zinc-700 dark:focus:bg-zinc-950";

const secondaryBtn =
  "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors duration-150 hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-100";

const primaryBtn =
  "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-pink-600 px-3 py-2 text-xs font-semibold text-white shadow-xs transition-colors duration-150 hover:bg-pink-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:bg-pink-500 dark:text-zinc-950 dark:hover:bg-pink-400";

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  }
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadExportFile(file: MotionExportFile): void {
  const leafName = file.filename.split("/").pop() ?? file.filename;
  if (file.binaryBytes) {
    const blob = new Blob([file.binaryBytes as BlobPart], { type: "application/octet-stream" });
    triggerBlobDownload(blob, leafName);
    return;
  }
  const mime =
    file.language === "css"
      ? "text/css;charset=utf-8"
      : file.language === "html"
        ? "text/html;charset=utf-8"
        : file.language === "svg"
          ? "image/svg+xml;charset=utf-8"
          : "text/plain;charset=utf-8";
  const blob = new Blob([file.content], { type: mime });
  triggerBlobDownload(blob, leafName);
}

function formatByteSize(file: MotionExportFile): string {
  const bytes = file.binaryBytes
    ? file.binaryBytes.byteLength
    : new TextEncoder().encode(file.content).byteLength;
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export function MotionExportPanel({
  project,
  initialCompId,
  format,
  onFormatChange,
  onStatus,
}: MotionExportPanelProps) {
  const compositions = useMemo(() => {
    const list = Object.values(project.compositions);
    return list.sort((a, b) => {
      if (a.id === project.rootCompositionId) return -1;
      if (b.id === project.rootCompositionId) return 1;
      return a.name.localeCompare(b.name);
    });
  }, [project.compositions, project.rootCompositionId]);

  const [selectedCompId, setSelectedCompId] = useState(initialCompId);
  const [trigger, setTrigger] = useState<MotionExportTrigger>("mount");
  const [inlineAssets, setInlineAssets] = useState(false);

  const effectiveCompId = project.compositions[selectedCompId]
    ? selectedCompId
    : project.compositions[initialCompId]
      ? initialCompId
      : project.rootCompositionId;

  const activeComp =
    project.compositions[effectiveCompId] ?? project.compositions[project.rootCompositionId];

  useEffect(() => {
    if (project.compositions[initialCompId]) {
      setSelectedCompId(initialCompId);
    }
  }, [initialCompId, project.compositions]);

  const bundle = useMemo(
    () =>
      exportMotionComposition(project, effectiveCompId, format, {
        trigger,
        inlineAssets,
      }),
    [effectiveCompId, format, inlineAssets, project, trigger],
  );

  const [activeFileId, setActiveFileId] = useState<MotionExportFileId>(bundle.primaryFile.id);
  const [copiedTag, setCopiedTag] = useState<string | null>(null);

  const activeFile = bundle.files.find((f) => f.id === activeFileId) ?? bundle.primaryFile;
  const lineCount = useMemo(
    () => (activeFile.binaryBytes ? 0 : activeFile.content.split("\n").length),
    [activeFile],
  );

  const handleCopy = async (file: MotionExportFile, tag: string = file.id) => {
    const ok = await copyText(file.content);
    if (ok) {
      setCopiedTag(tag);
      onStatus(`Copied ${file.filename}`);
      window.setTimeout(() => setCopiedTag((prev) => (prev === tag ? null : prev)), 1600);
    } else {
      onStatus(`Could not copy ${file.filename}`);
    }
  };

  const handleDownloadZip = () => {
    const zipBlob = createZipBlob(
      bundle.files.map((file) => ({
        filename: file.filename,
        content: file.binaryBytes ?? file.content,
      })),
    );
    const zipName = `${toKebabCaseName(bundle.componentName)}-${format}.zip`;
    triggerBlobDownload(zipBlob, zipName);
    onStatus(`Downloaded ${zipName} (${bundle.files.length} files)`);
  };

  return (
    <section
      aria-label="Export Motion Component"
      data-testid="motion-export-panel"
      className="flex min-h-0 flex-1 flex-col bg-zinc-50/70 lg:flex-row dark:bg-zinc-950"
    >
      {/* Left Column: Export Settings & Bundle Actions */}
      <aside className="flex w-full shrink-0 flex-col justify-between gap-4 border-b border-zinc-200/80 bg-white p-4 lg:w-76 lg:overflow-y-auto lg:border-r lg:border-b-0 dark:border-zinc-800/80 dark:bg-zinc-950">
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
                Export Settings
              </h2>
              <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                Production-ready analytical code
              </p>
            </div>
            {activeComp ? (
              <span className="shrink-0 rounded-md bg-zinc-100 px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">
                {activeComp.width}×{activeComp.height}
              </span>
            ) : null}
          </div>

          <div className="space-y-3">
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                Composition
              </span>
              <select
                aria-label="Export composition target"
                data-testid="export-comp-select"
                value={effectiveCompId}
                onChange={(e) => {
                  setSelectedCompId(e.target.value);
                  setCopiedTag(null);
                }}
                className={selectCls}
              >
                {compositions.map((comp) => {
                  const kindTag = comp.id === project.rootCompositionId ? "Root" : "Precomp";
                  return (
                    <option key={comp.id} value={comp.id}>
                      {comp.name} ({kindTag} · {comp.layers.length} layers · {comp.durationMs}ms)
                    </option>
                  );
                })}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                Format
              </span>
              <select
                aria-label="Export component format"
                data-testid="export-format-select"
                value={format}
                onChange={(e) => {
                  const next = MOTION_EXPORT_FORMATS.find((f) => f.id === e.target.value);
                  if (!next) return;
                  setActiveFileId(next.id === "html" ? "html" : "component");
                  setCopiedTag(null);
                  onFormatChange(next.id);
                }}
                className={selectCls}
              >
                {MOTION_EXPORT_FORMATS.map(({ id, label }) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>

            {format !== "html" ? (
              <>
                <label className="block space-y-1">
                  <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
                    Playback Trigger
                  </span>
                  <select
                    aria-label="Export playback trigger"
                    data-testid="export-trigger-select"
                    value={trigger}
                    onChange={(e) => {
                      setTrigger(e.target.value as MotionExportTrigger);
                      setCopiedTag(null);
                    }}
                    className={selectCls}
                  >
                    {MOTION_EXPORT_TRIGGERS.map(({ id, label }) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-zinc-200/80 bg-zinc-50/70 p-2.5 transition-colors hover:border-zinc-300 dark:border-zinc-800/80 dark:bg-zinc-900/50 dark:hover:border-zinc-700">
                  <input
                    type="checkbox"
                    data-testid="export-inline-assets-toggle"
                    checked={inlineAssets}
                    onChange={(e) => {
                      setInlineAssets(e.target.checked);
                      setCopiedTag(null);
                    }}
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 cursor-pointer rounded border-zinc-300 accent-pink-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:border-zinc-700 dark:accent-pink-500"
                  />
                  <span className="min-w-0">
                    <span className="block text-xs font-medium text-zinc-800 dark:text-zinc-200">
                      Inline assets
                    </span>
                    <span className="block text-[11px] leading-snug text-zinc-500 dark:text-zinc-400">
                      Embed images as data URIs instead of extracting to assets/
                    </span>
                  </span>
                </label>
              </>
            ) : null}
          </div>

          {/* Diagnostics */}
          {bundle.diagnostics.length > 0 ? (
            <div
              role="status"
              aria-live="polite"
              data-testid="export-diagnostics"
              className="space-y-1.5"
            >
              {bundle.diagnostics.map((item, index) => (
                <div
                  key={index}
                  className={`rounded-lg border px-2.5 py-2 text-[11px] leading-relaxed ${
                    item.level === "warning"
                      ? "border-amber-300/70 bg-amber-50/80 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
                      : "border-zinc-200/80 bg-zinc-50 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/70 dark:text-zinc-400"
                  }`}
                >
                  {item.message}
                </div>
              ))}
            </div>
          ) : null}
        </div>

        {/* Bundle Primary Actions */}
        <div className="space-y-2 border-t border-zinc-200/80 pt-3 dark:border-zinc-800/80">
          {bundle.files.length > 1 ? (
            <button
              type="button"
              data-testid="export-download-zip"
              onClick={handleDownloadZip}
              className={`${primaryBtn} w-full`}
            >
              Download ZIP ({bundle.files.length})
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                downloadExportFile(bundle.primaryFile);
                onStatus(`Downloaded ${bundle.primaryFile.filename}`);
              }}
              className={`${primaryBtn} w-full`}
            >
              Download {bundle.primaryFile.filename}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleCopy(bundle.primaryFile, "primary")}
            className={`${secondaryBtn} w-full`}
          >
            {copiedTag === "primary"
              ? `Copied ${bundle.primaryFile.filename}`
              : `Copy ${bundle.primaryFile.filename}`}
          </button>
        </div>
      </aside>

      {/* Right Column: Code Explorer */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Unified File Tabs + Active File Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200/80 bg-white/90 px-4 py-2.5 dark:border-zinc-800/80 dark:bg-zinc-950/90">
          <div
            className="inline-flex flex-wrap rounded-lg border border-zinc-200/80 bg-zinc-100/80 p-0.5 dark:border-zinc-800 dark:bg-zinc-900"
            role="tablist"
            aria-label="Exported component files"
          >
            {bundle.files.map((file) => {
              const selected = file.id === activeFile.id;
              return (
                <button
                  key={file.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveFileId(file.id)}
                  className={`cursor-pointer rounded-md px-2.5 py-1 font-mono text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 ${
                    selected
                      ? "bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                      : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
                  }`}
                >
                  {file.filename}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden font-mono text-[11px] tabular-nums text-zinc-500 sm:inline dark:text-zinc-400">
              {formatByteSize(activeFile)}
              {lineCount > 0 ? ` · ${lineCount} lines` : ""}
            </span>
            {!activeFile.binaryBytes ? (
              <button
                type="button"
                onClick={() => void handleCopy(activeFile)}
                className={secondaryBtn}
              >
                {copiedTag === activeFile.id
                  ? `Copied ${activeFile.filename}`
                  : `Copy ${activeFile.filename}`}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => {
                downloadExportFile(activeFile);
                onStatus(`Downloaded ${activeFile.filename}`);
              }}
              className={secondaryBtn}
            >
              Download {activeFile.filename}
            </button>
          </div>
        </div>

        {/* File Description Strip */}
        <div className="flex items-center justify-between gap-2 border-b border-zinc-200/60 bg-zinc-50/80 px-4 py-1.5 text-[11px] text-zinc-500 dark:border-zinc-800/60 dark:bg-zinc-900/40 dark:text-zinc-400">
          <span className="truncate">{activeFile.description}</span>
          <span className="shrink-0 rounded bg-zinc-200/70 px-1.5 py-0.5 font-mono text-[10px] uppercase text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
            {activeFile.language}
          </span>
        </div>

        {/* Code Viewer */}
        <div className="min-h-0 flex-1 overflow-auto p-4">
          <div className="overflow-hidden rounded-xl border border-zinc-200/90 bg-white shadow-xs dark:border-zinc-800/90 dark:bg-zinc-900/70">
            <pre
              data-testid="motion-export-code"
              aria-label={`${activeFile.filename} source code`}
              className="overflow-x-auto p-4 font-mono text-xs leading-relaxed text-zinc-800 dark:text-zinc-200"
            >
              <code>{activeFile.content}</code>
            </pre>
          </div>
        </div>
      </div>
    </section>
  );
}
