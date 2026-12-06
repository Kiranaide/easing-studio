import { PRESETS, yAt } from "../easing";
import {
  DEFAULT_HOVER_CARD_DOCUMENT,
  deleteGrowthKeyframe,
  deleteRevealKeyframe,
  editorCurveToHoverCurve,
  insertGrowthKeyframeAt,
  insertRevealKeyframeAt,
  migrateLegacyHoverCardDocument,
  moveGrowthKeyframe,
  moveRevealKeyframe,
  toHoverMotionConfig,
  updateGrowthKeyframeValue,
  updateIntervalCurve,
  updateRevealKeyframeValue,
  updateRevealWindow,
  upsertGrowthKeyframeAt,
  upsertRevealKeyframeAt,
  type LegacyHoverCardDocument,
} from "./hoverCard";
import {
  commitDiscreteChange,
  commitGesture,
  createHoverCardHistory,
  getActiveDocument,
  previewGesture,
  redoHistory,
  undoHistory,
} from "./hoverCardHistory";
import { parseStoredHoverCardPayload } from "./hoverCardStorage";
import { curveFromSlice } from "./hoverCurveSlice";
import {
  evalGsapPresetEase,
  evalHoverMotionCurve,
  sampleHoverMotion,
  sampleHoverMotionSeries,
} from "./hoverMotionSampler";
import { sampleHoverExportFrames } from "./sampleHoverExportFrames";

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

function assertClose(actual: number, expected: number, eps: number, label: string): void {
  if (!Number.isFinite(actual) || Math.abs(actual - expected) > eps) {
    throw new Error(`${label}: expected ${expected} ± ${eps}, got ${actual}`);
  }
}

