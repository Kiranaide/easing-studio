import { useEffect, useId, useState } from "react";
import {
  DEFAULT_HOVER_CARD_IMAGE_SRC,
  HOVER_CARD_EASE_OPTIONS,
  HOVER_CARD_LIMITS,
  type HoverCardDocument,
} from "./hoverCard";

export interface HoverCardInspectorProps {
  doc: HoverCardDocument;
  onUpdate: (updater: (prev: HoverCardDocument) => HoverCardDocument) => void;
  onReset: () => void;
}

const inputClass =
  "w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 font-mono text-xs text-zinc-900 transition-colors duration-150 placeholder:text-zinc-400 hover:border-zinc-300 focus:border-pink-500 focus:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-500/25 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:border-zinc-700 dark:focus:border-pink-500";

const textInputClass =
  "w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs text-zinc-900 transition-colors duration-150 placeholder:text-zinc-400 hover:border-zinc-300 focus:border-pink-500 focus:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-pink-500/25 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100 dark:hover:border-zinc-700 dark:focus:border-pink-500";

const labelClass = "block text-[11px] font-medium text-zinc-600 dark:text-zinc-400";

interface NumericFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onCommit: (next: number) => void;
}

function NumericField({
  label,
  value,
  min,
  max,
  step = 1,
  suffix,
  onCommit,
}: NumericFieldProps) {
  const id = useId();
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [value, focused]);

  return (
    <div className="space-y-1">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type="number"
          min={min}
          max={max}
          step={step}
          value={draft}
          onFocus={() => setFocused(true)}
          onChange={(event) => {
            const raw = event.target.value;
            setDraft(raw);
            if (raw.trim() === "") return;
            const parsed = Number(raw);
            if (Number.isFinite(parsed)) {
              onCommit(parsed);
            }
          }}
          onBlur={() => {
            setFocused(false);
            const parsed = Number(draft);
            if (draft.trim() !== "" && Number.isFinite(parsed)) {
              onCommit(parsed);
            } else {
              setDraft(String(value));
            }
          }}
          className={suffix ? `${inputClass} pr-8` : inputClass}
        />
        {suffix ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 font-mono text-[10px] text-zinc-400 dark:text-zinc-500"
          >
            {suffix}
          </span>
        ) : null}
      </div>
    </div>
  );
}

interface EaseSelectProps {
  label: string;
  value: string;
  onChange: (ease: string) => void;
}

