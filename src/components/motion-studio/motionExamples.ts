import { cubic, normalize } from "../easing";
import { DEFAULT_HOVER_CARD_IMAGE_SRC } from "../hover-card/hoverCard";
import {
  addComposition,
  addLayer,
  createComposition,
  createLayer,
  createProject,
  upsertKeyframe,
  type MotionPath,
  type MotionPathPoint,
  type MotionProject,
} from "./motionDocument";

/**
 * Creates an 8-point closed rounded badge outline centered around (110, 110) in local space [0..220].
 * Uses 8 anchors with cubic handles so it can smoothly morph into an 8-point burst with fixed topology.
 */
export function createRoundedBadgePath(cx = 110, cy = 110, radius = 78): MotionPath {
  const count = 8;
  const k = 0.265 * radius;
  const points: MotionPathPoint[] = [];
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 - Math.PI / 2;
    const x = cx + Math.cos(angle) * radius;
    const y = cy + Math.sin(angle) * radius;
    const tx = -Math.sin(angle) * k;
    const ty = Math.cos(angle) * k;
    points.push({
      id: `pt_${i}`,
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
      inHandle: {
        x: Math.round((x - tx) * 10) / 10,
        y: Math.round((y - ty) * 10) / 10,
      },
      outHandle: {
        x: Math.round((x + tx) * 10) / 10,
        y: Math.round((y + ty) * 10) / 10,
      },
    });
  }
  return { points, closed: true };
}

/**
 * Creates an 8-point closed burst outline with the exact same 8-point topology as createRoundedBadgePath.
 */
export function createBurstPath(cx = 110, cy = 110, outerRadius = 104, innerRadius = 46): MotionPath {
  const count = 8;
  const points: MotionPathPoint[] = [];
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 - Math.PI / 2;
    const r = i % 2 === 0 ? outerRadius : innerRadius;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    const k = i % 2 === 0 ? 10 : 6;
    const tx = -Math.sin(angle) * k;
    const ty = Math.cos(angle) * k;
    points.push({
      id: `pt_${i}`,
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
      inHandle: {
        x: Math.round((x - tx) * 10) / 10,
        y: Math.round((y - ty) * 10) / 10,
      },
      outHandle: {
        x: Math.round((x + tx) * 10) / 10,
        y: Math.round((y + ty) * 10) / 10,
      },
    });
  }
  return { points, closed: true };
}

export function createBlankMotionProject(name = "Untitled Motion"): MotionProject {
  return createProject({
    name,
    rootComposition: {
      name: "Main Comp",
      width: 800,
      height: 500,
      durationMs: 2400,
    },
  });
}

export function createBadgeBurstExampleProject(): MotionProject {
  let project = createProject({
    name: "Badge to Burst",
    rootComposition: {
      name: "Badge Comp",
      width: 800,
      height: 500,
      durationMs: 2000,
    },
  });

  const rootId = project.rootCompositionId;
  const badgePath = createRoundedBadgePath(110, 110, 78);
  const burstPath = createBurstPath(110, 110, 106, 46);

  const badgeLayer = createLayer("path", {
    name: "Badge Shape",
    startMs: 0,
    sourceInMs: 0,
    sourceOutMs: 2000,
    path: badgePath,
    values: {
      x: 400,
      y: 250,
      pivotX: 110,
      pivotY: 110,
      fill: "#ec4899",
      stroke: "#fbcfe8",
      strokeWidth: 4,
    },
  });

  const labelLayer = createLayer("text", {
    name: "Badge Label",
    startMs: 0,
    sourceInMs: 0,
    sourceOutMs: 2000,
    text: "NEW",
    fontSize: 34,
    fontWeight: 700,
    textAlign: "center",
    values: {
      x: 400,
      y: 250,
      fill: "#ffffff",
      stroke: "transparent",
      strokeWidth: 0,
      opacity: 1,
    },
  });

  project = addLayer(project, rootId, badgeLayer, 0);
  project = addLayer(project, rootId, labelLayer, 0);

  const snappy = normalize(cubic(0.22, 1, 0.36, 1));
  const easeOut = normalize(cubic(0.33, 1, 0.68, 1));

  project = upsertKeyframe(project, rootId, badgeLayer.id, "path", 0, badgePath, snappy);
  project = upsertKeyframe(project, rootId, badgeLayer.id, "path", 900, burstPath, easeOut);
  project = upsertKeyframe(project, rootId, badgeLayer.id, "rotation", 0, 0, snappy);
  project = upsertKeyframe(project, rootId, badgeLayer.id, "rotation", 900, 22, easeOut);

  project = upsertKeyframe(project, rootId, labelLayer.id, "opacity", 0, 1, easeOut);
  project = upsertKeyframe(project, rootId, labelLayer.id, "opacity", 800, 0, easeOut);

  return project;
}

