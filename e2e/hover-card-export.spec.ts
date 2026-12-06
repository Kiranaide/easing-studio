import { execFileSync } from "node:child_process";
import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const formats = {
  react: ["HoverCard.tsx", "hoverCardMotion.ts", "HoverCard.css", "assets/artwork-1.svg"],
  gsap: ["HoverCard.tsx", "hoverCardMotion.ts", "HoverCard.css", "assets/artwork-1.svg"],
  css: ["HoverCard.tsx", "HoverCard.css", "assets/artwork-1.svg"],
  motion: ["HoverCard.tsx", "hoverCardMotion.ts", "HoverCard.css", "assets/artwork-1.svg"],
  html: ["hover-card.html"],
};

const baselineBytes = { react: 102382, gsap: 102685, css: 7114, motion: 101879, html: 100487 };

async function openHoverCardExport(page: Page) {
  await page.goto("/#motion-studio");
  await page.getByRole("button", { name: "Hover Cards", exact: true }).click();
  await page.getByTestId("motion-export-tab").click();
}

async function seekAnimations(page: Page, timeMs: number) {
  await page.evaluate((t) => {
    for (const anim of document.getAnimations()) {
      anim.pause();
      anim.currentTime = t;
    }
  }, timeMs);
}

for (const format of Object.keys(formats) as (keyof typeof formats)[]) {
  const filenames = formats[format];
  test(`Hover Card ${format} export downloads, bundles, and plays analytically`, async ({ page, context }, testInfo) => {
    await openHoverCardExport(page);
    const compositions = page.getByLabel("Export composition target");
    const hoverCard = compositions.getByRole("option", { name: /^Hover Card \(Precomp/ });
    await compositions.selectOption({ label: await hoverCard.innerText() });
    await page.getByLabel("Export component format").selectOption(format);

    const files = page.getByRole("tablist", { name: "Exported component files" });
    await expect(files.getByRole("tab")).toHaveText(filenames);

    const directory = testInfo.outputPath("export");
    await mkdir(directory, { recursive: true });
    let sourceBytes = 0;

    for (const filename of filenames) {
      await files.getByRole("tab", { name: filename }).click();
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name: `Download ${filename}`, exact: true }).last().click(),
      ]);
      const expectedLeaf = filename.split("/").pop()!;
      expect(download.suggestedFilename()).toBe(expectedLeaf);
      const filePath = path.join(directory, filename);
      await mkdir(path.dirname(filePath), { recursive: true });
      await download.saveAs(filePath);
      const downloaded = await readFile(filePath, "utf8");
      expect(downloaded).toBe(await page.getByTestId("motion-export-code").textContent());
      if (!filename.startsWith("assets/")) {
        sourceBytes += Buffer.byteLength(downloaded);
      }
    }

    const exported = await context.newPage();
    const errors: string[] = [];
    exported.on("pageerror", (error) => errors.push(error.message));

    if (format === "html") {
      await exported.setContent(await readFile(path.join(directory, filenames[0]), "utf8"));
    } else {
      await symlink(path.resolve("node_modules"), path.join(directory, "node_modules"), "junction");
      const entry = path.join(directory, "entry.tsx");
      await writeFile(
        entry,
        `import { createRoot } from "react-dom/client";
import { HoverCard } from "./HoverCard";
createRoot(document.body).render(<HoverCard />);`,
      );
      const output = testInfo.outputPath("bundle");
      execFileSync(
        "bun",
        ["build", entry, "--target=browser", "--format=iife", "--loader:.svg=dataurl", "--outdir", output],
      );
      await exported.addStyleTag({ path: path.join(output, "entry.css") });
      await exported.addScriptTag({ path: path.join(output, "entry.js") });
    }

    const scene = exported.getByRole("img", { name: "Hover Card" });
    await expect(scene).toHaveAttribute("viewBox", "0 0 400 380");
    const artwork = scene.locator("image");
    if (format === "html") {
      await expect(artwork).toHaveAttribute("href", /^data:image\/svg\+xml/);
    } else {
      await expect(artwork).toHaveAttribute("href", /artwork-1.*\.svg$/);
    }

    const titleGroup = scene.locator("g", { has: exported.locator("text", { hasText: "Twilight Hover Card" }) });
    const shellGroup = scene.locator("g:has(> path)");

    if (format === "gsap") {
      // GSAP drives CSS inline styles via its own timeline; verify controlled progress scrubbing works too
      await exported.waitForTimeout(50);
      const midEntry = path.join(directory, "entry-scrub.tsx");
      await writeFile(
        midEntry,
        `import { createRoot } from "react-dom/client";
import { HoverCard } from "./HoverCard";
const p = Number(new URLSearchParams(location.search).get("p") ?? "0");
createRoot(document.body).render(<HoverCard progress={p} />);`,
      );
      const scrubOut = testInfo.outputPath("bundle-scrub");
      execFileSync(
        "bun",
        ["build", midEntry, "--target=browser", "--format=iife", "--loader:.svg=dataurl", "--outdir", scrubOut],
      );

      const sampleAt = async (p: number) => {
        const sub = await context.newPage();
        await sub.goto(`about:blank?p=${p}`);
        await sub.addStyleTag({ path: path.join(scrubOut, "entry-scrub.css") });
        await sub.addScriptTag({ path: path.join(scrubOut, "entry-scrub.js") });
        await sub.waitForTimeout(30);
        const s = sub.getByRole("img", { name: "Hover Card" });
        const tg = s.locator("g", { has: sub.locator("text", { hasText: "Twilight Hover Card" }) });
        const sg = s.locator("g:has(> path)");
        const res = {
          opacity: Number(await tg.evaluate((el) => getComputedStyle(el).opacity)),
          transform: await sg.evaluate((el) => getComputedStyle(el).transform),
        };
        await sub.close();
        return res;
      };

      const at0 = await sampleAt(0);
      const atMid = await sampleAt(0.55);
      const atEnd = await sampleAt(0.95);
      expect(at0.opacity).toBeCloseTo(0, 2);
      expect(atMid.opacity).toBeGreaterThan(0.1);
      expect(atMid.opacity).toBeLessThan(0.95);
      expect(atMid.transform).not.toBe(at0.transform);
      expect(atEnd.opacity).toBeCloseTo(1, 2);
    } else {
      await seekAnimations(exported, 0);
      const opacity0 = Number(await titleGroup.evaluate((el) => getComputedStyle(el).opacity));
      const transform0 = await shellGroup.evaluate((el) => getComputedStyle(el).transform);
      expect(opacity0).toBeCloseTo(0, 2);

      await seekAnimations(exported, 662);
      const opacityMid = Number(await titleGroup.evaluate((el) => getComputedStyle(el).opacity));
      const transformMid = await shellGroup.evaluate((el) => getComputedStyle(el).transform);
      expect(opacityMid).toBeGreaterThan(0.1);
      expect(opacityMid).toBeLessThan(0.95);
      expect(transformMid).not.toBe(transform0);

      await seekAnimations(exported, 1100);
      const opacityEnd = Number(await titleGroup.evaluate((el) => getComputedStyle(el).opacity));
      expect(opacityEnd).toBeCloseTo(1, 2);
    }

    // Analytical source code should stay far below the original baked baseline.
    // CSS now animates transforms, triggers, and reduced-motion (previously opacity-only), so its budget is <= baselineBytes.css.
    const inlineAssetBytes = format === "html" ? Buffer.byteLength((await artwork.getAttribute("href"))!) : 0;
    const budget = format === "css" ? baselineBytes.css : (baselineBytes[format] - inlineAssetBytes) / 2;
    expect(sourceBytes - inlineAssetBytes).toBeLessThanOrEqual(budget);
    testInfo.annotations.push({
      type: "export bytes",
      description: `${baselineBytes[format]} to ${sourceBytes}`,
    });
    expect(errors).toEqual([]);
  });
}

