import {
  Y_MAX,
  Y_MIN,
  cubic,
  normalize,
  rdp,
  type Anchor,
  type Curve,
  type Pt,
  type V,
} from "./easing";

export type ImportSource =
  | "css-bezier"
  | "css-linear"
  | "css-keyframes"
  | "tailwind"
  | "motion"
  | "gsap"
  | "animejs"
  | "after-effects"
  | "premiere"
  | "json";

export type ImportResult =
  | { ok: true; curve: Curve; source: ImportSource; name?: string }
  | { ok: false; error: string };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const isFiniteVec = (v: unknown): v is V =>
  typeof v === "object" &&
  v !== null &&
  typeof (v as V).x === "number" &&
  typeof (v as V).y === "number" &&
  Number.isFinite((v as V).x) &&
  Number.isFinite((v as V).y);

/** Converts raw (x, y) samples into a clean normalized multi-anchor Bezier Curve (<= maxAnchors). */
function fitCurveFromSamples(samples: Pt[], maxAnchors = 8): Curve | null {
  const valid = samples.filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  if (valid.length < 2) return null;

  const sorted = [...valid].sort((a, b) => a[0] - b[0]);
  const minX = sorted[0][0];
  const maxX = sorted[sorted.length - 1][0];
  const spanX = maxX - minX;
  if (spanX <= 1e-9) return null;

  const startY = sorted[0][1];
  const endY = sorted[sorted.length - 1][1];
  const spanY = endY - startY;

  let yBase = startY;
  let yScale = spanY;
  if (Math.abs(yScale) <= 1e-6) {
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [, y] of sorted) {
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    if (maxY - minY <= 1e-6) {
      return normalize(cubic(0, 0, 1, 1));
    }
    yBase = minY;
    yScale = maxY - minY;
  }

  // Normalize to x in [0, 1] and y in [Y_MIN, Y_MAX], deduplicating close x values.
  const norm: Pt[] = [];
  for (const [rx, ry] of sorted) {
    const x = clamp((rx - minX) / spanX, 0, 1);
    const y = clamp((ry - yBase) / yScale, Y_MIN, Y_MAX);
    const prev = norm[norm.length - 1];
    if (prev && Math.abs(prev[0] - x) < 1e-4) {
      prev[1] = y;
    } else {
      norm.push([x, y]);
    }
  }
  if (norm.length < 2) return null;

  norm[0] = [0, 0];
  norm[norm.length - 1] = [1, 1];

  // Simplify with adaptive RDP so anchor count stays within [2, maxAnchors].
  let simplified = norm;
  if (norm.length > maxAnchors) {
    let lo = 0;
    let hi = 0.5;
    simplified = rdp(norm, 0.01);
    if (simplified.length > maxAnchors) {
      for (let iter = 0; iter < 24; iter++) {
        const mid = (lo + hi) / 2;
        const cand = rdp(norm, mid);
        if (cand.length <= maxAnchors) {
          simplified = cand;
          hi = mid;
        } else {
          lo = mid;
        }
      }
      if (simplified.length > maxAnchors) {
        simplified = rdp(norm, hi);
      }
    }
  }

  // Filter out interior anchors too close in x (< 0.025).
  const spaced: Pt[] = [simplified[0]];
  for (let i = 1; i < simplified.length - 1; i++) {
    const pt = simplified[i];
    if (pt[0] - spaced[spaced.length - 1][0] >= 0.025 && 1 - pt[0] >= 0.025) {
      spaced.push(pt);
    }
  }
  spaced.push(simplified[simplified.length - 1]);

  if (spaced.length === 2) {
    return normalize(cubic(0.33, 0.33, 0.67, 0.67));
  }

  // Catmull-Rom tangent slopes converted to cubic Bezier handles.
  const slopes: number[] = spaced.map((p, k) => {
    if (k === 0) {
      const next = spaced[1];
      return (next[1] - p[1]) / Math.max(1e-4, next[0] - p[0]);
    }
    if (k === spaced.length - 1) {
      const prev = spaced[k - 1];
      return (p[1] - prev[1]) / Math.max(1e-4, p[0] - prev[0]);
    }
    const prev = spaced[k - 1];
    const next = spaced[k + 1];
    return (next[1] - prev[1]) / Math.max(1e-4, next[0] - prev[0]);
  });

  const anchors: Anchor[] = spaced.map(([x, y]) => ({ x, y }));
  for (let k = 0; k < anchors.length - 1; k++) {
    const a = anchors[k];
    const b = anchors[k + 1];
    const dx = b.x - a.x;
    a.o = {
      x: a.x + dx / 3,
      y: clamp(a.y + (slopes[k] * dx) / 3, Y_MIN, Y_MAX),
    };
    b.i = {
      x: b.x - dx / 3,
      y: clamp(b.y - (slopes[k + 1] * dx) / 3, Y_MIN, Y_MAX),
    };
  }

  return normalize(anchors);
}