function EaseSelect({ label, value, onChange }: EaseSelectProps) {
  const id = useId();
  const hasOption = HOVER_CARD_EASE_OPTIONS.some((opt) => opt.value === value);

  return (
    <div className="space-y-1">
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={textInputClass}
      >
        {!hasOption ? <option value={value}>{value}</option> : null}
        {HOVER_CARD_EASE_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function HoverCardInspector({ doc, onUpdate, onReset }: HoverCardInspectorProps) {
  const imageUrlId = useId();
  const imageAltId = useId();
  const descriptionId = useId();

  const isDefaultImage = doc.content.imageSrc === DEFAULT_HOVER_CARD_IMAGE_SRC;
  const [imageUrlDraft, setImageUrlDraft] = useState(isDefaultImage ? "" : doc.content.imageSrc);

  useEffect(() => {
    setImageUrlDraft(doc.content.imageSrc === DEFAULT_HOVER_CARD_IMAGE_SRC ? "" : doc.content.imageSrc);
  }, [doc.content.imageSrc]);

  return (
    <section
      aria-labelledby="hover-inspector-heading"
      className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"
    >
      <header className="flex items-center justify-between gap-2 border-b border-zinc-200/80 px-4 py-3 dark:border-zinc-800/80">
        <h2
          id="hover-inspector-heading"
          className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100"
        >
          Inspector
        </h2>
        <button
          type="button"
          onClick={onReset}
          className="inline-flex cursor-pointer items-center rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 transition-colors duration-150 hover:border-zinc-300 hover:bg-zinc-50 hover:text-zinc-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
        >
          Reset to defaults
        </button>
      </header>

      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        {/* Timing & Growth */}
        <fieldset className="space-y-3">
          <legend className="text-xs font-semibold tracking-wide text-zinc-900 uppercase dark:text-zinc-100">
            Timing &amp; Growth
          </legend>

          <div className="grid grid-cols-2 gap-2.5">
            <NumericField
              label="Duration (ms)"
              value={doc.durationMs}
              min={HOVER_CARD_LIMITS.durationMs.min}
              max={HOVER_CARD_LIMITS.durationMs.max}
              step={HOVER_CARD_LIMITS.durationMs.step}
              suffix="ms"
              onCommit={(durationMs) => onUpdate((prev) => ({ ...prev, durationMs }))}
            />
            <NumericField
              label="Checkpoint at (%)"
              value={Math.round(doc.growth.checkpoint.at * 100)}
              min={Math.round(HOVER_CARD_LIMITS.checkpointAt.min * 100)}
              max={Math.round(HOVER_CARD_LIMITS.checkpointAt.max * 100)}
              step={1}
              suffix="%"
              onCommit={(pct) =>
                onUpdate((prev) => ({
                  ...prev,
                  growth: {
                    ...prev.growth,
                    checkpoint: { ...prev.growth.checkpoint, at: pct / 100 },
                  },
                }))
              }
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <NumericField
              label="Start width"
              value={doc.growth.start.width}
              min={HOVER_CARD_LIMITS.width.min}
              max={HOVER_CARD_LIMITS.width.max}
              step={HOVER_CARD_LIMITS.width.step}
              suffix="px"
              onCommit={(width) =>
                onUpdate((prev) => ({
                  ...prev,
                  growth: { ...prev.growth, start: { ...prev.growth.start, width } },
                }))
              }
            />
            <NumericField
              label="Start height"
              value={doc.growth.start.height}
              min={HOVER_CARD_LIMITS.height.min}
              max={HOVER_CARD_LIMITS.height.max}
              step={HOVER_CARD_LIMITS.height.step}
              suffix="px"
              onCommit={(height) =>
                onUpdate((prev) => ({
                  ...prev,
                  growth: { ...prev.growth, start: { ...prev.growth.start, height } },
                }))
              }
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <NumericField
              label="Checkpoint width"
              value={doc.growth.checkpoint.width}
              min={HOVER_CARD_LIMITS.width.min}
              max={HOVER_CARD_LIMITS.width.max}
              step={HOVER_CARD_LIMITS.width.step}
              suffix="px"
              onCommit={(width) =>
                onUpdate((prev) => ({
                  ...prev,
                  growth: { ...prev.growth, checkpoint: { ...prev.growth.checkpoint, width } },
                }))
              }
            />
            <NumericField
              label="Checkpoint height"
              value={doc.growth.checkpoint.height}
              min={HOVER_CARD_LIMITS.height.min}
              max={HOVER_CARD_LIMITS.height.max}
              step={HOVER_CARD_LIMITS.height.step}
              suffix="px"
              onCommit={(height) =>
                onUpdate((prev) => ({
                  ...prev,
                  growth: { ...prev.growth, checkpoint: { ...prev.growth.checkpoint, height } },
                }))
              }
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <NumericField
              label="End width"
              value={doc.growth.end.width}
              min={HOVER_CARD_LIMITS.width.min}
              max={HOVER_CARD_LIMITS.width.max}
              step={HOVER_CARD_LIMITS.width.step}
              suffix="px"
              onCommit={(width) =>
                onUpdate((prev) => ({
                  ...prev,
                  growth: { ...prev.growth, end: { ...prev.growth.end, width } },
                }))
              }
            />
            <NumericField
              label="End height"
              value={doc.growth.end.height}
              min={HOVER_CARD_LIMITS.height.min}
              max={HOVER_CARD_LIMITS.height.max}
              step={HOVER_CARD_LIMITS.height.step}
              suffix="px"
              onCommit={(height) =>
                onUpdate((prev) => ({
                  ...prev,
                  growth: { ...prev.growth, end: { ...prev.growth.end, height } },
                }))
              }
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <EaseSelect
              label="Growth ease in"
              value={doc.growth.easeIn}
              onChange={(easeIn) =>
                onUpdate((prev) => ({ ...prev, growth: { ...prev.growth, easeIn } }))
              }
            />
            <EaseSelect
              label="Growth ease out"
              value={doc.growth.easeOut}
              onChange={(easeOut) =>
                onUpdate((prev) => ({ ...prev, growth: { ...prev.growth, easeOut } }))
              }
            />
          </div>
        </fieldset>

        <hr className="border-zinc-200/80 dark:border-zinc-800/80" />

        {/* Reveal track */}
        <fieldset className="space-y-3">
          <legend className="text-xs font-semibold tracking-wide text-zinc-900 uppercase dark:text-zinc-100">
            Description Reveal
          </legend>

          <div className="grid grid-cols-2 gap-2.5">
            <NumericField
              label="Reveal start (%)"
              value={Math.round(doc.reveal.start * 100)}
              min={0}
              max={95}
              step={1}
              suffix="%"
              onCommit={(pct) =>
                onUpdate((prev) => ({
                  ...prev,
                  reveal: { ...prev.reveal, start: pct / 100 },
                }))
              }
            />
            <NumericField
              label="Reveal end (%)"
              value={Math.round(doc.reveal.end * 100)}
              min={5}
              max={100}
              step={1}
              suffix="%"
              onCommit={(pct) =>
                onUpdate((prev) => ({
                  ...prev,
                  reveal: { ...prev.reveal, end: pct / 100 },
                }))
              }
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <NumericField
              label="Reveal offset Y"
              value={doc.reveal.offsetY}
              min={HOVER_CARD_LIMITS.offsetY.min}
              max={HOVER_CARD_LIMITS.offsetY.max}
              step={HOVER_CARD_LIMITS.offsetY.step}
              suffix="px"
              onCommit={(offsetY) =>
                onUpdate((prev) => ({ ...prev, reveal: { ...prev.reveal, offsetY } }))
              }
            />
            <EaseSelect
              label="Reveal ease"
              value={doc.reveal.ease}
              onChange={(ease) =>
                onUpdate((prev) => ({ ...prev, reveal: { ...prev.reveal, ease } }))
              }
            />
          </div>
        </fieldset>

        <hr className="border-zinc-200/80 dark:border-zinc-800/80" />

        {/* Content */}
        <fieldset className="space-y-3">
          <legend className="text-xs font-semibold tracking-wide text-zinc-900 uppercase dark:text-zinc-100">
            Content
          </legend>

          <div className="space-y-1">
            <label htmlFor={descriptionId} className={labelClass}>
              Description
            </label>
            <textarea
              id={descriptionId}
              rows={3}
              value={doc.content.description}
              onChange={(event) =>
                onUpdate((prev) => ({
                  ...prev,
                  content: { ...prev.content, description: event.target.value },
                }))
              }
              className={`${textInputClass} resize-y`}
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor={imageUrlId} className={labelClass}>
                Image URL
              </label>
              {!isDefaultImage ? (
                <button
                  type="button"
                  onClick={() => {
                    setImageUrlDraft("");
                    onUpdate((prev) => ({
                      ...prev,
                      content: { ...prev.content, imageSrc: DEFAULT_HOVER_CARD_IMAGE_SRC },
                    }));
                  }}
                  className="cursor-pointer text-[11px] font-medium text-pink-600 hover:underline dark:text-pink-400"
                >
                  Use default artwork
                </button>
              ) : null}
            </div>
            <input
              id={imageUrlId}
              type="text"
              value={imageUrlDraft}
              placeholder="Default artwork (or https://...)"
              onChange={(event) => {
                const next = event.target.value;
                setImageUrlDraft(next);
                onUpdate((prev) => ({
                  ...prev,
                  content: {
                    ...prev.content,
                    imageSrc: next.trim() === "" ? DEFAULT_HOVER_CARD_IMAGE_SRC : next,
                  },
                }));
              }}
              className={textInputClass}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor={imageAltId} className={labelClass}>
              Image alt text
            </label>
            <input
              id={imageAltId}
              type="text"
              value={doc.content.imageAlt}
              onChange={(event) =>
                onUpdate((prev) => ({
                  ...prev,
                  content: { ...prev.content, imageAlt: event.target.value },
                }))
              }
              className={textInputClass}
            />
          </div>
        </fieldset>

        <hr className="border-zinc-200/80 dark:border-zinc-800/80" />

        {/* Container style */}
        <fieldset className="space-y-3">
          <legend className="text-xs font-semibold tracking-wide text-zinc-900 uppercase dark:text-zinc-100">
            Container Style
          </legend>

          <div className="grid grid-cols-3 gap-2.5">
            <NumericField
              label="Padding"
              value={doc.style.padding}
              min={HOVER_CARD_LIMITS.padding.min}
              max={HOVER_CARD_LIMITS.padding.max}
              step={HOVER_CARD_LIMITS.padding.step}
              suffix="px"
              onCommit={(padding) =>
                onUpdate((prev) => ({ ...prev, style: { ...prev.style, padding } }))
              }
            />
            <NumericField
              label="Gap"
              value={doc.style.gap}
              min={HOVER_CARD_LIMITS.gap.min}
              max={HOVER_CARD_LIMITS.gap.max}
              step={HOVER_CARD_LIMITS.gap.step}
              suffix="px"
              onCommit={(gap) =>
                onUpdate((prev) => ({ ...prev, style: { ...prev.style, gap } }))
              }
            />
            <NumericField
              label="Border radius"
              value={doc.style.borderRadius}
              min={HOVER_CARD_LIMITS.borderRadius.min}
              max={HOVER_CARD_LIMITS.borderRadius.max}
              step={HOVER_CARD_LIMITS.borderRadius.step}
              suffix="px"
              onCommit={(borderRadius) =>
                onUpdate((prev) => ({ ...prev, style: { ...prev.style, borderRadius } }))
              }
            />
          </div>
        </fieldset>
      </div>
    </section>
  );
}
