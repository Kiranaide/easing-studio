import { useMemo, useState } from "react";
import type { HoverCardDocument } from "./hoverCard";
import {
  exportHoverCard,
  HOVER_CARD_EXPORT_FORMATS,
  type HoverCardExportFile,
  type HoverCardExportFormat,
  type HoverCardExportTargetId,
} from "./hoverExport";

export interface HoverCardExportPanelProps {
  doc: HoverCardDocument;
  format: HoverCardExportFormat;
  onFormatChange: (format: HoverCardExportFormat) => void;
  onStatus: (message: string) => void;
}

const secondaryBtn =
  "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors duration-150 hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-100";

const primaryBtn =
  "inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-pink-600 px-3 py-1.5 text-xs font-medium text-white transition-colors duration-150 hover:bg-pink-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:bg-pink-500 dark:text-zinc-950 dark:hover:bg-pink-400";

export async function copyTextToClipboard(text: string): Promise<boolean> {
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

export function triggerFileDownload(file: HoverCardExportFile): void {
  const mime =
    file.language === "css"
      ? "text/css;charset=utf-8"
      : "text/plain;charset=utf-8";
  const blob = new Blob([file.content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function HoverCardExportPanel({ doc, format, onFormatChange, onStatus }: HoverCardExportPanelProps) {
  const bundle = useMemo(() => exportHoverCard(doc, format), [doc, format]);
  const [activeId, setActiveId] = useState<HoverCardExportTargetId>("motion");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const activeFile = bundle.files.find((file) => file.id === activeId) ?? bundle.motionFile;

  const handleCopyFile = async (file: HoverCardExportFile, tag: string = file.id) => {
    const ok = await copyTextToClipboard(file.content);
    if (ok) {
      setCopiedId(tag);
      onStatus(`Copied ${file.filename}`);
      window.setTimeout(() => setCopiedId((prev) => (prev === tag ? null : prev)), 1600);
    } else {
      onStatus(`Could not copy ${file.filename}`);
    }
  };

  const handleDownloadAll = () => {
    bundle.files.forEach((file, index) => {
      window.setTimeout(() => triggerFileDownload(file), index * 120);
    });
    onStatus("Downloaded all export files");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-zinc-50/70 dark:bg-zinc-950/60">
      {/* Quick export actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200/80 bg-white px-4 py-3 dark:border-zinc-800/80 dark:bg-zinc-900">
        <label className="flex items-center gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-300">
          Export format
          <select
            className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 dark:border-zinc-700 dark:bg-zinc-900"
            value={format}
            onChange={(event) => {
              const next = HOVER_CARD_EXPORT_FORMATS.find(({ id }) => id === event.target.value);
              if (!next) return;
              setActiveId("motion");
              setCopiedId(null);
              onFormatChange(next.id);
            }}
          >
            {HOVER_CARD_EXPORT_FORMATS.map(({ id, label }) => (
              <option key={id} value={id}>{label}</option>
            ))}
          </select>
        </label>
        <p className="text-xs text-zinc-600 dark:text-zinc-400">
          To update motion timing, replace{" "}
          <code className="rounded bg-zinc-100 px-1 py-0.5 font-mono text-[11px] text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100">
            {bundle.motionFile.filename}
          </code>
          .
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleCopyFile(bundle.motionFile, "motion-only")}
            className={primaryBtn}
          >
            {copiedId === "motion-only" ? "Copied motion file" : "Copy motion file"}
          </button>
          <button
            type="button"
            onClick={() => {
              triggerFileDownload(bundle.motionFile);
              onStatus(`Downloaded ${bundle.motionFile.filename}`);
            }}
            className={secondaryBtn}
          >
            Download motion file
          </button>
          <button type="button" onClick={handleDownloadAll} className={secondaryBtn}>
            Download all files
          </button>
        </div>
      </div>

      {/* File tabs + active file actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200/80 px-4 py-2.5 dark:border-zinc-800/80">
        <div
          className="inline-flex flex-wrap rounded-lg border border-zinc-200 bg-zinc-100/80 p-0.5 dark:border-zinc-800 dark:bg-zinc-900"
          role="tablist"
          aria-label="Export files"
        >
          {bundle.files.map((file) => {
            const selected = file.id === activeId;
            return (
              <button
                key={file.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveId(file.id)}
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
          <button
            type="button"
            onClick={() => handleCopyFile(activeFile)}
            className={secondaryBtn}
          >
            {copiedId === activeFile.id ? `Copied ${activeFile.filename}` : `Copy ${activeFile.filename}`}
          </button>
          <button
            type="button"
            onClick={() => {
              triggerFileDownload(activeFile);
              onStatus(`Downloaded ${activeFile.filename}`);
            }}
            className={secondaryBtn}
          >
            Download {activeFile.filename}
          </button>
        </div>
      </div>

      <div className="border-b border-zinc-200/60 bg-white/60 px-4 py-1.5 text-[11px] text-zinc-500 dark:border-zinc-800/60 dark:bg-zinc-900/50 dark:text-zinc-400">
        {activeFile.description}
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-4">
        <pre
          aria-label={`${activeFile.filename} source code`}
          className="overflow-x-auto rounded-lg border border-zinc-200 bg-white p-3.5 font-mono text-xs leading-relaxed text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
        >
          <code>{activeFile.content}</code>
        </pre>
      </div>
    </div>
  );
}