/** Validates and normalizes a raw JSON anchor array (or `{ curve, name }` wrapper). */
function parseJson(raw: string): ImportResult | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("[") && !trimmed.startsWith("{")) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: "Invalid JSON syntax. Check brackets, quotes, and commas." };
  }

  let list: unknown = parsed;
  let name: string | undefined;
  if (!Array.isArray(parsed) && typeof parsed === "object" && parsed !== null) {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.curve)) {
      list = obj.curve;
      if (typeof obj.name === "string" && obj.name.trim()) name = obj.name.trim();
    }
  }

  if (!Array.isArray(list) || list.length < 2) {
    return { ok: false, error: "JSON curve must be an array of at least 2 anchor points." };
  }

  const anchors: Anchor[] = [];
  for (const item of list) {
    if (!isFiniteVec(item)) {
      return { ok: false, error: "Each JSON anchor must have finite numeric x and y coordinates." };
    }
    const rawAnchor = item as Anchor;
    const anchor: Anchor = { x: rawAnchor.x, y: rawAnchor.y };
    if (rawAnchor.i !== undefined) {
      if (!isFiniteVec(rawAnchor.i)) {
        return { ok: false, error: "Anchor in-handle (i) must have finite x and y coordinates." };
      }
      anchor.i = { x: rawAnchor.i.x, y: rawAnchor.i.y };
    }
    if (rawAnchor.o !== undefined) {
      if (!isFiniteVec(rawAnchor.o)) {
        return { ok: false, error: "Anchor out-handle (o) must have finite x and y coordinates." };
      }
      anchor.o = { x: rawAnchor.o.x, y: rawAnchor.o.y };
    }
    anchors.push(anchor);
  }

  anchors.sort((a, b) => a.x - b.x);
  for (let k = 0; k < anchors.length - 1; k++) {
    const a = anchors[k];
    const b = anchors[k + 1];
    if (!a.o) a.o = { x: a.x + (b.x - a.x) / 3, y: a.y + (b.y - a.y) / 3 };
    if (!b.i) b.i = { x: b.x - (b.x - a.x) / 3, y: b.y - (b.y - a.y) / 3 };
  }

  return { ok: true, curve: normalize(anchors), source: "json", name };
}

function parseCubicBezierExpr(raw: string): Curve | null {
  const m = raw.match(
    /cubic-bezier\(\s*([-+]?\d*\.?\d+)\s*,\s*([-+]?\d*\.?\d+)\s*,\s*([-+]?\d*\.?\d+)\s*,\s*([-+]?\d*\.?\d+)\s*\)/i,
  );
  if (!m) return null;
  const nums = m.slice(1, 5).map(Number);
  if (nums.some((n) => !Number.isFinite(n))) return null;
  const [a, b, c, d] = nums;
  return normalize(cubic(clamp(a, 0, 1), clamp(b, Y_MIN, Y_MAX), clamp(c, 0, 1), clamp(d, Y_MIN, Y_MAX)));
}

