import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { get } from "svelte/store";

// The picked theme is saved and loaded across launches (#176). The unit env has
// no localStorage, so each test installs one, then imports the store fresh:
// the saved value is read when the module loads.

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    data,
  };
}

async function freshThemeStore() {
  vi.resetModules();
  return import("../../src/lib/stores/theme");
}

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

describe("theme is remembered", () => {
  it.each(["light", "dark", "system"] as const)("loads a saved %s", async (mode) => {
    vi.stubGlobal("localStorage", memoryStorage({ "mdhero-theme": mode }));
    const { themeMode } = await freshThemeStore();
    expect(get(themeMode)).toBe(mode);
  });

  it("follows the system when nothing was saved", async () => {
    vi.stubGlobal("localStorage", memoryStorage());
    const { themeMode } = await freshThemeStore();
    expect(get(themeMode)).toBe("system");
  });

  it.each(["", "Light", "blue", '"dark"', "null"])("ignores a saved %j it does not know", async (bad) => {
    vi.stubGlobal("localStorage", memoryStorage({ "mdhero-theme": bad }));
    const { themeMode } = await freshThemeStore();
    expect(get(themeMode)).toBe("system");
  });

  it("saves every change", async () => {
    const storage = memoryStorage();
    vi.stubGlobal("localStorage", storage);
    const { themeMode, cycleTheme } = await freshThemeStore();
    themeMode.update(cycleTheme);
    expect(storage.data.get("mdhero-theme")).toBe("light");
    themeMode.update(cycleTheme);
    expect(storage.data.get("mdhero-theme")).toBe("dark");
  });

  it("still works when storage throws (private mode, quota)", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => { throw new Error("denied"); },
      setItem: () => { throw new Error("denied"); },
    });
    const { themeMode } = await freshThemeStore();
    expect(get(themeMode)).toBe("system");
    expect(() => themeMode.set("dark")).not.toThrow();
    expect(get(themeMode)).toBe("dark");
  });

  it("works with no storage at all", async () => {
    vi.stubGlobal("localStorage", undefined);
    const { themeMode } = await freshThemeStore();
    expect(get(themeMode)).toBe("system");
    expect(() => themeMode.set("light")).not.toThrow();
  });
});
