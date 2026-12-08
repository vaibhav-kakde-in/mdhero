import { test, expect, type Page } from "@playwright/test";
import { launch, openPath, fake } from "./support/app";

// An image edited on disk kept showing its old picture, even after reopening
// the document: its URL never changed, and the asset protocol sends no caching
// headers, so the web view served the picture it had already decoded.
// Reading the document from disk again must fetch its images again.

const DOC = "/notes/prep.md";
const IMAGE = "/notes/captures/diagram.svg";
const MARKDOWN = "# Prep\n\n![diagram](captures/diagram.svg)\n";

/** An SVG whose width tells which version the page is showing. */
const svg = (width: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="20"><rect width="${width}" height="20" fill="teal"/></svg>`;

test.afterEach(async ({ page }) => {
  expect(await fake.unknown(page)).toEqual([]);
});

/** Answer the page's image requests with whatever `onDisk.svg` holds at the time. */
async function serveImage(page: Page) {
  const onDisk = { svg: svg(40), requests: 0 };
  await page.route("**/__asset/**", async (route) => {
    expect(decodeURIComponent(new URL(route.request().url()).pathname)).toBe(`/__asset/${IMAGE}`);
    onDisk.requests += 1;
    await route.fulfill({ contentType: "image/svg+xml", body: onDisk.svg });
  });
  return onDisk;
}

const shownWidth = (page: Page) =>
  page.locator("img[alt='diagram']").evaluate((img: HTMLImageElement) => img.complete ? img.naturalWidth : 0);

test("reopening the document shows an image edited since", async ({ page }) => {
  const onDisk = await serveImage(page);
  await launch(page, { files: { [DOC]: MARKDOWN }, openAtLaunch: [DOC], serveAssets: true });
  await expect.poll(() => shownWidth(page)).toBe(40);

  onDisk.svg = svg(80);
  await openPath(page, DOC);

  await expect.poll(() => shownWidth(page)).toBe(80);
  expect(onDisk.requests).toBe(2);
});

test("a reload from disk by the watcher shows an image edited since", async ({ page }) => {
  const onDisk = await serveImage(page);
  await launch(page, { files: { [DOC]: MARKDOWN }, openAtLaunch: [DOC], serveAssets: true });
  await expect.poll(() => shownWidth(page)).toBe(40);

  onDisk.svg = svg(80);
  await fake.setFile(page, DOC, `${MARKDOWN}\nA line added next to the new picture.\n`);
  await fake.emit(page, "file-changed", { path: DOC });

  await expect(page.locator("main")).toContainText("A line added next to the new picture.");
  await expect.poll(() => shownWidth(page)).toBe(80);
});