function runTest(name: string, fn: () => void): void {
  try {
    fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (error) {
    failed++;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${error instanceof Error ? error.message : String(error)}`);
  }
}

console.log("Running Hover Card behavioral tests...");

runTest("Legacy v1 storage payload migrates with identical motion & independent reveal timing", () => {
  const legacy: LegacyHoverCardDocument = {
    content: {
      imageSrc: "https://example.com/card.jpg",
      imageAlt: "Legacy card",
      description: "Legacy description",
    },
    style: { padding: 16, gap: 18, borderRadius: 20 },
    durationMs: 800,
    growth: {
      start: { width: 200, height: 210 },
      checkpoint: { width: 310, height: 260, at: 0.4 },
      end: { width: 380, height: 350 },
      easeIn: "power2.out",
      easeOut: "back.out(1.4)",
    },
    reveal: {
      start: 0.5,
      end: 0.9,
      ease: "power3.out",
      offsetY: 16,
    },
  };

  const rawV1 = JSON.stringify({ version: 1, document: legacy });
  const migrated = parseStoredHoverCardPayload(rawV1);
  assert(migrated !== null, "Expected v1 payload to parse");

  const doc = migrated!;
  assert(doc.durationMs === 800, "durationMs preserved");
  assert(doc.growth.length === 3, "growth migrated to 3 keyframes");
  assert(doc.growth[0].at === 0 && doc.growth[0].width === 200 && doc.growth[0].height === 210, "growth start");
  assert(doc.growth[1].at === 0.4 && doc.growth[1].width === 310 && doc.growth[1].height === 260, "growth mid");
  assert(doc.growth[2].at === 1 && doc.growth[2].width === 380 && doc.growth[2].height === 350, "growth end");
  assert(doc.reveal.start === 0.5 && doc.reveal.end === 0.9, "reveal window preserved");

  const cfg = toHoverMotionConfig(doc);
  // Before reveal window: holds initial hidden reveal values
  const s0 = sampleHoverMotion(cfg, 0);
  assertClose(s0.width, 200, 1e-6, "s0.width");
  assertClose(s0.opacity, 0, 1e-6, "s0.opacity");
  assertClose(s0.revealHeight, 0, 1e-6, "s0.revealHeight");
  assertClose(s0.offsetY, 16, 1e-6, "s0.offsetY");
  assertClose(s0.gap, 0, 1e-6, "s0.gap");

  // Midpoint of first growth segment (t = 0.2 -> u = 0.5 on power2.out)
  const expectedP = evalGsapPresetEase("power2.out", 0.5);
  const sMid1 = sampleHoverMotion(cfg, 0.2);
  assertClose(sMid1.width, 200 + (310 - 200) * expectedP, 1e-5, "sMid1.width");
  assertClose(sMid1.opacity, 0, 1e-6, "still hidden before reveal.start");

  // Midpoint of reveal window (t = 0.7 -> relT = 0.5 on power3.out)
  const expectedRevP = evalGsapPresetEase("power3.out", 0.5);
  const sRevMid = sampleHoverMotion(cfg, 0.7);
  assertClose(sRevMid.opacity, expectedRevP, 1e-5, "sRevMid.opacity");
  assertClose(sRevMid.revealHeight, expectedRevP, 1e-5, "sRevMid.revealHeight");
  assertClose(sRevMid.offsetY, 16 * (1 - expectedRevP), 1e-5, "sRevMid.offsetY");
  assertClose(sRevMid.gap, 18 * expectedRevP, 1e-5, "sRevMid.gap");

  // After reveal window (t = 0.98): holds final visible values
  const sEnd = sampleHoverMotion(cfg, 0.98);
  assertClose(sEnd.opacity, 1, 1e-6, "sEnd.opacity");
  assertClose(sEnd.revealHeight, 1, 1e-6, "sEnd.revealHeight");
  assertClose(sEnd.offsetY, 0, 1e-6, "sEnd.offsetY");
  assertClose(sEnd.gap, 18, 1e-6, "sEnd.gap");

  // Also test direct migration helper
  const direct = migrateLegacyHoverCardDocument(legacy);
  assert(JSON.stringify(direct) === JSON.stringify(doc), "direct migration matches storage parse");
});

runTest("Explicit keyframe insertion preserves playback exactly including overshoot and repeated splits", () => {
  const springPreset = PRESETS.find((p) => p.name === "Spring")!;
  let doc = updateIntervalCurve(
    DEFAULT_HOVER_CARD_DOCUMENT,
    "growth",
    "g-start",
    editorCurveToHoverCurve(springPreset.curve, "Spring"),
  );
  const beforeCfg = toHoverMotionConfig(doc);
  const beforeSamples = sampleHoverMotionSeries(beforeCfg, 100);

  // Split at t = 0.22 (inside Spring overshoot) and again at t = 0.31
  const split1 = insertGrowthKeyframeAt(doc, 0.22);
  assert(split1.inserted, "first split inserted");
  const split2 = insertGrowthKeyframeAt(split1.doc, 0.31);
  assert(split2.inserted, "second split inserted");

  const afterCfg = toHoverMotionConfig(split2.doc);
  const afterSamples = sampleHoverMotionSeries(afterCfg, 100);

  for (let i = 0; i < beforeSamples.length; i++) {
    assertClose(afterSamples[i].width, beforeSamples[i].width, 1e-6, `width[${i}]`);
    assertClose(afterSamples[i].height, beforeSamples[i].height, 1e-6, `height[${i}]`);
  }

  // Now editing the inserted keyframe value deliberately changes motion
  const edited = updateGrowthKeyframeValue(split2.doc, split1.keyframeId, { width: 420 });
  const editedSample = sampleHoverMotion(toHoverMotionConfig(edited), 0.22);
  assertClose(editedSample.width, 420, 1e-5, "edited width takes effect");
});

runTest("Splitting a zero-net-progress interval never divides by zero and preserves intervening motion", () => {
  // Construct an offsetY interval where start=10 and end=10 with Elastic curve (zero net progress)
  const elasticPreset = PRESETS.find((p) => p.name === "Elastic")!;
  let doc = updateRevealKeyframeValue(DEFAULT_HOVER_CARD_DOCUMENT, "offsetY", "offsetY-start", 10);
  doc = updateRevealKeyframeValue(doc, "offsetY", "offsetY-end", 10);
  doc = updateIntervalCurve(
    doc,
    "offsetY",
    "offsetY-start",
    editorCurveToHoverCurve(elasticPreset.curve, "Elastic"),
  );

  const before = sampleHoverMotionSeries(toHoverMotionConfig(doc), 50);
  const split = insertRevealKeyframeAt(doc, "offsetY", 0.5, { isRelative: true });
  assert(split.inserted, "zero-net-progress split inserted");
  const after = sampleHoverMotionSeries(toHoverMotionConfig(split.doc), 50);

  for (let i = 0; i < before.length; i++) {
    assert(Number.isFinite(after[i].offsetY), `offsetY[${i}] is finite`);
    assertClose(after[i].offsetY, before[i].offsetY, 1e-6, `offsetY[${i}] preserved`);
  }
});

runTest("Boundaries: opacity and revealHeight stay in [0, 1], offsetY allows overshoot, endpoints fixed", () => {
  const elasticPreset = PRESETS.find((p) => p.name === "Elastic")!;
  const elasticCurve = editorCurveToHoverCurve(elasticPreset.curve, "Elastic");

  let doc = updateIntervalCurve(DEFAULT_HOVER_CARD_DOCUMENT, "opacity", "opacity-start", elasticCurve);
  doc = updateIntervalCurve(doc, "revealHeight", "revealHeight-start", elasticCurve);
  doc = updateIntervalCurve(doc, "offsetY", "offsetY-start", elasticCurve);
  doc = updateIntervalCurve(doc, "gap", "gap-start", elasticCurve);

  const samples = sampleHoverMotionSeries(toHoverMotionConfig(doc), 120);
  let sawOffsetYOvershoot = false;
  for (const s of samples) {
    assert(s.opacity >= 0 && s.opacity <= 1, `opacity bounded: ${s.opacity}`);
    assert(s.revealHeight >= 0 && s.revealHeight <= 1, `revealHeight bounded: ${s.revealHeight}`);
    assert(s.gap >= 0, `gap non-negative: ${s.gap}`);
    if (s.offsetY < 0) sawOffsetYOvershoot = true;
  }
  assert(sawOffsetYOvershoot, "offsetY allows negative overshoot beyond 0");

  // Growth endpoints cannot be moved or deleted
  const movedStart = moveGrowthKeyframe(doc, "g-start", 0.2);
  assert(movedStart.growth[0].at === 0, "growth start locked at 0");
  const movedEnd = moveGrowthKeyframe(doc, "g-end", 0.8);
  assert(movedEnd.growth[movedEnd.growth.length - 1].at === 1, "growth end locked at 1");
  const deletedStart = deleteGrowthKeyframe(doc, "g-start");
  assert(deletedStart.growth.length === doc.growth.length, "cannot delete growth start");

  // Interior keyframe constrained strictly between neighbors
  const split = insertGrowthKeyframeAt(doc, 0.7);
  const movedPastNeighbor = moveGrowthKeyframe(split.doc, split.keyframeId, 0.1);
  const movedKf = movedPastNeighbor.growth.find((k) => k.id === split.keyframeId)!;
  assert(movedKf.at > 0.45, `interior keyframe constrained above left neighbor: ${movedKf.at}`);

  // Reveal track interior keyframe constrained and deletion joins with preceding outgoing curve
  const revSplit = insertRevealKeyframeAt(doc, "opacity", 0.5, { isRelative: true });
  const movedRev = moveRevealKeyframe(revSplit.doc, "opacity", revSplit.keyframeId, 2.0);
  const revKf = movedRev.reveal.tracks.opacity.find((k) => k.id === revSplit.keyframeId)!;
  assert(revKf.at < 1, `reveal interior keyframe constrained below 1: ${revKf.at}`);
  const afterDelete = deleteRevealKeyframe(movedRev, "opacity", revSplit.keyframeId);
  assert(afterDelete.reveal.tracks.opacity.length === 2, "deleted reveal interior keyframe");
  assert(
    afterDelete.reveal.tracks.opacity[0].curve?.kind === "bezier",
    "preceding outgoing curve preserved on deletion",
  );
  assert(
    afterDelete.reveal.tracks.opacity[0].slice === undefined,
    "preceding slice cleared on deletion so joined span evaluates normally",
  );
});

runTest("Auto-keying retains the other sampled dimension and reveal window translates/scales relative times", () => {
  const sampledAt30 = sampleHoverMotion(toHoverMotionConfig(DEFAULT_HOVER_CARD_DOCUMENT), 0.3);
  const upserted = upsertGrowthKeyframeAt(DEFAULT_HOVER_CARD_DOCUMENT, 0.3, { width: 333 });
  const repeated = upsertGrowthKeyframeAt(DEFAULT_HOVER_CARD_DOCUMENT, 0.3, { width: 333 });
  assert(repeated.keyframeId === upserted.keyframeId, "replaying the same edit selects the same ID");
  const kf = upserted.doc.growth.find((k) => k.id === upserted.keyframeId)!;
  assert(kf.width === 333, "updated width applied");
  assertClose(kf.height, Math.round(sampledAt30.height), 1, "retained sampled height");

  // Auto-key reveal track while playhead is at 0% (hidden) updates start keyframe
  const hiddenEdit = upsertRevealKeyframeAt(DEFAULT_HOVER_CARD_DOCUMENT, "opacity", 0, 0.25);
  assertClose(hiddenEdit.doc.reveal.tracks.opacity[0].value, 0.25, 1e-4, "hidden opacity editable");

  // Translate reveal window from [0.55, 0.95] to [0.2, 0.6]
  const withMid = insertRevealKeyframeAt(DEFAULT_HOVER_CARD_DOCUMENT, "offsetY", 0.5, {
    isRelative: true,
  });
  const shifted = updateRevealWindow(withMid.doc, 0.2, 0.6);
  assert(shifted.reveal.start === 0.2 && shifted.reveal.end === 0.6, "reveal window updated");
  const midKf = shifted.reveal.tracks.offsetY.find((k) => k.id === withMid.keyframeId)!;
  assertClose(midKf.at, 0.5, 1e-4, "relative keyframe time preserved across window translation");
});

runTest("History groups continuous drag gestures into one undo step and restores deleted keyframes", () => {
  let history = createHoverCardHistory(DEFAULT_HOVER_CARD_DOCUMENT);
  const initialDoc = getActiveDocument(history);

  // Simulate a multi-frame resize drag gesture
  for (let w = 230; w <= 300; w += 10) {
    const res = upsertGrowthKeyframeAt(initialDoc, 0.25, { width: w, height: 240 });
    history = previewGesture(history, res.doc);
  }
  assert(history.past.length === 0, "preview frames do not pollute undo stack");
  history = commitGesture(history);
  assert(history.past.length === 1, "completed gesture commits as single undo step");
  assert(getActiveDocument(history).growth.length === 4, "inserted keyframe committed");

  // Delete the midpoint keyframe and undo
  const deletedDoc = deleteGrowthKeyframe(getActiveDocument(history), "g-mid");
  history = commitDiscreteChange(history, deletedDoc);
  assert(getActiveDocument(history).growth.length === 3, "g-mid deleted");

  history = undoHistory(history);
  const restored = getActiveDocument(history);
  const restoredMid = restored.growth.find((k) => k.id === "g-mid");
  assert(restoredMid !== undefined, "undo restores deleted keyframe");
  assertClose(restoredMid!.at, 0.45, 1e-4, "undo restores keyframe time");
  assert(
    restoredMid!.curve?.kind === "gsap" && restoredMid!.curve.ease === "power3.out",
    "undo restores keyframe curve",
  );

  // Undo the entire resize gesture in one step
  history = undoHistory(history);
  assert(getActiveDocument(history).growth.length === 3, "single undo reverts full drag gesture");

  // Redo brings it back
  history = redoHistory(history);
  assert(getActiveDocument(history).growth.length === 4, "redo reapplies gesture");
});

runTest("Export samples retain short holds and overshoot between exact keyframe times", () => {
  const holdStart = 0.45;
  const holdEnd = 0.451;
  const peak = (holdEnd + 1) / 2;
  const widthAt = (at: number) => {
    if (at < holdStart) return 220 + 100 * at / holdStart;
    if (at <= holdEnd) return 320;
    return 320 + 80 * Math.sin(Math.PI * (at - holdEnd) / (1 - holdEnd));
  };
  const frames = sampleHoverExportFrames((at) => ({
    width: widthAt(at),
    height: 256,
    opacity: 0.4,
    offsetY: 12,
    heightFraction: 0.5,
    gap: 14,
  }), [holdStart, holdEnd, peak]);

  for (const [at, width] of [[holdStart, 320], [holdEnd, 320], [peak, 400]]) {
    assertClose(frames.find((frame) => frame.at === at)?.width ?? NaN, width, 1e-9, `authored stop ${at}`);
  }
  for (let index = 1; index < frames.length; index++) {
    const start = frames[index - 1];
    const end = frames[index];
    for (const p of [0.2, 0.4, 0.6, 0.8]) {
      const at = start.at + (end.at - start.at) * p;
      const width = start.width + (end.width - start.width) * p;
      assertClose(width, widthAt(at), 0.25, `width between export stops at ${at}`);
    }
  }
});

runTest("The graph for a split interval uses local progress rather than the parent curve", () => {
  const spring = PRESETS.find(({ name }) => name === "Spring")!;
  const curve = editorCurveToHoverCurve(spring.curve);
  const slice = { curve, u0: 0, u1: 0.4889 };
  const local = curveFromSlice(slice);
  assert(local !== null, "Spring's first interval slice is editable");
  const first = evalHoverMotionCurve(curve, slice.u0);
  const last = evalHoverMotionCurve(curve, slice.u1);
  for (let index = 0; index <= 30; index++) {
    const x = index / 30;
    const y = evalHoverMotionCurve(curve, slice.u0 + x * (slice.u1 - slice.u0));
    assertClose(yAt(local!, x), (y - first) / (last - first), 1e-6, `local curve at ${x}`);
  }
  assert(curveFromSlice({ curve, u0: 0.4, u1: 0.4 }) === null, "zero-span slice is not editable");
});

console.log(`\nResults: ${passed} passed, ${failed} failed.`);
if (failed > 0) {
  throw new Error(`${failed} Hover Card behavioral tests failed.`);
}