function parseLinearExpr(raw: string): Curve | null {
  const m = raw.match(/linear\(\s*([^)]+)\s*\)/i);
  if (!m) return null;

  const tokens = m[1]
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (tokens.length < 2) return null;

  const stops: { y: number; x?: number }[] = [];
  for (const token of tokens) {
    const parts = token.split(/\s+/);
    const y = Number(parts[0]);
    if (!Number.isFinite(y)) return null;

    const pcts: number[] = [];
    for (let i = 1; i < parts.length; i++) {
      if (!parts[i].endsWith("%")) return null;
      const pct = Number(parts[i].slice(0, -1));
      if (!Number.isFinite(pct)) return null;
      pcts.push(pct / 100);
    }

    if (pcts.length === 0) {
      stops.push({ y });
    } else {
      for (const x of pcts) stops.push({ y, x });
    }
  }

  if (stops.length < 2) return null;
  if (stops[0].x === undefined) stops[0].x = 0;
  if (stops[stops.length - 1].x === undefined) stops[stops.length - 1].x = 1;

  // Fill omitted input progress positions evenly per CSS Easing Level 2 spec.
  let i = 0;
  while (i < stops.length) {
    if (stops[i].x !== undefined) {
      i++;
      continue;
    }
    const startIdx = i - 1;
    let endIdx = i + 1;
    while (endIdx < stops.length && stops[endIdx].x === undefined) endIdx++;
    const xStart = stops[startIdx].x!;
    const xEnd = stops[endIdx].x!;
    const steps = endIdx - startIdx;
    for (let k = startIdx + 1; k < endIdx; k++) {
      stops[k].x = xStart + ((xEnd - xStart) * (k - startIdx)) / steps;
    }
    i = endIdx + 1;
  }

  const samples: Pt[] = stops.map((s) => [s.x!, s.y]);
  return fitCurveFromSamples(samples);
}

function parseAfterEffects(raw: string): ImportResult | null {
  const isAe = /Adobe After Effects/i.test(raw) || /^\s*Frame\t/m.test(raw);
  if (!isAe) return null;

  const lines = raw.split(/\r?\n/);
  const rows: number[][] = [];
  let inTable = false;
  let propName: string | undefined;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*Frame(?:\t|\s{2,})/i.test(line)) {
      inTable = true;
      const prev = lines[i - 1]?.trim();
      if (prev && !/Aspect Ratio|Width|Height|Units Per Second/i.test(prev)) {
        const parts = prev.split("\t").filter(Boolean);
        propName = parts[parts.length - 1]?.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      }
      continue;
    }
    if (/End of Keyframe Data/i.test(line)) {
      if (rows.length >= 2) break;
      continue;
    }
    if (!inTable) continue;

    const trimmed = line.trim();
    if (!trimmed) {
      if (rows.length >= 2) break;
      continue;
    }

    const cols = trimmed.split(/\s+/).map(Number);
    if (cols.length >= 2 && cols.every((n) => Number.isFinite(n))) {
      rows.push(cols);
    }
  }

  if (rows.length < 2) {
    return { ok: false, error: "After Effects keyframe block needs at least 2 numeric frame rows." };
  }

  // Pick the value column (index >= 1) with the largest variation so Position X/Y both work.
  const colCount = Math.min(...rows.map((r) => r.length));
  let bestCol = 1;
  let bestRange = -1;
  for (let c = 1; c < colCount; c++) {
    let lo = Infinity;
    let hi = -Infinity;
    for (const r of rows) {
      if (r[c] < lo) lo = r[c];
      if (r[c] > hi) hi = r[c];
    }
    if (hi - lo > bestRange) {
      bestRange = hi - lo;
      bestCol = c;
    }
  }

  const samples: Pt[] = rows.map((r) => [r[0], r[bestCol]]);
  const curve = fitCurveFromSamples(samples);
  if (!curve) {
    return { ok: false, error: "Could not fit a curve from the After Effects keyframe rows." };
  }

  return { ok: true, curve, source: "after-effects", name: propName };
}

function parsePremiere(raw: string): ImportResult | null {
  const isPremiere = /<Keyframes>|<StartKeyframe>|<VideoComponentParam/i.test(raw);
  if (!isPremiere) return null;

  const nameMatch = raw.match(/<Name>\s*([^<]+?)\s*<\/Name>/i);
  const name = nameMatch?.[1]?.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-");

  const kfMatch = raw.match(/<Keyframes>([\s\S]*?)<\/Keyframes>/i);
  const entriesRaw = kfMatch?.[1]?.trim() ?? "";

  const samples: Pt[] = [];
  if (entriesRaw) {
    for (const entry of entriesRaw.split(";")) {
      const trimmed = entry.trim();
      if (!trimmed) continue;
      const parts = trimmed.split(",").map((s) => Number(s.trim()));
      if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
        samples.push([parts[0], parts[1]]);
      }
    }
  }

  if (samples.length < 2) {
    return {
      ok: false,
      error: "Premiere Pro XML must contain a <Keyframes> tag with at least 2 tick,value entries.",
    };
  }

  const curve = fitCurveFromSamples(samples);
  if (!curve) {
    return { ok: false, error: "Could not fit a curve from the Premiere Pro keyframes." };
  }

  return { ok: true, curve, source: "premiere", name };
}