test("Export panel supports Trigger selector, Inline assets toggle, and ZIP download", async ({ page }, testInfo) => {
  await openHoverCardExport(page);
  const compositions = page.getByLabel("Export composition target");
  const hoverCard = compositions.getByRole("option", { name: /^Hover Card \(Precomp/ });
  await compositions.selectOption({ label: await hoverCard.innerText() });
  await page.getByLabel("Export component format").selectOption("react");

  const files = page.getByRole("tablist", { name: "Exported component files" });
  await expect(files.getByRole("tab")).toContainText(["assets/artwork-1.svg"]);
  await expect(page.getByTestId("export-diagnostics")).toContainText(/Extracted 1 embedded asset/);

  // Toggle Inline assets on -> asset file tab disappears and data URI is inlined
  await page.getByTestId("export-inline-assets-toggle").check();
  await expect(files.getByRole("tab")).toHaveText(["HoverCard.tsx", "hoverCardMotion.ts", "HoverCard.css"]);
  await expect(page.getByTestId("motion-export-code")).toContainText("data:image/svg+xml");

  // Toggle Inline assets back off and switch Trigger to hover
  await page.getByTestId("export-inline-assets-toggle").uncheck();
  await page.getByTestId("export-trigger-select").selectOption("hover");
  await expect(page.getByTestId("motion-export-code")).toContainText('trigger = "hover"');

  // Download ZIP and verify real ZIP magic header PK\x03\x04
  const [zipDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("export-download-zip").click(),
  ]);
  expect(zipDownload.suggestedFilename()).toBe("hover-card-react.zip");
  const zipPath = testInfo.outputPath("hover-card-react.zip");
  await zipDownload.saveAs(zipPath);
  const zipBytes = await readFile(zipPath);
  expect(zipBytes[0]).toBe(0x50); // 'P'
  expect(zipBytes[1]).toBe(0x4b); // 'K'
  expect(zipBytes[2]).toBe(0x03);
  expect(zipBytes[3]).toBe(0x04);
});

test("Hover Card Stage HTML keeps both staggered precomp instances analytically", async ({ page, context }) => {
  await openHoverCardExport(page);
  await page.getByLabel("Export component format").selectOption("html");
  await expect(page.getByRole("tab", { name: "hover-card-stage.html" })).toBeVisible();
  const html = await page.getByTestId("motion-export-code").textContent();
  const exported = await context.newPage();
  await exported.setContent(html!);

  const scene = exported.getByRole("img", { name: "Hover Card Stage" });
  const visibleCards = () =>
    scene.locator("g:has(> image)").evaluateAll((els) =>
      els
        .filter((el) => getComputedStyle(el).visibility === "visible")
        .map((el) => {
          // Walk up to parent group transform to verify staggered positions
          const parent = el.parentElement;
          return `${getComputedStyle(parent ?? el).transform}|${getComputedStyle(el).transform}`;
        }),
    );

  await seekAnimations(exported, 100);
  expect((await visibleCards()).length).toBe(1);

  await seekAnimations(exported, 400);
  const both = await visibleCards();
  expect(both.length).toBe(2);
  expect(new Set(both).size).toBe(2);

  await seekAnimations(exported, 1500);
  expect((await visibleCards()).length).toBe(0);
});
