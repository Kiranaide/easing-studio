import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

// 1x1 magenta PNG as base64 for lossless image import testing
const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

async function drawShapeOnStage(
  page: Page,
  toolName: "Rectangle" | "Ellipse",
  dx1: number,
  dy1: number,
  dx2: number,
  dy2: number,
  options?: { shift?: boolean },
) {
  await page.getByRole("button", { name: toolName, exact: true }).click();
  const stage = page.getByTestId("motion-canvas-stage");
  const box = await stage.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;

  if (options?.shift) {
    await page.keyboard.down("Shift");
  }
  await page.mouse.move(box.x + dx1, box.y + dy1);
  await page.mouse.down();
  await page.mouse.move(box.x + dx2, box.y + dy2, { steps: 6 });
  await page.mouse.up();
  if (options?.shift) {
    await page.keyboard.up("Shift");
  }
}

test.describe("Motion Studio E2E", () => {
  test("routes cleanly between Easing Curve, Hover Card, and Motion Studio", async ({ page }) => {
    await page.goto("/");
    const skipTour = page.getByRole("button", { name: /Skip/i });
    if (await skipTour.isVisible({ timeout: 1500 }).catch(() => false)) {
      await skipTour.click();
    }
    await expect(page.getByRole("button", { name: "Easing Curve" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    await page.getByRole("button", { name: "Hover Card" }).click();
    await expect(page).toHaveURL(/#hover-card$/);
    await expect(page.getByRole("button", { name: "Hover Card" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    await page.getByRole("button", { name: "Motion Studio" }).click();
    await expect(page).toHaveURL(/#motion-studio$/);
    await expect(page.getByRole("button", { name: "Motion Studio" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.getByLabel("2D Motion Canvas")).toBeVisible();
    await expect(page.getByLabel("Motion Timeline")).toBeVisible();
    await expect(page.getByLabel("Selected span easing editor")).toBeVisible();

    await page.reload();
    await expect(page).toHaveURL(/#motion-studio$/);
    await expect(page.getByLabel("2D Motion Canvas")).toBeVisible();
  });

  test("intentional shape creation (pointer, Shift constrain, short-click guard, keyboard) & authored path keyframe", async ({
    page,
  }) => {
    await page.goto("/#motion-studio");

    // Resize composition frame via inspector
    const widthInput = page.getByLabel("Frame Width");
    await widthInput.fill("960");
    await expect(page.getByTestId("composition-frame")).toHaveAttribute("width", "960");

    // Selecting Rectangle tool must NOT immediately create any layer
    await page.getByRole("button", { name: "Rectangle", exact: true }).click();
    await expect(page.getByRole("button", { name: "Rectangle", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.locator("[data-timeline-layer-id]")).toHaveCount(0);

    // Single short click on canvas creates NO phantom layer
    const stage = page.getByTestId("motion-canvas-stage");
    const box = await stage.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      await page.mouse.click(box.x + 200, box.y + 160);
    }
    await expect(page.locator("[data-timeline-layer-id]")).toHaveCount(0);

    // Drag on canvas creates Rectangle with intended geometry (Shift constrains to square)
    await drawShapeOnStage(page, "Rectangle", 160, 120, 310, 200, { shift: true });
    await expect(page.locator('[data-layer-kind="rect"]')).toHaveCount(1);
    const rectW = Number(await page.getByLabel("Rectangle Width").inputValue());
    const rectH = Number(await page.getByLabel("Rectangle Height").inputValue());
    expect(rectW).toBeGreaterThan(20);
    expect(rectW).toBeCloseTo(rectH, 0);

    // Keyboard shape creation from focused canvas stage
    await page.getByRole("button", { name: "Ellipse", exact: true }).click();
    await expect(page.locator('[data-layer-kind="ellipse"]')).toHaveCount(0);
    await stage.focus();
    await expect(page.getByTestId("keyboard-shape-preview")).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Shift+ArrowRight");
    await page.keyboard.press("Enter");
    await expect(page.locator('[data-layer-kind="ellipse"]')).toHaveCount(1);
    expect(Number(await page.getByLabel("Ellipse Width").inputValue())).toBe(160);

    // Text creation stays direct
    await page.getByRole("button", { name: "Text", exact: true }).click();
    await expect(page.locator('[data-layer-kind="text"]')).toHaveCount(1);

    // Import a real PNG image file
    const tmpImgPath = path.join(os.tmpdir(), `motion-test-${Date.now()}.png`);
    fs.writeFileSync(tmpImgPath, Buffer.from(TINY_PNG_BASE64, "base64"));
    try {
      await page.getByLabel("Import image file").setInputFiles(tmpImgPath);
      await expect(page.locator('[data-layer-kind="image"]')).toHaveCount(1);
    } finally {
      fs.rmSync(tmpImgPath, { force: true });
    }

    // Draw a Pen path and author an outline keyframe on it (not just example)
    await page.getByRole("button", { name: "Pen", exact: true }).click();
    if (box) {
      await page.mouse.click(box.x + 180, box.y + 120);
      await page.mouse.click(box.x + 280, box.y + 140);
      await page.mouse.click(box.x + 230, box.y + 220);
    }
    await page.getByRole("button", { name: "Close Path" }).click();
    await expect(page.locator('[data-layer-kind="path"]')).toHaveCount(1);

    // Key path at 0ms and again at 500ms
    await page.getByRole("button", { name: "Keyframe Path" }).click();
    const playheadInput = page.getByLabel("Playhead time");
    await playheadInput.fill("500");
    await playheadInput.press("Enter");
    await page.getByRole("button", { name: "Keyframe Path" }).click();
    await expect(page.getByText(/Morph topology locked \(2 keys\)/i)).toBeVisible();

    // Accessible reorder button still works
    const timelineLayers = page.locator("[data-timeline-layer-id]");
    await expect(timelineLayers).toHaveCount(5);
    const firstLayerId = await timelineLayers.nth(0).getAttribute("data-timeline-layer-id");
    await page.getByRole("button", { name: /Move .* backward/i }).first().click();
    const secondLayerIdAfter = await timelineLayers.nth(1).getAttribute("data-timeline-layer-id");
    expect(secondLayerIdAfter).toBe(firstLayerId);
  });

  test("autosave persists committed edits without manual Save and skips untouched blank/example", async ({
    page,
  }) => {
    await page.goto("/#motion-studio");

    // Untouched blank project should NOT auto-create a saved entry
    await page.waitForTimeout(450);
    await expect(page.getByRole("button", { name: "Saved (0)" })).toBeVisible();

    // Untouched Badge Example should also NOT auto-create a saved entry
    await page.getByRole("button", { name: "Badge Example" }).click();
    await page.waitForTimeout(450);
    await expect(page.getByRole("button", { name: "Saved (0)" })).toBeVisible();

    // Committed edit (rename + add text) triggers genuine browser autosave without clicking Save Project
    await page.getByLabel("Project Name").fill("Autosaved Studio Doc");
    await page.getByRole("button", { name: "Text", exact: true }).click();
    await expect(page.getByTestId("autosave-status")).toHaveText("Saved");
    await expect(page.getByRole("button", { name: "Saved (1)" })).toBeVisible();

    // Reload without ever clicking Save Project and reopen from Saved list
    await page.reload();
    await expect(page.getByRole("button", { name: "Saved (1)" })).toBeVisible();
    await page.getByRole("button", { name: "Saved (1)" }).click();
    await page.getByRole("button", { name: /^Autosaved Studio Doc/ }).click();
    await expect(page.getByLabel("Project Name")).toHaveValue("Autosaved Studio Doc");
    await expect(page.locator('[data-layer-kind="text"]')).toHaveCount(2);

    // Delete saved project and verify it does NOT resurrect after reload
    await page.getByRole("button", { name: "Saved (1)" }).click();
    await page.getByRole("button", { name: "Delete Autosaved Studio Doc" }).click();
    await expect(page.getByRole("button", { name: "Saved (0)" })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("button", { name: "Saved (0)" })).toBeVisible();
  });

  test("non-contiguous precompose is rejected with feedback while preserving canvas & order", async ({
    page,
  }) => {
    await page.goto("/#motion-studio");

    // Create 3 distinct layers (front-to-back: Text 3, Text 2, Text 1)
    await page.getByRole("button", { name: "Text", exact: true }).click();
    await page.getByRole("button", { name: "Text", exact: true }).click();
    await page.getByRole("button", { name: "Text", exact: true }).click();

    const rows = page.locator("[data-timeline-layer-id]");
    await expect(rows).toHaveCount(3);
    const id0 = await rows.nth(0).getAttribute("data-timeline-layer-id");
    const id1 = await rows.nth(1).getAttribute("data-timeline-layer-id");
    const id2 = await rows.nth(2).getAttribute("data-timeline-layer-id");

    // Select non-contiguous layers 0 and 2 (skipping layer 1 in the middle)
    await page.getByRole("button", { name: "Text 3", exact: true }).click();
    await page.getByRole("button", { name: "Text 1", exact: true }).click({ modifiers: ["Shift"] });
    await page.getByRole("button", { name: "Precompose" }).click();

    // Expect visible alert and unchanged layer order/count
    await expect(page.getByRole("alert")).toContainText(/non-adjacent/i);
    await expect(rows).toHaveCount(3);
    expect(await rows.nth(0).getAttribute("data-timeline-layer-id")).toBe(id0);
    expect(await rows.nth(1).getAttribute("data-timeline-layer-id")).toBe(id1);
    expect(await rows.nth(2).getAttribute("data-timeline-layer-id")).toBe(id2);
    await expect(page.locator('[data-layer-kind="comp"]')).toHaveCount(0);
  });

  test("vertical row drag reorders timeline stack and rendered order", async ({ page }) => {
    await page.goto("/#motion-studio");

    await page.getByRole("button", { name: "Text", exact: true }).click();
    await page.getByRole("button", { name: "Text", exact: true }).click();
    await page.getByRole("button", { name: "Text", exact: true }).click();

    const rows = page.locator("[data-timeline-layer-id]");
    await expect(rows).toHaveCount(3);
    const topId = await rows.nth(0).getAttribute("data-timeline-layer-id");
    const bottomId = await rows.nth(2).getAttribute("data-timeline-layer-id");
    expect(topId).toBeTruthy();
    expect(bottomId).toBeTruthy();

    const dragHandle = page.getByTestId(`layer-drag-handle-${topId}`);
    const bottomRow = rows.nth(2);
    const handleBox = await dragHandle.boundingBox();
    const bottomBox = await bottomRow.boundingBox();
    expect(handleBox).not.toBeNull();
    expect(bottomBox).not.toBeNull();

    if (handleBox && bottomBox) {
      await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2);
      await page.mouse.down();
      await page.mouse.move(handleBox.x + handleBox.width / 2, bottomBox.y + bottomBox.height - 2, {
        steps: 8,
      });
      await expect(page.getByTestId("layer-reorder-indicator")).toBeVisible();
      await page.mouse.up();
    }

    // Top layer should now be at index 2 (backmost in timeline & first rendered in SVG back-to-front)
    expect(await rows.nth(2).getAttribute("data-timeline-layer-id")).toBe(topId);
    const renderedFirstId = await page.locator("svg [data-layer-id]").first().getAttribute("data-layer-id");
    expect(renderedFirstId).toBe(topId);
  });

  test("canvas pan (Hand tool & Space+drag), Fit recovery, and keyboard shortcuts", async ({ page }) => {
    await page.goto("/#motion-studio");

    const stage = page.getByTestId("motion-canvas-stage");
    const camera = page.getByTestId("canvas-camera");
    await stage.focus();

    const initialPanX = Number(await camera.getAttribute("data-pan-x"));
    const initialPanY = Number(await camera.getAttribute("data-pan-y"));

    // Select Hand tool via keyboard 'h' and pan canvas
    await page.keyboard.press("h");
    await expect(page.getByRole("button", { name: "Hand", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const box = await stage.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      await page.mouse.move(box.x + 260, box.y + 180);
      await page.mouse.down();
      await page.mouse.move(box.x + 360, box.y + 240, { steps: 5 });
      await page.mouse.up();
    }

    const pannedX = Number(await camera.getAttribute("data-pan-x"));
    const pannedY = Number(await camera.getAttribute("data-pan-y"));
    expect(pannedX - initialPanX).toBeGreaterThan(70);
    expect(pannedY - initialPanY).toBeGreaterThan(40);

    // Resizing frame via inspector must NOT reset deliberate camera pan
    await page.getByLabel("Frame Width").fill("1000");
    expect(Number(await camera.getAttribute("data-pan-x"))).toBe(pannedX);

    // Typing in input must NOT trigger shortcuts (e.g. 'r' or Space)
    await page.getByLabel("Project Name").fill("river space test");
    await expect(page.getByRole("button", { name: "Rectangle", exact: true })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();

    // Fit button recovers centered view
    await page.getByRole("button", { name: "Fit", exact: true }).click();
    const fitPanX = Number(await camera.getAttribute("data-pan-x"));
    expect(Math.abs(fitPanX - pannedX)).toBeGreaterThan(40);

    // Space + drag pans without toggling playback
    await stage.focus();
    await page.keyboard.press("v");
    const beforeSpacePanX = Number(await camera.getAttribute("data-pan-x"));
    await page.keyboard.down("Space");
    if (box) {
      await page.mouse.move(box.x + 260, box.y + 180);
      await page.mouse.down();
      await page.mouse.move(box.x + 330, box.y + 210, { steps: 5 });
      await page.mouse.up();
    }
    await page.keyboard.up("Space");
    const afterSpacePanX = Number(await camera.getAttribute("data-pan-x"));
    expect(afterSpacePanX - beforeSpacePanX).toBeGreaterThan(50);
    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();

    // Quick Space tap toggles playback to Pause, then back to Play
    await page.keyboard.press("Space");
    await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
    await page.keyboard.press("Space");
    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();

    // Discoverable Shortcuts popover
    await page.getByRole("button", { name: "Shortcuts" }).click();
    await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toHaveCount(0);
  });

  test("precise playhead entry (ms/s, cancel, unit toggle), all canonical easing presets, and double-click keyframe insertion", async ({
    page,
  }) => {
    await page.goto("/#motion-studio");
    await page.getByRole("button", { name: "Badge Example" }).click();

    const playheadInput = page.getByLabel("Playhead time");

    // Enter precise 1.237s -> preserves exact 1237ms across unit toggles
    await page.getByRole("button", { name: "s", exact: true }).click();
    await playheadInput.fill("1.237s");
    await playheadInput.press("Enter");
    await expect(playheadInput).toHaveValue("1.237s");

    await page.getByRole("button", { name: "ms", exact: true }).click();
    await expect(playheadInput).toHaveValue("1237ms");

    await page.getByRole("button", { name: "s", exact: true }).click();
    await expect(playheadInput).toHaveValue("1.237s");

    // Enter 637ms explicitly
    await page.getByRole("button", { name: "ms", exact: true }).click();
    await playheadInput.fill("637ms");
    await playheadInput.press("Enter");
    await expect(playheadInput).toHaveValue("637ms");

    // Typing a draft and pressing Escape cancels cleanly without re-applying on blur
    await playheadInput.focus();
    await playheadInput.fill("1800");
    await playheadInput.press("Escape");
    await expect(playheadInput).toHaveValue("637ms");

    // Invalid entry on Enter marks invalid and does not corrupt playhead
    await playheadInput.focus();
    await playheadInput.fill("not-a-time");
    await playheadInput.press("Enter");
    await expect(playheadInput).toHaveAttribute("aria-invalid", "true");
    await playheadInput.press("Escape");
    await expect(playheadInput).toHaveValue("637ms");

    // Expand Badge Shape and verify ALL 12 canonical PRESETS are exposed in Easing Dock
    await page.getByRole("button", { name: "Expand tracks for Badge Shape" }).click();
    await page.getByRole("button", { name: "Select easing span for Badge Shape Path" }).click();
    const presetButtons = page.getByRole("group", { name: "Easing presets" }).getByRole("button");
    await expect(presetButtons).toHaveCount(12);

    // Apply formerly hidden preset "Elastic" and verify active state
    await page.getByRole("button", { name: "Elastic", exact: true }).click();
    await expect(page.getByRole("button", { name: "Elastic", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByTestId("active-easing-preset")).toHaveText("Elastic");

    // Double-click empty track lane for Badge Shape Path between 0ms and 900ms -> adds 3rd keyframe without resetting outgoing easing
    const pathLane = page.locator('[data-testid^="track-lane-"][data-testid$="-path"]').first();
    const laneBox = await pathLane.boundingBox();
    expect(laneBox).not.toBeNull();
    const pathDiamonds = pathLane.locator("[data-keyframe-diamond]");
    await expect(pathDiamonds).toHaveCount(2);

    if (laneBox) {
      // Badge Comp duration is 2000ms, keyframes at 0ms & 900ms -> 22.5% is ~450ms
      await page.mouse.dblclick(laneBox.x + laneBox.width * 0.225, laneBox.y + 4);
    }
    await expect(pathDiamonds).toHaveCount(3);
    // Outgoing easing of the inserted keyframe is a sliced Elastic curve (not reset to Ease Out)
    await expect(page.getByTestId("active-easing-preset")).not.toHaveText("Ease Out");

    // Double-clicking an existing diamond does NOT add a duplicate keyframe
    await pathDiamonds.first().dblclick();
    await expect(pathDiamonds).toHaveCount(3);

    // Add Position attribute via + Attribute, then press 'k' on expanded Position track at playhead
    await playheadInput.fill("400");
    await playheadInput.press("Enter");
    await page.locator('[data-testid^="add-attribute-btn-"]').first().click();
    await page.locator('[data-testid^="add-attr-option-"][data-testid$="-x"]').first().click();
    const posXRow = page.locator('[data-testid^="track-row-"][data-testid$="-x"]').first();
    await posXRow.focus();
    await page.keyboard.press("k");
    await expect(posXRow.locator("[data-keyframe-diamond]")).toHaveCount(1);
  });

  test("timeline snapping on bar move/trim and direct keyframe creation via toolbar & K shortcut", async ({
    page,
  }) => {
    await page.goto("/#motion-studio");
    await page.getByRole("button", { name: "Badge Example" }).click();

    // Snap is enabled by default
    const snapToggle = page.getByTestId("timeline-snap-toggle");
    await expect(snapToggle).toHaveAttribute("aria-pressed", "true");

    // Drag Badge Label bar near 250ms tick -> snaps cleanly to 250ms and shows snap guide
    const labelBar = page.locator('[data-testid^="layer-bar-"]').first();
    const lane = labelBar.locator("xpath=..");
    const laneBox = await lane.boundingBox();
    const barBox = await labelBar.boundingBox();
    expect(laneBox).not.toBeNull();
    expect(barBox).not.toBeNull();

    if (laneBox && barBox) {
      // 250ms is 12.5% of 2000ms; move slightly past it (12.8% = ~256ms) so snapping pulls it to 250ms
      const targetDeltaX = laneBox.width * 0.128;
      await page.mouse.move(barBox.x + barBox.width * 0.3, barBox.y + barBox.height / 2);
      await page.mouse.down();
      await page.mouse.move(barBox.x + barBox.width * 0.3 + targetDeltaX, barBox.y + barBox.height / 2, {
        steps: 6,
      });
      await expect(page.getByTestId("timeline-snap-guide")).toHaveAttribute("data-snap-ms", "250");
      await page.mouse.up();
    }
    await expect(labelBar).toHaveAttribute("data-start-ms", "250");

    // Clicking/dragging the bar also selected Badge Label in the Inspector
    await expect(page.getByLabel("Layer Name")).toHaveValue("Badge Label");

    // Drag Badge Label bar back near 0ms (e.g. ~8ms) -> snaps cleanly back to 0ms
    const movedBarBox = await labelBar.boundingBox();
    if (laneBox && movedBarBox) {
      const backDeltaX = laneBox.width * 0.122;
      await page.mouse.move(movedBarBox.x + movedBarBox.width * 0.3, movedBarBox.y + movedBarBox.height / 2);
      await page.mouse.down();
      await page.mouse.move(
        movedBarBox.x + movedBarBox.width * 0.3 - backDeltaX,
        movedBarBox.y + movedBarBox.height / 2,
        { steps: 6 },
      );
      await page.mouse.up();
    }
    await expect(labelBar).toHaveAttribute("data-start-ms", "0");

    // Trim right edge near 1750ms tick -> snaps cleanly to 1750ms
    const rightTrim = page.locator('[data-testid^="layer-trim-right-"]').first();
    const trimBox = await rightTrim.boundingBox();
    if (laneBox && trimBox) {
      // 1750ms is 87.5% -> drag left by 12.2% (~244ms, raw ~1756ms) -> snaps to 1750ms
      const trimDeltaX = laneBox.width * 0.122;
      await page.mouse.move(trimBox.x + trimBox.width / 2, trimBox.y + trimBox.height / 2);
      await page.mouse.down();
      await page.mouse.move(trimBox.x + trimBox.width / 2 - trimDeltaX, trimBox.y + trimBox.height / 2, {
        steps: 6,
      });
      await page.mouse.up();
    }
    await expect(labelBar).toHaveAttribute("data-duration-ms", "1750");

    // Direct + Keyframe toolbar button works even while layer is collapsed
    const playheadInput = page.getByLabel("Playhead time");
    await playheadInput.fill("500");
    await playheadInput.press("Enter");
    await page.getByTestId("add-keyframe-btn").click();

    // Badge Label auto-expanded and gained a new Opacity keyframe (0ms, 500ms, 800ms -> 3 keyframes)
    const opacityLane = page.locator('[data-testid^="track-lane-"][data-testid$="-opacity"]').first();
    await expect(opacityLane.locator("[data-keyframe-diamond]")).toHaveCount(3);

    // Pressing 'k' at 1000ms adds another keyframe on the active track
    await playheadInput.fill("1000");
    await playheadInput.press("Enter");
    await page.keyboard.press("k");
    await expect(opacityLane.locator("[data-keyframe-diamond]")).toHaveCount(4);
  });

  test("Alt+scroll pans canvas & scrubs timeline, X/Y combined in inspector & timeline, and component export works for root & precomps", async ({
    page,
  }) => {
    await page.goto("/#motion-studio");
    await page.getByRole("button", { name: "Badge Example" }).click();

    // 1. Alt + scroll horizontally pans the canvas viewport (panX changes, panY stays unchanged)
    const stage = page.getByTestId("motion-canvas-stage");
    const camera = page.getByTestId("canvas-camera");
    const box = await stage.boundingBox();
    expect(box).not.toBeNull();
    const initialPanX = Number(await camera.getAttribute("data-pan-x"));
    const initialPanY = Number(await camera.getAttribute("data-pan-y"));

    if (box) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.keyboard.down("Alt");
      await page.mouse.wheel(0, 120);
      await page.keyboard.up("Alt");
    }
    const panXAfterRight = Number(await camera.getAttribute("data-pan-x"));
    const panYAfterRight = Number(await camera.getAttribute("data-pan-y"));
    expect(panXAfterRight).toBeLessThan(initialPanX - 50);
    expect(panYAfterRight).toBe(initialPanY);

    if (box) {
      await page.keyboard.down("Alt");
      await page.mouse.wheel(0, -120);
      await page.keyboard.up("Alt");
    }
    expect(Number(await camera.getAttribute("data-pan-x"))).toBeCloseTo(initialPanX, 0);

    // Shift + scroll vertically pans the canvas viewport (panY changes, panX stays unchanged)
    if (box) {
      await page.keyboard.down("Shift");
      await page.mouse.wheel(0, 120);
      await page.keyboard.up("Shift");
    }
    const panYAfterDown = Number(await camera.getAttribute("data-pan-y"));
    expect(panYAfterDown).toBeLessThan(initialPanY - 50);
    expect(Number(await camera.getAttribute("data-pan-x"))).toBeCloseTo(initialPanX, 0);

    if (box) {
      await page.keyboard.down("Shift");
      await page.mouse.wheel(0, -120);
      await page.keyboard.up("Shift");
    }
    expect(Number(await camera.getAttribute("data-pan-y"))).toBeCloseTo(initialPanY, 0);

    // Alt + scroll over timeline scrubs playhead left & right
    const timeline = page.getByLabel("Motion Timeline");
    const tlBox = await timeline.boundingBox();
    expect(tlBox).not.toBeNull();
    const playheadInput = page.getByLabel("Playhead time");
    await expect(playheadInput).toHaveValue("0ms");

    if (tlBox) {
      await page.mouse.move(tlBox.x + tlBox.width / 2, tlBox.y + tlBox.height / 2);
      await page.keyboard.down("Alt");
      await page.mouse.wheel(0, 200);
      await page.keyboard.up("Alt");
    }
    const scrubbedMs = parseInt(await playheadInput.inputValue(), 10);
    expect(scrubbedMs).toBeGreaterThan(0);

    // 2. Combined X/Y in Inspector and Timeline
    await page.getByRole("button", { name: "Badge Shape", exact: true }).click();
    await expect(page.getByTestId("inspector-pair-x-y")).toBeVisible();
    await expect(page.getByTestId("inspector-pair-scaleX-scaleY")).toBeVisible();
    await expect(page.getByTestId("inspector-pair-pivotX-pivotY")).toBeVisible();

    // Toggling Position keyframe in Inspector expands layer & creates 1 combined diamond on Position track
    await page.getByRole("button", { name: "Keyframe Position", exact: true }).click();
    const posRow = page.locator('[data-testid^="track-row-"][data-testid$="-x"]').first();
    await expect(posRow).toContainText("Position");
    await expect(posRow.locator("[data-keyframe-diamond]")).toHaveCount(1);
    // No separate Position Y / Scale Y / Pivot Y rows in timeline
    await expect(page.locator('[data-testid^="track-row-"][data-testid$="-y"]')).toHaveCount(0);
    await expect(page.locator('[data-testid^="track-row-"][data-testid$="-scaleY"]')).toHaveCount(0);
    await expect(page.locator('[data-testid^="track-row-"][data-testid$="-pivotY"]')).toHaveCount(0);

    // 3. Export Component for Root Comp and Precomp items
    await page.getByRole("button", { name: "Badge Label", exact: true }).click();
    await page.getByRole("button", { name: "Badge Shape", exact: true }).click({ modifiers: ["Shift"] });
    await page.getByRole("button", { name: "Precompose" }).click();

    await page.getByTestId("motion-export-tab").click();
    await expect(page.getByTestId("motion-export-panel")).toBeVisible();

    const compSelect = page.getByTestId("export-comp-select");
    const optionsText = await compSelect.locator("option").allTextContents();
    expect(optionsText.some((t) => /Badge Comp \(Root/.test(t))).toBe(true);
    expect(optionsText.some((t) => /Precomp 1 \(Precomp/.test(t))).toBe(true);

    // Select Precomp 1 and verify exported React component
    const precompValue = await compSelect
      .locator("option", { hasText: "Precomp 1" })
      .getAttribute("value");
    expect(precompValue).toBeTruthy();
    await compSelect.selectOption(precompValue!);
    await expect(page.getByRole("tab", { name: "Precomp1.tsx" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "precomp1Motion.ts" })).toBeVisible();
    await expect(page.getByTestId("motion-export-code")).toContainText("export function Precomp1");

    // Switch formats: GSAP, CSS Keyframes, Motion for React, Standalone HTML
    const formatSelect = page.getByTestId("export-format-select");
    await formatSelect.selectOption("gsap");
    await expect(page.getByTestId("motion-export-code")).toContainText("createPrecomp1GsapMotion");

    await formatSelect.selectOption("css");
    await page.getByRole("tab", { name: "Precomp1.css" }).click();
    await expect(page.getByTestId("motion-export-code")).toContainText("@keyframes");

    await formatSelect.selectOption("motion");
    await expect(page.getByTestId("motion-export-code")).toContainText('from "motion/react"');

    await formatSelect.selectOption("html");
    await expect(page.getByRole("tab", { name: "precomp1.html" })).toBeVisible();
    await expect(page.getByTestId("motion-export-code")).toContainText("<!doctype html>");

    // Return to Editor cleanly
    await page.getByRole("tab", { name: "Editor", exact: true }).click();
    await expect(page.getByLabel("2D Motion Canvas")).toBeVisible();

    // 4. Load Hover Cards example -> two linked Hover Card precomp instances + exportable Hover Card precomp
    await page.getByRole("button", { name: "Hover Cards", exact: true }).click();
    await expect(page.getByLabel("Project Name")).toHaveValue("Hover Cards");
    await expect(page.locator('[data-timeline-layer-id]')).toHaveCount(2);
    await page.getByTestId("motion-export-tab").click();
    const hoverCompSelect = page.getByTestId("export-comp-select");
    const hoverPrecompValue = await hoverCompSelect
      .locator("option", { hasText: "Hover Card (Precomp" })
      .getAttribute("value");
    expect(hoverPrecompValue).toBeTruthy();
    await hoverCompSelect.selectOption(hoverPrecompValue!);
    await page.getByTestId("export-format-select").selectOption("react");
    await expect(page.getByTestId("motion-export-code")).toContainText("export function HoverCard");
  });

  test("child-comp duration shortening stays consistent between live timeline and reopened saved project", async ({
    page,
  }) => {
    await page.goto("/#motion-studio");
    await page.getByRole("button", { name: "Badge Example" }).click();

    // Select both layers and precompose
    await page.getByRole("button", { name: "Badge Label", exact: true }).click();
    await page.getByRole("button", { name: "Badge Shape", exact: true }).click({ modifiers: ["Shift"] });
    await page.getByRole("button", { name: "Precompose" }).click();

    const compBar = page.locator('[data-testid^="layer-bar-"]').first();
    await expect(compBar).toHaveAttribute("data-duration-ms", "2000");

    // Open child comp, shorten its duration from 2000ms -> 800ms
    await page.getByRole("button", { name: "Open Comp" }).click();
    await page.getByLabel("Composition Duration").fill("800");

    // Return to parent comp -> live bar must immediately reflect 800ms (matching what reopens)
    await page.getByRole("button", { name: "Badge Comp" }).click();
    await expect(compBar).toHaveAttribute("data-duration-ms", "800");

    // Name project, wait for autosave, reload, reopen -> exact same 800ms bar
    await page.getByLabel("Project Name").fill("Shortened Precomp Test");
    await expect(page.getByTestId("autosave-status")).toHaveText("Saved");

    await page.reload();
    await page.getByRole("button", { name: /Saved \(1\)/ }).click();
    await page.getByRole("button", { name: /^Shortened Precomp Test/ }).click();
    await expect(page.locator('[data-testid^="layer-bar-"]').first()).toHaveAttribute(
      "data-duration-ms",
      "800",
    );
  });

  test("acceptance: badge-to-burst morph, label fade, precompose, 0.5x & 2x linked instances, propagation, save/reload & JSON import", async ({
    page,
  }) => {
    await page.goto("/#motion-studio");

    await page.getByRole("button", { name: "Badge Example" }).click();
    await expect(page.getByLabel("Project Name")).toHaveValue("Badge to Burst");

    const badgePathEl = page.locator('[data-layer-name="Badge Shape"] path');
    const labelGroupEl = page.locator('[data-layer-name="Badge Label"]');

    const pathAt0 = await badgePathEl.getAttribute("d");
    const opacityAt0 = Number(await labelGroupEl.getAttribute("opacity"));
    expect(pathAt0).toBeTruthy();
    expect(opacityAt0).toBeCloseTo(1, 2);

    await page.getByRole("button", { name: "Badge Shape", exact: true }).click();
    await expect(page.getByRole("button", { name: "+ Anchor" })).toBeDisabled();
    await expect(page.getByText(/Morph topology locked/i)).toBeVisible();

    await page.getByRole("button", { name: "Expand tracks for Badge Shape" }).click();
    await page.getByRole("button", { name: "Select easing span for Badge Shape Path" }).click();
    await expect(page.getByLabel("Selected span easing editor")).toContainText("Badge Shape / Path");
    await page.getByRole("button", { name: "Spring", exact: true }).click();

    const playheadInput = page.getByLabel("Playhead time");
    await playheadInput.fill("900");
    await playheadInput.press("Enter");

    const pathAt900 = await badgePathEl.getAttribute("d");
    const opacityAt900 = Number(await labelGroupEl.getAttribute("opacity"));
    expect(pathAt900).not.toBe(pathAt0);
    expect(opacityAt900).toBeCloseTo(0, 2);

    await playheadInput.fill("0");
    await playheadInput.press("Enter");

    await page.getByRole("button", { name: "Badge Label", exact: true }).click();
    await page.getByRole("button", { name: "Badge Shape", exact: true }).click({ modifiers: ["Shift"] });
    await page.getByRole("button", { name: "Precompose" }).click();

    const compLayers = page.locator('[data-layer-kind="comp"]');
    await expect(compLayers).toHaveCount(1);

    await page.getByRole("button", { name: "0.5x", exact: true }).click();
    const firstBar = page.locator('[data-testid^="layer-bar-"]').first();
    await expect(firstBar).toHaveAttribute("data-duration-ms", "4000");

    await page.getByLabel("Position X", { exact: true }).fill("240");

    await page.getByRole("button", { name: "Duplicate" }).click();
    await expect(compLayers).toHaveCount(2);
    await page.getByRole("button", { name: "2x", exact: true }).click();
    const secondBar = page.locator('[data-testid^="layer-bar-"]').first();
    await expect(secondBar).toHaveAttribute("data-duration-ms", "1000");
    await page.getByLabel("Position X", { exact: true }).fill("560");

    const barBox = await secondBar.boundingBox();
    expect(barBox).not.toBeNull();
    if (barBox) {
      await page.mouse.move(barBox.x + barBox.width / 2, barBox.y + barBox.height / 2);
      await page.mouse.down();
      await page.mouse.move(barBox.x + barBox.width / 2 + 120, barBox.y + barBox.height / 2, {
        steps: 5,
      });
      await page.mouse.up();
    }
    const staggeredStart = Number(await secondBar.getAttribute("data-start-ms"));
    expect(staggeredStart).toBeGreaterThan(0);

    await page.getByRole("button", { name: "Open Comp" }).click();
    await expect(page.getByRole("navigation", { name: "Composition hierarchy" })).toContainText(
      "Precomp 1",
    );

    await page.getByRole("button", { name: "Badge Label", exact: true }).click();
    await page.getByLabel("Text Content").fill("LIVE");

    await page.getByRole("button", { name: "Badge Comp" }).click();
    await playheadInput.fill(String(staggeredStart + 10));
    await playheadInput.press("Enter");
    const liveTexts = page.locator('[data-layer-kind="comp"] text', { hasText: "LIVE" });
    await expect(liveTexts).toHaveCount(2);

    await page.getByLabel("Project Name").fill("Badge Burst Linked");
    await page.getByRole("button", { name: "Save Project" }).click();
    await expect(page.getByRole("button", { name: /Saved \(1\)/ })).toBeVisible();

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export JSON" }).click(),
    ]);
    const downloadPath = path.join(os.tmpdir(), `motion-export-${Date.now()}.json`);
    await download.saveAs(downloadPath);
    const exportedRaw = fs.readFileSync(downloadPath, "utf8");
    const exportedJson = JSON.parse(exportedRaw);
    expect(exportedJson.version).toBe(1);
    expect(exportedJson.name).toBe("Badge Burst Linked");
    expect(Object.keys(exportedJson.compositions).length).toBe(2);

    await page.getByRole("button", { name: "New Blank" }).click();
    await page.getByLabel("Project Name").fill("Second Project");
    await page.getByRole("button", { name: "Save Project" }).click();
    await expect(page.getByRole("button", { name: /Saved \(2\)/ })).toBeVisible();

    await page.reload();
    await expect(page.getByRole("button", { name: /Saved \(2\)/ })).toBeVisible();
    await page.getByRole("button", { name: /Saved \(2\)/ }).click();
    await page.getByRole("button", { name: /^Badge Burst Linked/ }).click();

    await expect(page.getByLabel("Project Name")).toHaveValue("Badge Burst Linked");
    await expect(page.locator('[data-testid^="layer-bar-"]')).toHaveCount(2);
    await expect(page.locator('[data-testid^="layer-bar-"]').nth(0)).toHaveAttribute(
      "data-duration-ms",
      "1000",
    );
    await expect(page.locator('[data-testid^="layer-bar-"]').nth(1)).toHaveAttribute(
      "data-duration-ms",
      "4000",
    );
    await expect(page.locator('[data-layer-kind="comp"]')).toHaveCount(1);
    await playheadInput.fill(String(staggeredStart + 10));
    await playheadInput.press("Enter");
    await expect(page.locator('[data-layer-kind="comp"]')).toHaveCount(2);
    await expect(page.locator('[data-layer-kind="comp"] text', { hasText: "LIVE" })).toHaveCount(2);

    const precomp = Object.values(exportedJson.compositions).find(
      (c: unknown) => (c as { name: string }).name === "Precomp 1",
    ) as { layers: Array<{ name: string; tracks: { path?: Array<{ curve: unknown[] }> } }> };
    const exportedBadge = precomp.layers.find((l) => l.name === "Badge Shape");
    expect(exportedBadge?.tracks.path?.length).toBe(2);
    expect(exportedBadge?.tracks.path?.[0].curve.length).toBeGreaterThan(2);

    try {
      await page.getByLabel("Import project JSON").setInputFiles(downloadPath);
      await expect(page.getByLabel("Project Name")).toHaveValue("Badge Burst Linked");
      await expect(page.locator('[data-testid^="layer-bar-"]')).toHaveCount(2);
      await playheadInput.fill(String(staggeredStart + 10));
      await playheadInput.press("Enter");
      await expect(page.locator('[data-layer-kind="comp"]')).toHaveCount(2);
    } finally {
      fs.rmSync(downloadPath, { force: true });
    }
  });

  test("double-click opens precomps, multi-span highlight batch-sets easing, and splitters resize layout", async ({
    page,
  }) => {
    await page.goto("/#motion-studio");
    await page.getByRole("button", { name: "Hover Cards", exact: true }).click();

    // 1. Double-click precomp item name enters Hover Card comp & shows Back to Main Comp button
    await page.getByRole("button", { name: "Hover Card Left", exact: true }).dblclick();
    await expect(page.getByRole("navigation", { name: "Composition hierarchy" })).toContainText(
      "Hover Card",
    );
    await expect(page.getByTestId("back-to-main-comp-btn")).toContainText("Back to Main Comp");

    // Click Back to Main Comp button to return to root, extend comp bar past 1200ms, then double-click to re-enter
    await page.getByTestId("back-to-main-comp-btn").click();
    await expect(page.getByTestId("back-to-main-comp-btn")).toHaveCount(0);

    const firstCompBar = page.locator('[data-testid^="layer-bar-"]').first();
    await expect(firstCompBar).toHaveAttribute("data-duration-ms", "1200");
    const firstRightTrim = page.locator('[data-testid^="layer-trim-right-"]').first();
    const trimBox = await firstRightTrim.boundingBox();
    expect(trimBox).not.toBeNull();
    if (trimBox) {
      await page.mouse.move(trimBox.x + trimBox.width / 2, trimBox.y + trimBox.height / 2);
      await page.mouse.down();
      await page.mouse.move(trimBox.x + 120, trimBox.y + trimBox.height / 2, { steps: 6 });
      await page.mouse.up();
    }
    expect(Number(await firstCompBar.getAttribute("data-duration-ms"))).toBeGreaterThan(1250);

    await firstCompBar.dblclick();
    await expect(page.getByRole("navigation", { name: "Composition hierarchy" })).toContainText(
      "Hover Card",
    );

    // 2. Only keyframed tracks are shown when expanded, and + Attribute reveals unused attributes
    await page.getByRole("button", { name: "Expand tracks for Card Description" }).click();
    await expect(page.locator('[data-testid^="track-row-"]')).toHaveCount(2);
    await page.locator('[data-testid^="add-attribute-btn-"]').first().click();
    await page.locator('[data-testid^="add-attr-option-"][data-testid$="-rotation"]').first().click();
    await expect(page.locator('[data-testid^="track-row-"]')).toHaveCount(3);

    // 3. Highlight multiple spans via Select All Spans and batch-apply Spring easing to all
    const selectAllBtn = page.getByTestId("select-all-spans-btn");
    await expect(selectAllBtn).toBeVisible();
    await selectAllBtn.click();
    await expect(page.getByTestId("selected-span-count")).toContainText(/spans/);
    await page.getByRole("button", { name: "Spring", exact: true }).click();
    await expect(page.getByTestId("active-easing-preset")).toHaveText("Spring");

    // Verify individual spans now all share Spring
    const descSpans = page.getByRole("button", { name: /Select easing span for Card Description/ });
    await descSpans.first().click();
    await expect(page.getByTestId("active-easing-preset")).toHaveText("Spring");
    await descSpans.last().click();
    await expect(page.getByTestId("active-easing-preset")).toHaveText("Spring");

    // Shift+Click adds second span back into multi-selection
    await descSpans.first().click({ modifiers: ["Shift"] });
    await expect(page.getByTestId("selected-span-count")).toHaveText("2 spans");

    // 4. Resize right sidebar and timeline height via splitters -> preview auto-scales & persists
    const zoomIndicator = page.getByLabel("Canvas zoom percentage");
    const zoomBeforeResize = await zoomIndicator.textContent();

    const rightSplitter = page.getByTestId("resize-right-panel");
    const rightBefore = Number(await rightSplitter.getAttribute("aria-valuenow"));
    const rBox = await rightSplitter.boundingBox();
    expect(rBox).not.toBeNull();
    if (rBox) {
      await page.mouse.move(rBox.x + rBox.width / 2, rBox.y + rBox.height / 2);
      await page.mouse.down();
      await page.mouse.move(rBox.x - 60, rBox.y + rBox.height / 2, { steps: 5 });
      await page.mouse.up();
    }
    const rightAfter = Number(await rightSplitter.getAttribute("aria-valuenow"));
    expect(rightAfter).toBeGreaterThan(rightBefore + 30);

    const heightSplitter = page.getByTestId("resize-timeline-height");
    await heightSplitter.scrollIntoViewIfNeeded();
    const heightBefore = Number(await heightSplitter.getAttribute("aria-valuenow"));
    const hBox = await heightSplitter.boundingBox();
    expect(hBox).not.toBeNull();
    if (hBox) {
      await page.mouse.move(hBox.x + hBox.width / 2, hBox.y + hBox.height / 2);
      await page.mouse.down();
      await page.mouse.move(hBox.x + hBox.width / 2, hBox.y - 80, { steps: 5 });
      await page.mouse.up();
    }
    const heightAfter = Number(await heightSplitter.getAttribute("aria-valuenow"));
    expect(heightAfter).toBeGreaterThan(heightBefore + 25);

    // Canvas preview zoom automatically re-scaled when the stage shrunk
    await expect(zoomIndicator).not.toHaveText(zoomBeforeResize ?? "");

    // Reload and verify layout persisted
    await page.reload();
    await expect(page.getByTestId("resize-right-panel")).toHaveAttribute(
      "aria-valuenow",
      String(rightAfter),
    );
    await expect(page.getByTestId("resize-timeline-height")).toHaveAttribute(
      "aria-valuenow",
      String(heightAfter),
    );
  });
});
