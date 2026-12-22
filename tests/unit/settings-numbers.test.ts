import { afterEach, describe, expect, it, vi } from "vitest";
import { get } from "svelte/store";

// Text size and line spacing are restored within the ranges the Aa panel
// offers (#213), so a hand-edited or out-of-range value can't load at a size
// the panel can't show or reach.

async function loadSettingsWith(stored: string | null) {
  vi.stubGlobal("localStorage", { getItem: () => stored, setItem: () => {} });
  vi.resetModules();
  const mod = await import("../../src/lib/stores/settings");
  return { s: get(mod.settings), mod };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the stored text size", () => {
  it("restores any size in 10..32", async () => {
    for (const size of [10, 14, 24, 32]) {
      expect((await loadSettingsWith(JSON.stringify({ fontSize: size }))).s.fontSize).toBe(size);
    }
  });

  it("keeps an out-of-range size within the range", async () => {
    expect((await loadSettingsWith(JSON.stringify({ fontSize: 99 }))).s.fontSize).toBe(32);
    expect((await loadSettingsWith(JSON.stringify({ fontSize: 2 }))).s.fontSize).toBe(10);
  });

  it("falls back to the default for anything that isn't a number", async () => {
    for (const bad of ["20", null, true]) {
      const { s, mod } = await loadSettingsWith(JSON.stringify({ fontSize: bad }));
      expect(s.fontSize).toBe(mod.DEFAULT_FONT_SIZE);
    }
  });
});

describe("the stored line spacing", () => {
  it("restores the newly allowed tighter and looser values", async () => {
    for (const lh of [1.0, 1.2, 2.5, 3.0]) {
      expect((await loadSettingsWith(JSON.stringify({ lineHeight: lh }))).s.lineHeight).toBe(lh);
    }
  });

  it("keeps an out-of-range value within 1.0..3.0", async () => {
    expect((await loadSettingsWith(JSON.stringify({ lineHeight: 0.4 }))).s.lineHeight).toBe(1.0);
    expect((await loadSettingsWith(JSON.stringify({ lineHeight: 9 }))).s.lineHeight).toBe(3.0);
  });

  it("falls back to 1.7 for anything that isn't a number", async () => {
    for (const bad of ["2", null, {}]) {
      expect((await loadSettingsWith(JSON.stringify({ lineHeight: bad }))).s.lineHeight).toBe(1.7);
    }
  });
});

describe("the stored Split preview side (#233)", () => {
  it("defaults to the right", async () => {
    expect((await loadSettingsWith(null)).s.splitPreviewSide).toBe("right");
  });

  it("restores left and right, and anything else falls back to the right", async () => {
    expect((await loadSettingsWith(JSON.stringify({ splitPreviewSide: "left" }))).s.splitPreviewSide).toBe("left");
    expect((await loadSettingsWith(JSON.stringify({ splitPreviewSide: "right" }))).s.splitPreviewSide).toBe("right");
    for (const bad of ["LEFT", "top", 1, null]) {
      expect((await loadSettingsWith(JSON.stringify({ splitPreviewSide: bad }))).s.splitPreviewSide).toBe("right");
    }
  });
});

describe("the stored text direction (#220)", () => {
  it("defaults to auto, restores rtl and ltr, and falls back to auto otherwise", async () => {
    expect((await loadSettingsWith(null)).s.textDirection).toBe("auto");
    expect((await loadSettingsWith(JSON.stringify({ textDirection: "rtl" }))).s.textDirection).toBe("rtl");
    expect((await loadSettingsWith(JSON.stringify({ textDirection: "ltr" }))).s.textDirection).toBe("ltr");
    for (const bad of ["RTL", "up", 1, null]) {
      expect((await loadSettingsWith(JSON.stringify({ textDirection: bad }))).s.textDirection).toBe("auto");
    }
  });
});
