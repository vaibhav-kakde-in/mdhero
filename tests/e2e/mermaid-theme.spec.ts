import { test, expect, type Page } from "@playwright/test";
import { launch, fake } from "./support/app";

// A diagram kept the colours of the theme it was drawn in until its tab was
// shown again. Switching the theme now draws the shown diagrams again, through
// the same strict Mermaid set-up and sanitizer, labels included.

const A = "/docs/flow.md";
const DOC = "# Flow\n\n```mermaid\nflowchart LR\n  Start --> Middle --> Finish\n```\n";

test.afterEach(async ({ page }) => {
  expect(await fake.unknown(page)).toEqual([]);
});

const diagram = (page: Page) => page.locator(".mermaid-diagram");
const labels = (page: Page) => diagram(page).locator("svg").evaluate((svg) => svg.textContent ?? "");
/** The fill of the diagram's first node box. */
const nodeFill = (page: Page) =>
  diagram(page).locator("svg .node rect, svg .node polygon, svg .node path").first().evaluate((el) => getComputedStyle(el).fill);

test("switching to dark and back draws the diagram in each theme, with its labels", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await launch(page, { files: { [A]: DOC }, openAtLaunch: [A] });
  await expect(diagram(page)).toHaveAttribute("data-mermaid-theme", "default");
  const light = await nodeFill(page);

  await page.emulateMedia({ colorScheme: "dark" });
  await expect(diagram(page)).toHaveAttribute("data-mermaid-theme", "dark");
  expect(await nodeFill(page)).not.toBe(light);
  for (const label of ["Start", "Middle", "Finish"]) expect(await labels(page)).toContain(label);

  await page.emulateMedia({ colorScheme: "light" });
  await expect(diagram(page)).toHaveAttribute("data-mermaid-theme", "default");
  expect(await nodeFill(page)).toBe(light);
  for (const label of ["Start", "Middle", "Finish"]) expect(await labels(page)).toContain(label);
});

test("the redrawn diagram is still sanitized: no script, no handlers", async ({ page }) => {
  const hostile = "# Flow\n\n```mermaid\nflowchart LR\n  A[\"<img src=x onerror=alert(1)>\"] --> B[\"<script>alert(2)</script>\"]\n```\n";
  await page.emulateMedia({ colorScheme: "light" });
  await launch(page, { files: { [A]: hostile }, openAtLaunch: [A] });
  await expect(diagram(page)).toHaveAttribute("data-mermaid-theme", "default");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(diagram(page)).toHaveAttribute("data-mermaid-theme", "dark");
  const unsafe = await diagram(page).evaluate((el) => ({
    scripts: el.querySelectorAll("script").length,
    handlers: [...el.querySelectorAll("*")].filter((n) => [...n.attributes].some((a) => a.name.startsWith("on"))).length,
  }));
  expect(unsafe).toEqual({ scripts: 0, handlers: 0 });
});
