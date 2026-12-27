import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// WebKit, the web view on macOS and Linux, ignores the unprefixed
// `user-select`: it acts on `-webkit-user-select` only. A rule with just
// `user-select: none` therefore does nothing there; a right-click on a tab
// selected part of its name. Every `user-select` declaration needs the prefixed
// one, with the same value, in the same rule.

const ROOT = join(process.cwd(), "src");

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(svelte|css)$/.test(name) ? [path] : [];
  });
}

/** Declarations of the unprefixed property, with the rule block around each. */
function unprefixed(text: string): { value: string; block: string; line: number }[] {
  const found: { value: string; block: string; line: number }[] = [];
  for (const m of text.matchAll(/^[ \t]*user-select:\s*([a-z-]+)\s*;/gm)) {
    const at = m.index ?? 0;
    const block = text.slice(text.lastIndexOf("{", at) + 1, text.indexOf("}", at));
    found.push({ value: m[1], block, line: text.slice(0, at).split("\n").length });
  }
  return found;
}

describe("user-select in WebKit", () => {
  const files = sources(ROOT);

  it("finds the declarations it checks", () => {
    expect(files.flatMap((f) => unprefixed(readFileSync(f, "utf8"))).length).toBeGreaterThan(0);
  });

  it("every user-select declaration has its -webkit- twin in the same rule", () => {
    const missing = files.flatMap((file) =>
      unprefixed(readFileSync(file, "utf8"))
        .filter(({ value, block }) => !new RegExp(`-webkit-user-select:\\s*${value}\\s*;`).test(block))
        .map(({ line }) => `${relative(process.cwd(), file)}:${line}`)
    );
    expect(missing).toEqual([]);
  });
});