/**
 * Recreates the two-stage Hover Card expansion + independent description reveal as a reusable
 * Motion Studio precomp, placed as two staggered linked cards on the root stage.
 */
export function createHoverCardExampleProject(): MotionProject {
  let project = createProject({
    name: "Hover Cards",
    rootComposition: {
      name: "Hover Card Stage",
      width: 800,
      height: 500,
      durationMs: 1600,
      background: "#09090b",
    },
  });

  const rootId = project.rootCompositionId;

  const cardComp = createComposition({
    name: "Hover Card",
    width: 400,
    height: 380,
    durationMs: 1200,
    background: "#09090b",
  });
  project = addComposition(project, cardComp);

  const cardShell = createLayer("rect", {
    name: "Card Shell",
    startMs: 0,
    sourceInMs: 0,
    sourceOutMs: 1200,
    width: 360,
    height: 340,
    cornerRadius: 18,
    values: {
      x: 200,
      y: 190,
      pivotX: 180,
      pivotY: 170,
      scaleX: 0.61,
      scaleY: 0.65,
      fill: "#18181b",
      stroke: "#3f3f46",
      strokeWidth: 1.5,
      opacity: 1,
    },
  });

  const cardArtwork = createLayer("image", {
    name: "Card Artwork",
    startMs: 0,
    sourceInMs: 0,
    sourceOutMs: 1200,
    src: DEFAULT_HOVER_CARD_IMAGE_SRC,
    intrinsicWidth: 640,
    intrinsicHeight: 480,
    width: 336,
    height: 196,
    alt: "Abstract twilight gradient landscape",
    values: {
      x: 200,
      y: 190,
      pivotX: 168,
      pivotY: 98,
      scaleX: 0.58,
      scaleY: 1.0,
      opacity: 1,
    },
  });

  const cardTitle = createLayer("text", {
    name: "Card Title",
    startMs: 0,
    sourceInMs: 0,
    sourceOutMs: 1200,
    text: "Twilight Hover Card",
    fontSize: 16,
    fontWeight: 700,
    textAlign: "left",
    values: {
      x: 42,
      y: 266,
      fill: "#fafafa",
      stroke: "transparent",
      strokeWidth: 0,
      opacity: 0,
    },
  });

  const cardDesc = createLayer("text", {
    name: "Card Description",
    startMs: 0,
    sourceInMs: 0,
    sourceOutMs: 1200,
    text: "Expands through a midpoint before\nrevealing copy on its own track.",
    fontSize: 12,
    fontWeight: 400,
    lineHeight: 1.45,
    textAlign: "left",
    values: {
      x: 42,
      y: 304,
      fill: "#a1a1aa",
      stroke: "transparent",
      strokeWidth: 0,
      opacity: 0,
    },
  });

  project = addLayer(project, cardComp.id, cardShell, 0);
  project = addLayer(project, cardComp.id, cardArtwork, 0);
  project = addLayer(project, cardComp.id, cardTitle, 0);
  project = addLayer(project, cardComp.id, cardDesc, 0);

  const stageOne = normalize(cubic(0.25, 0.8, 0.25, 1));
  const stageTwo = normalize(cubic(0.22, 1, 0.36, 1));
  const revealEase = normalize(cubic(0.33, 1, 0.68, 1));

  // Two-stage growth on Card Shell (0ms compact -> 450ms midpoint -> 950ms expanded)
  project = upsertKeyframe(project, cardComp.id, cardShell.id, "scaleX", 0, 0.61, stageOne);
  project = upsertKeyframe(project, cardComp.id, cardShell.id, "scaleX", 450, 0.84, stageTwo);
  project = upsertKeyframe(project, cardComp.id, cardShell.id, "scaleX", 950, 1, stageTwo);
  project = upsertKeyframe(project, cardComp.id, cardShell.id, "scaleY", 0, 0.65, stageOne);
  project = upsertKeyframe(project, cardComp.id, cardShell.id, "scaleY", 450, 0.75, stageTwo);
  project = upsertKeyframe(project, cardComp.id, cardShell.id, "scaleY", 950, 1, stageTwo);

  // Artwork scales & lifts cleanly to upper region of the expanded card
  project = upsertKeyframe(project, cardComp.id, cardArtwork.id, "scaleX", 0, 0.58, stageOne);
  project = upsertKeyframe(project, cardComp.id, cardArtwork.id, "scaleX", 450, 0.82, stageTwo);
  project = upsertKeyframe(project, cardComp.id, cardArtwork.id, "scaleX", 950, 1, stageTwo);
  project = upsertKeyframe(project, cardComp.id, cardArtwork.id, "scaleY", 0, 1, stageOne);
  project = upsertKeyframe(project, cardComp.id, cardArtwork.id, "scaleY", 450, 1, stageTwo);
  project = upsertKeyframe(project, cardComp.id, cardArtwork.id, "scaleY", 950, 1, stageTwo);
  project = upsertKeyframe(project, cardComp.id, cardArtwork.id, "x", 0, 200, stageOne);
  project = upsertKeyframe(project, cardComp.id, cardArtwork.id, "x", 950, 200, stageTwo);
  project = upsertKeyframe(project, cardComp.id, cardArtwork.id, "y", 0, 190, stageOne);
  project = upsertKeyframe(project, cardComp.id, cardArtwork.id, "y", 450, 174, stageTwo);
  project = upsertKeyframe(project, cardComp.id, cardArtwork.id, "y", 950, 132, stageTwo);

  // Independent reveal window for Title & Description (550ms -> 1050ms)
  project = upsertKeyframe(project, cardComp.id, cardTitle.id, "opacity", 0, 0, revealEase);
  project = upsertKeyframe(project, cardComp.id, cardTitle.id, "opacity", 550, 0, revealEase);
  project = upsertKeyframe(project, cardComp.id, cardTitle.id, "opacity", 950, 1, revealEase);
  project = upsertKeyframe(project, cardComp.id, cardTitle.id, "x", 550, 42, revealEase);
  project = upsertKeyframe(project, cardComp.id, cardTitle.id, "x", 950, 42, revealEase);
  project = upsertKeyframe(project, cardComp.id, cardTitle.id, "y", 550, 274, revealEase);
  project = upsertKeyframe(project, cardComp.id, cardTitle.id, "y", 950, 258, revealEase);

  project = upsertKeyframe(project, cardComp.id, cardDesc.id, "opacity", 0, 0, revealEase);
  project = upsertKeyframe(project, cardComp.id, cardDesc.id, "opacity", 620, 0, revealEase);
  project = upsertKeyframe(project, cardComp.id, cardDesc.id, "opacity", 1050, 1, revealEase);
  project = upsertKeyframe(project, cardComp.id, cardDesc.id, "x", 620, 42, revealEase);
  project = upsertKeyframe(project, cardComp.id, cardDesc.id, "x", 1050, 42, revealEase);
  project = upsertKeyframe(project, cardComp.id, cardDesc.id, "y", 620, 314, revealEase);
  project = upsertKeyframe(project, cardComp.id, cardDesc.id, "y", 1050, 298, revealEase);

  // Place two staggered linked Hover Card precomp instances on the root stage
  const cardLeft = createLayer("comp", {
    name: "Hover Card Left",
    compositionId: cardComp.id,
    speed: 1,
    startMs: 0,
    sourceInMs: 0,
    sourceOutMs: 1200,
    compWidth: cardComp.width,
    compHeight: cardComp.height,
    values: {
      x: 210,
      y: 250,
      pivotX: cardComp.width / 2,
      pivotY: cardComp.height / 2,
      scaleX: 0.85,
      scaleY: 0.85,
      opacity: 1,
    },
  });

  const cardRight = createLayer("comp", {
    name: "Hover Card Right",
    compositionId: cardComp.id,
    speed: 1,
    startMs: 250,
    sourceInMs: 0,
    sourceOutMs: 1200,
    compWidth: cardComp.width,
    compHeight: cardComp.height,
    values: {
      x: 590,
      y: 250,
      pivotX: cardComp.width / 2,
      pivotY: cardComp.height / 2,
      scaleX: 0.85,
      scaleY: 0.85,
      opacity: 1,
    },
  });

  project = addLayer(project, rootId, cardRight, 0);
  project = addLayer(project, rootId, cardLeft, 0);

  return project;
}
