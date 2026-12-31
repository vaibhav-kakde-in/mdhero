import { test, expect, type Page } from "@playwright/test";
import { launch, fake } from "./support/app";

// "Copied" from the More menu showed the same red warning as an error. The
// toast now shows a success, and a failed copy still shows an error.

const A = "/docs/notes.md";

test.afterEach(async ({ page }) => {
  expect(await fake.unknown(page)).toEqual([]);
});

/** The clipboard as the test wants it: writes that succeed, or that are refused. */
async function clipboard(page: Page, works: boolean) {
  await page.addInitScript((ok) => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: () => (ok ? Promise.resolve() : Promise.reject(new Error("refused"))) },
      configurable: true,
    });
  }, works);
}

async function copyFromMore(page: Page) {
  await page.setViewportSize({ width: 700, height: 600 });
  await launch(page, { files: { [A]: "# Notes\n\nSome text.\n" }, openAtLaunch: [A] });
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.locator(".more-dropdown").getByText("Copy as Markdown").click();
}

test("a copy that worked shows a success toast", async ({ page }) => {
  await clipboard(page, true);
  await copyFromMore(page);
  const toast = page.locator(".toast", { hasText: "Copied!" });
  await expect(toast).toBeVisible();
  await expect(toast).toHaveClass(/toast-success/);
  await expect(toast).toHaveAttribute("role", "status");
});

test("a copy that failed still shows an error toast", async ({ page }) => {
  await clipboard(page, false);
  await copyFromMore(page);
  const toast = page.locator(".toast", { hasText: "Failed" });
  await expect(toast).toBeVisible();
  await expect(toast).toHaveClass(/toast-error/);
  await expect(toast).toHaveAttribute("role", "alert");
});
