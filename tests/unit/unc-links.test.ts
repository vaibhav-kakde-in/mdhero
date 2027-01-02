import { describe, expect, it } from "vitest";
import { getBaseDir } from "../../src/lib/tauri/files";
import { resolveLocalPath } from "../../src/lib/renderer/pipeline";

describe("UNC network paths (#293)", () => {
  it("preserves the UNC prefix in getBaseDir", () => {
    expect(getBaseDir("\\\\server\\share\\docs\\a.md")).toBe("\\\\server\\share\\docs");
    expect(getBaseDir("\\\\server\\share\\a.md")).toBe("\\\\server\\share");
  });

  it("resolves sibling and parent relative links on a UNC path", () => {
    const baseDir = getBaseDir("\\\\server\\share\\docs\\a.md");
    expect(resolveLocalPath("./b.md", baseDir)).toBe("\\\\server\\share\\docs\\b.md");
    expect(resolveLocalPath("b.md", baseDir)).toBe("\\\\server\\share\\docs\\b.md");
    expect(resolveLocalPath("../other/c.md", baseDir)).toBe("\\\\server\\share\\other\\c.md");
    expect(resolveLocalPath("./my%20doc.md", baseDir)).toBe("\\\\server\\share\\docs\\my doc.md");
  });

  it("does not traverse above the UNC share root", () => {
    const baseDir = getBaseDir("\\\\server\\share\\docs\\a.md");
    expect(resolveLocalPath("../../../escape.md", baseDir)).toBe("\\\\server\\share\\escape.md");
  });

  it("handles mixed slashes in a UNC path", () => {
    expect(getBaseDir("\\\\server\\share/docs/a.md")).toBe("\\\\server\\share\\docs");
    expect(resolveLocalPath("sub/b.md", "\\\\server\\share/docs")).toBe(
      "\\\\server\\share\\docs\\sub\\b.md"
    );
  });

  it("preserves POSIX root, POSIX nested, and Windows drive paths", () => {
    expect(getBaseDir("/Users/me/docs/a.md")).toBe("/Users/me/docs");
    expect(resolveLocalPath("./b.md", "/Users/me/docs")).toBe("/Users/me/docs/b.md");
    expect(resolveLocalPath("./b.md", "/")).toBe("/b.md");
    expect(getBaseDir("C:\\Users\\me\\docs\\a.md")).toBe("C:/Users/me/docs");
    expect(resolveLocalPath("./b.md", "C:/Users/me/docs")).toBe("C:\\Users\\me\\docs\\b.md");
    expect(getBaseDir("a.md")).toBe(".");
  });

  it("passes absolute UNC paths through unchanged", () => {
    expect(resolveLocalPath("\\\\other\\share\\x.md", "\\\\server\\share\\docs")).toBe(
      "\\\\other\\share\\x.md"
    );
  });
});