function parseTailwind(raw: string): ImportResult | null {
  const isTailwind =
    /@theme\b/i.test(raw) ||
    /--ease-[a-z0-9_-]+\s*:/i.test(raw) ||
    /\btransitionTimingFunction\b/.test(raw) ||
    /tailwind\.config/i.test(raw);
  if (!isTailwind) return null;

  const nameMatch =
    raw.match(/--ease-([a-z0-9_-]+)\s*:/i) ??
    raw.match(/['"]([a-z0-9_-]+)['"]\s*:\s*['"](?:linear|cubic-bezier)\(/i);
  const name = nameMatch?.[1]?.toLowerCase();

  const linearCurve = parseLinearExpr(raw);
  if (linearCurve) {
    return { ok: true, curve: linearCurve, source: "tailwind", name };
  }
  const bezierCurve = parseCubicBezierExpr(raw);
  if (bezierCurve) {
    return { ok: true, curve: bezierCurve, source: "tailwind", name };
  }

  return {
    ok: false,
    error: "Tailwind snippet found, but no valid linear(...) or cubic-bezier(...) easing expression was detected.",
  };
}

function extractNumericPropValue(block: string): number | null {
  const fnMatch = block.match(
    /(?:translateX|translateY|scale|rotate|skewX|blur)\(\s*([-+]?\d*\.?\d+)/i,
  );
  if (fnMatch) return Number(fnMatch[1]);

  const declMatch = block.match(/(?:opacity|border-radius)\s*:\s*([-+]?\d*\.?\d+)/i);
  if (declMatch) return Number(declMatch[1]);

  return null;
}

function parseCssKeyframes(raw: string): ImportResult | null {
  if (!/@keyframes\b/i.test(raw)) return null;

  const nameMatch = raw.match(/@keyframes\s+([a-zA-Z0-9_-]+)/i);
  const name = nameMatch?.[1]?.toLowerCase();

  const bodyStart = raw.indexOf("{", raw.search(/@keyframes\b/i));
  if (bodyStart === -1) {
    return { ok: false, error: "Malformed @keyframes block: missing opening brace." };
  }

  // Collect matching keyframe stop blocks inside @keyframes { ... }
  const blockRegex = /(from|to|\d+(?:\.\d+)?%)\s*\{([^}]*)\}/gi;
  const stops: { x: number; val: number | null; bezier: [number, number, number, number] | null }[] = [];
  let match: RegExpExecArray | null;
  while ((match = blockRegex.exec(raw.slice(bodyStart + 1))) !== null) {
    const sel = match[1].toLowerCase();
    const x = sel === "from" ? 0 : sel === "to" ? 1 : Number(sel.slice(0, -1)) / 100;
    const body = match[2];
    const val = extractNumericPropValue(body);
    const bezMatch = body.match(
      /animation-timing-function\s*:\s*cubic-bezier\(\s*([-+]?\d*\.?\d+)\s*,\s*([-+]?\d*\.?\d+)\s*,\s*([-+]?\d*\.?\d+)\s*,\s*([-+]?\d*\.?\d+)\s*\)/i,
    );
    const bezier: [number, number, number, number] | null = bezMatch
      ? [Number(bezMatch[1]), Number(bezMatch[2]), Number(bezMatch[3]), Number(bezMatch[4])]
      : null;
    if (Number.isFinite(x)) stops.push({ x: clamp(x, 0, 1), val, bezier });
  }

  if (stops.length < 2) {
    const fallbackBezier = parseCubicBezierExpr(raw);
    if (fallbackBezier) return { ok: true, curve: fallbackBezier, source: "css-keyframes", name };
    const fallbackLinear = parseLinearExpr(raw);
    if (fallbackLinear) return { ok: true, curve: fallbackLinear, source: "css-keyframes", name };
    return { ok: false, error: "CSS @keyframes must define at least two stops (e.g. 0% and 100%)." };
  }

  stops.sort((a, b) => a.x - b.x);

  // If numeric values exist on every stop, reconstruct exact segment cubic-beziers when present!
  const withVals = stops.filter((s): s is { x: number; val: number; bezier: [number, number, number, number] | null } =>
    s.val !== null && Number.isFinite(s.val),
  );

  if (withVals.length === stops.length) {
    const v0 = withVals[0].val;
    const v1 = withVals[withVals.length - 1].val;
    const span = v1 - v0;
    const hasSegmentBeziers = withVals.slice(0, -1).some((s) => s.bezier !== null);

    if (Math.abs(span) > 1e-6 && hasSegmentBeziers && withVals.length <= 12) {
      const anchors: Anchor[] = withVals.map((s, idx) => ({
        x: idx === 0 ? 0 : idx === withVals.length - 1 ? 1 : s.x,
        y: idx === 0 ? 0 : idx === withVals.length - 1 ? 1 : clamp((s.val - v0) / span, Y_MIN, Y_MAX),
      }));

      for (let k = 0; k < anchors.length - 1; k++) {
        const a = anchors[k];
        const b = anchors[k + 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const segBez = withVals[k].bezier;
        if (segBez && Math.abs(dy) >= 1e-4) {
          a.o = { x: a.x + segBez[0] * dx, y: a.y + segBez[1] * dy };
          b.i = { x: a.x + segBez[2] * dx, y: a.y + segBez[3] * dy };
        } else {
          a.o = { x: a.x + dx / 3, y: a.y + dy / 3 };
          b.i = { x: b.x - dx / 3, y: b.y - dy / 3 };
        }
      }
      return { ok: true, curve: normalize(anchors), source: "css-keyframes", name };
    }

    const fitted = fitCurveFromSamples(withVals.map((s) => [s.x, s.val]));
    if (fitted) return { ok: true, curve: fitted, source: "css-keyframes", name };
  }

  const singleBezier = stops[0].bezier;
  if (singleBezier) {
    return {
      ok: true,
      curve: normalize(cubic(singleBezier[0], singleBezier[1], singleBezier[2], singleBezier[3])),
      source: "css-keyframes",
      name,
    };
  }

  return {
    ok: false,
    error: "Could not extract animated values or cubic-bezier() timing from @keyframes.",
  };
}

function parseMotion(raw: string): ImportResult | null {
  const isMotion =
    /motion\/react|framer-motion|<motion\./i.test(raw) ||
    /\bease\s*:\s*\[\s*(?:\[|[-+]?\d)/i.test(raw);
  if (!isMotion) return null;

  // Multi-segment Motion keyframes: times: [...] + ease: [[...], ...] + optional animate values
  const timesMatch = raw.match(/\btimes\s*:\s*\[([^\]]+)\]/i);
  const multiEaseMatch = raw.match(/\bease\s*:\s*\[\s*(\[[\s\S]*?\])\s*\]/i);
  if (timesMatch && multiEaseMatch) {
    const times = timesMatch[1]
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n));
    const segTokens = [...multiEaseMatch[1].matchAll(/\[([^\]]+)\]|["']linear["']/gi)];

    if (times.length >= 2 && segTokens.length === times.length - 1) {
      // Extract numeric values from animate={{ key: [...] }} if available
      const animMatch = raw.match(/animate\s*=\s*\{\{\s*[a-zA-Z0-9_]+\s*:\s*\[([^\]]+)\]/i);
      let ys: number[] | null = null;
      if (animMatch) {
        const rawVals = animMatch[1]
          .split(",")
          .map((s) => {
            const num = s.match(/[-+]?\d*\.?\d+/);
            return num ? Number(num[0]) : NaN;
          })
          .filter((n) => Number.isFinite(n));
        if (rawVals.length === times.length) {
          const v0 = rawVals[0];
          const v1 = rawVals[rawVals.length - 1];
          const span = v1 - v0;
          if (Math.abs(span) > 1e-6) {
            ys = rawVals.map((v, idx) =>
              idx === 0 ? 0 : idx === rawVals.length - 1 ? 1 : clamp((v - v0) / span, Y_MIN, Y_MAX),
            );
          }
        }
      }

      const anchors: Anchor[] = times.map((t, idx) => ({
        x: idx === 0 ? 0 : idx === times.length - 1 ? 1 : clamp(t, 0.02, 0.98),
        y: ys ? ys[idx] : idx === 0 ? 0 : idx === times.length - 1 ? 1 : t,
      }));

      for (let k = 0; k < anchors.length - 1; k++) {
        const a = anchors[k];
        const b = anchors[k + 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const inner = segTokens[k][1];
        if (inner && Math.abs(dy) >= 1e-4) {
          const nums = inner.split(",").map((s) => Number(s.trim()));
          if (nums.length === 4 && nums.every((n) => Number.isFinite(n))) {
            a.o = { x: a.x + nums[0] * dx, y: a.y + nums[1] * dy };
            b.i = { x: a.x + nums[2] * dx, y: a.y + nums[3] * dy };
            continue;
          }
        }
        a.o = { x: a.x + dx / 3, y: a.y + dy / 3 };
        b.i = { x: b.x - dx / 3, y: b.y - dy / 3 };
      }

      return { ok: true, curve: normalize(anchors), source: "motion" };
    }
  }

  // Single cubic-bezier tuple: ease: [x1, y1, x2, y2]
  const tupleMatch = raw.match(
    /\bease\s*:\s*\[\s*([-+]?\d*\.?\d+)\s*,\s*([-+]?\d*\.?\d+)\s*,\s*([-+]?\d*\.?\d+)\s*,\s*([-+]?\d*\.?\d+)\s*\]/i,
  );
  if (tupleMatch) {
    const nums = tupleMatch.slice(1, 5).map(Number);
    if (nums.every((n) => Number.isFinite(n))) {
      const [a, b, c, d] = nums;
      return {
        ok: true,
        curve: normalize(cubic(clamp(a, 0, 1), clamp(b, Y_MIN, Y_MAX), clamp(c, 0, 1), clamp(d, Y_MIN, Y_MAX))),
        source: "motion",
      };
    }
  }

  // Motion cubicBezier(x1, y1, x2, y2) helper
  const cbMatch = raw.match(
    /cubicBezier\(\s*([-+]?\d*\.?\d+)\s*,\s*([-+]?\d*\.?\d+)\s*,\s*([-+]?\d*\.?\d+)\s*,\s*([-+]?\d*\.?\d+)\s*\)/i,
  );
  if (cbMatch) {
    const nums = cbMatch.slice(1, 5).map(Number);
    if (nums.every((n) => Number.isFinite(n))) {
      const [a, b, c, d] = nums;
      return {
        ok: true,
        curve: normalize(cubic(clamp(a, 0, 1), clamp(b, Y_MIN, Y_MAX), clamp(c, 0, 1), clamp(d, Y_MIN, Y_MAX))),
        source: "motion",
      };
    }
  }

  return {
    ok: false,
    error: "Motion snippet detected, but no valid ease: [x1, y1, x2, y2] or times/ease keyframes were found.",
  };
}

function parseGsapPath(pathStr: string): Curve | null {
  const mMatch = pathStr.match(/M\s*([-+]?\d*\.?\d+)[\s,]+([-+]?\d*\.?\d+)/i);
  if (!mMatch) return null;

  const anchors: Anchor[] = [{ x: Number(mMatch[1]), y: Number(mMatch[2]) }];
  const cRegex =
    /C\s*([-+]?\d*\.?\d+)[\s,]+([-+]?\d*\.?\d+)[\s,]+([-+]?\d*\.?\d+)[\s,]+([-+]?\d*\.?\d+)[\s,]+([-+]?\d*\.?\d+)[\s,]+([-+]?\d*\.?\d+)/gi;
  let match: RegExpExecArray | null;
  while ((match = cRegex.exec(pathStr)) !== null) {
    const nums = match.slice(1, 7).map(Number);
    if (nums.some((n) => !Number.isFinite(n))) return null;
    const [x1, y1, x2, y2, ex, ey] = nums;
    const prev = anchors[anchors.length - 1];
    prev.o = { x: x1, y: y1 };
    anchors.push({ x: ex, y: ey, i: { x: x2, y: y2 } });
  }

  if (anchors.length < 2) return null;
  return normalize(anchors);
}

function parseGsap(raw: string): ImportResult | null {
  const isGsap =
    /CustomEase\.create\s*\(/i.test(raw) ||
    /\bgsap\.(?:to|from|fromTo|registerPlugin)\b/i.test(raw) ||
    /M\s*0(?:[\s,]+)0[\s,]+C/i.test(raw);
  if (!isGsap) return null;

  const createMatch = raw.match(/CustomEase\.create\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]+)['"]\s*\)/i);
  const name = createMatch?.[1]?.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-");
  const pathCandidate = createMatch?.[2] ?? raw;

  const curve = parseGsapPath(pathCandidate);
  if (curve) {
    return { ok: true, curve, source: "gsap", name };
  }

  return {
    ok: false,
    error: "GSAP snippet detected, but no valid CustomEase SVG cubic path (M0,0 C...) was found.",
  };
}

function parseAnimeJs(raw: string): ImportResult | null {
  const isAnime =
    /\banimejs\b/i.test(raw) ||
    /\bcubicBezier\s*\(/i.test(raw) ||
    /\banimate\s*\(\s*['"]/i.test(raw);
  if (!isAnime) return null;

  const nameMatch = raw.match(/animate\(\s*['"]\.?([a-z0-9_-]+)['"]/i);
  const name = nameMatch?.[1]?.toLowerCase();

  const cbMatch = raw.match(
    /cubicBezier\(\s*([-+]?\d*\.?\d+)\s*,\s*([-+]?\d*\.?\d+)\s*,\s*([-+]?\d*\.?\d+)\s*,\s*([-+]?\d*\.?\d+)\s*\)/i,
  );
  if (cbMatch) {
    const nums = cbMatch.slice(1, 5).map(Number);
    if (nums.every((n) => Number.isFinite(n))) {
      const [a, b, c, d] = nums;
      return {
        ok: true,
        curve: normalize(cubic(clamp(a, 0, 1), clamp(b, Y_MIN, Y_MAX), clamp(c, 0, 1), clamp(d, Y_MIN, Y_MAX))),
        source: "animejs",
        name,
      };
    }
  }

  const linearCurve = parseLinearExpr(raw);
  if (linearCurve) {
    return { ok: true, curve: linearCurve, source: "animejs", name };
  }

  return {
    ok: false,
    error: "Anime.js snippet detected, but no valid cubicBezier(...) or linear(...) easing was found.",
  };
}

export function parseImportedCurve(raw: string): ImportResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: "Paste CSS, Tailwind, GSAP, Anime.js, After Effects, Premiere Pro XML, or JSON data to import.",
    };
  }

  const jsonResult = parseJson(trimmed);
  if (jsonResult) return jsonResult;

  const aeResult = parseAfterEffects(trimmed);
  if (aeResult) return aeResult;

  const premiereResult = parsePremiere(trimmed);
  if (premiereResult) return premiereResult;

  const motionResult = parseMotion(trimmed);
  if (motionResult) return motionResult;

  const gsapResult = parseGsap(trimmed);
  if (gsapResult) return gsapResult;

  const animeResult = parseAnimeJs(trimmed);
  if (animeResult) return animeResult;

  const tailwindResult = parseTailwind(trimmed);
  if (tailwindResult) return tailwindResult;

  const keyframesResult = parseCssKeyframes(trimmed);
  if (keyframesResult) return keyframesResult;

  const bezierCurve = parseCubicBezierExpr(trimmed);
  if (bezierCurve) {
    return { ok: true, curve: bezierCurve, source: "css-bezier" };
  }

  const linearCurve = parseLinearExpr(trimmed);
  if (linearCurve) {
    return { ok: true, curve: linearCurve, source: "css-linear" };
  }

  return {
    ok: false,
    error:
      "Unrecognized format. Supported: CSS cubic-bezier(), linear(), @keyframes, Tailwind, Motion, GSAP CustomEase, Anime.js, After Effects, Premiere Pro XML, or JSON.",
  };
}
