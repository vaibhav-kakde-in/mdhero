import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { get } from "svelte/store";
import { showToast, toasts } from "../../src/lib/stores/toast";

// Every toast wore the red warning icon, "Copied" included. A toast now says
// what kind of notice it is; a plain call stays an error, as before.

describe("toast kinds", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    toasts.set([]);
  });
  afterEach(() => vi.useRealTimers());

  it("a toast without a kind is an error, as every toast was", () => {
    showToast("Couldn't find notes.md");
    expect(get(toasts).map((t) => t.kind)).toEqual(["error"]);
  });

  it("keeps the kind it was given", () => {
    showToast("Copied!", 1600, "success");
    showToast("notes.md changed on disk", 3500, "info");
    expect(get(toasts).map((t) => [t.message, t.kind])).toEqual([
      ["Copied!", "success"],
      ["notes.md changed on disk", "info"],
    ]);
  });

  it("still goes away on its own", () => {
    showToast("Copied!", 1600, "success");
    vi.advanceTimersByTime(1600);
    expect(get(toasts)).toEqual([]);
  });
});
