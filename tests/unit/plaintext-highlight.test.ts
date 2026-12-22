import { describe, it, expect, vi } from "vitest";

// Node env, no DOM: DOMPurify only sanitizes, so a passthrough keeps the
// highlighter's output visible to the assertions.
vi.mock("dompurify", () => ({ default: { sanitize: (html: string) => html } }));

const { render } = await import("../../src/lib/renderer/pipeline");

// Prose in a `text` fence (an email draft) came out with its apostrophes
// coloured as string delimiters: `text` was not a registered language, so the
// block fell through to highlightAuto, which guessed a programming language.
const PROSE = "Merci pour l'envoi. Je pense qu'il s'agit du bon fichier, j'ai vérifié.";

describe("plain-text code fences", () => {
  for (const lang of ["text", "txt", "plaintext"]) {
    it(`leaves a \`${lang}\` block uncoloured`, () => {
      const html = render("```" + lang + "\n" + PROSE + "\n```");
      expect(html).toContain(`class="language-${lang}"`);
      expect(html).not.toContain("hljs-");
    });
  }

  it("still highlights a real language", () => {
    const html = render("```js\nconst a = 'x';\n```");
    expect(html).toContain("hljs-string");
  });
});

// #158: a fence with no language, or one no grammar is registered for, went to
// highlightAuto, which read prose as Rust (apostrophes as lifetimes). Shown
// plain now, as GitHub does.
describe("fences with no language or an unknown one", () => {
  const FR = "Bonjour Eric, j'ai relu la maquette : l'écran 2 n'affiche pas le détail par BU.";
  const EN = "Hi Eric, I've read the draft. It's fine, but we don't ship it this week.";

  for (const [label, fence] of [["no language", "```"], ["an unknown language", "```klingon"]] as const) {
    it(`leaves prose in a fence with ${label} uncoloured`, () => {
      for (const prose of [FR, EN]) {
        const html = render(fence + "\n" + prose + "\n```");
        expect(html).not.toContain("hljs-");
        expect(html).toContain(prose); // shown exactly as written
      }
    });
  }

  it("still escapes what it shows", () => {
    const html = render("```\n<img src=x onerror=alert(1)> & <b>bold</b>\n```");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt; &amp; &lt;b&gt;bold&lt;/b&gt;");
    expect(html).not.toContain("<img");
  });

  it("keeps highlighting a block in a known language", () => {
    expect(render("```python\ndef f(x):\n    return 'y'\n```")).toContain("hljs-");
  });
});
