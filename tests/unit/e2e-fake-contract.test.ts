import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The end-to-end tests run the real frontend against a fake backend
// (tests/e2e/support/fake-backend.ts). A fake that drifts from the real
// backend makes those tests pass for the wrong reason, so these pin it to the
// Rust source.

const fake = readFileSync("tests/e2e/support/fake-backend.ts", "utf8");
const lib = readFileSync("src-tauri/src/lib.rs", "utf8");
const commands = readFileSync("src-tauri/src/commands.rs", "utf8");

function between(src: string, tag: string): string {
  const m = src.match(new RegExp(`// <${tag}>([\\s\\S]*?)// </${tag}>`));
  if (!m) throw new Error(`marker <${tag}> not found in the fake backend`);
  return m[1];
}

describe("e2e fake backend", () => {
  it("handles exactly the commands the Rust app registers", () => {
    const block = lib.match(/generate_handler!\[([\s\S]*?)\]/);
    expect(block, "generate_handler! not found in lib.rs").not.toBeNull();
    const rust = [...block![1].matchAll(/([a-z_]+)\s*,/g)].map((m) => m[1]).sort();

    const faked = [...between(fake, "app-commands").matchAll(/^\s{4}([a-z_]+):/gm)].map((m) => m[1]).sort();

    expect(rust.length).toBeGreaterThan(10);
    expect(faked).toEqual(rust);
  });

  it("refuses the same file extensions as commands.rs", () => {
    const rust = commands.match(/const ALLOWED_TEXT_EXTENSIONS: &\[&str\] = &\[([^\]]*)\];/);
    expect(rust, "ALLOWED_TEXT_EXTENSIONS not found").not.toBeNull();
    const fromRust = [...rust![1].matchAll(/"([^"]+)"/g)].map((m) => m[1]).sort();
    const fromFake = [...between(fake, "allowed-extensions").matchAll(/"([^"]+)"/g)].map((m) => m[1]).sort();
    expect(fromFake).toEqual(fromRust);
  });
});
