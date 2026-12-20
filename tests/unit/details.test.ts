import { describe, expect, it, vi } from "vitest";

// The unit env has no DOM, so DOMPurify is a pass-through here: whatever these
// tests see is what the Markdown layer itself produced. The sanitizer is
// covered in tests/e2e/details.spec.ts.
vi.mock("dompurify", () => ({ default: { sanitize: (html: string) => html } }));

const { render } = await import("../../src/lib/renderer/pipeline");

/** The HTML without the attributes these tests are not about. */
const plain = (md: string) => flat(render(md).replace(/ (data-source-line|dir|id|tabindex)="[^"]*"/g, ""));
/** Line breaks between tags mean nothing in the page. */
const flat = (html: string) => html.replace(/>\n+/g, ">");
const count = (html: string, what: string) => html.split(what).length - 1;

describe("<details> sections (#266)", () => {
  it("renders the form GitHub documents use, with Markdown inside", () => {
    const html = plain("<details>\n<summary><b>Click to expand</b></summary>\n\nHidden **Markdown**:\n\n- one\n- two\n\n</details>\n\nAfter.");
    expect(html).toBe(
      "<details><summary><strong>Click to expand</strong></summary><p>Hidden <strong>Markdown</strong>:</p>" +
        "<ul><li>one</li><li>two</li></ul></details><p>After.</p>"
    );
  });

  it.each([
    ["summary on the same line", "<details><summary>T</summary>\n\nx\n\n</details>"],
    ["blank line before the summary", "<details>\n\n<summary>T</summary>\n\nx\n\n</details>"],
    ["no blank lines at all", "<details>\n<summary>T</summary>\nx\n</details>"],
    ["summary over several lines", "<details>\n<summary>\nT\n</summary>\n\nx\n\n</details>"],
    ["upper case, attributes", '<DETAILS class="a">\n<Summary id="b">T</SUMMARY>\n\nx\n\n</Details>'],
    ["Windows line endings", "<details>\r\n<summary>T</summary>\r\n\r\nx\r\n\r\n</details>"],
  ])("accepts %s", (_name, md) => {
    expect(plain(md)).toBe("<details><summary>T</summary><p>x</p></details>");
  });

  it("is open only when the document says so", () => {
    expect(plain("<details open>\n\nx\n\n</details>")).toContain('<details open="">');
    expect(plain('<details class="open" title="x open y">\n\nx\n\n</details>')).toContain("<details>");
  });

  it("works without a summary", () => {
    expect(plain("<details>\n\nx\n\n</details>")).toBe("<details><p>x</p></details>");
  });

  it("nests", () => {
    const html = plain("<details>\n<summary>A</summary>\n\n<details>\n<summary>B</summary>\n\nx\n\n</details>\n\ny\n\n</details>");
    expect(html).toBe("<details><summary>A</summary><details><summary>B</summary><p>x</p></details><p>y</p></details>");
  });

  it("closes right after a list, a paragraph or inside a list item", () => {
    expect(plain("<details>\n\n- one\n- two\n</details>\nAfter")).toBe("<details><ul><li>one</li><li>two</li></ul></details><p>After</p>");
    expect(plain("Before\n<details>\n\nx\n</details>")).toBe("<p>Before</p><details><p>x</p></details>");
    expect(plain("- item\n\n  <details>\n  <summary>T</summary>\n\n  x\n\n  </details>\n- next")).toMatch(
      /<li>\s*<p>item<\/p>\s*<details><summary>T<\/summary><p>x<\/p>\s*<\/details>\s*<\/li>/
    );
  });

  it("allows simple formatting and links in the summary", () => {
    const html = plain("<details>\n<summary><h3>Big</h3> <i>a</i> <code>**b** <c></code> *d* [e][r]</summary>\n\nx\n\n</details>\n\n[r]: https://example.com");
    expect(html).toContain(
      '<summary><strong>Big</strong> <em>a</em> <code>**b** &lt;c&gt;</code> <em>d</em> <a href="https://example.com">e</a></summary>'
    );
  });

  it("keeps what follows the summary on its line", () => {
    expect(plain("<details>\n<summary>T</summary> more\n\nx\n\n</details>")).toBe("<details><summary>T</summary><p>more</p><p>x</p></details>");
  });
});

describe("what is not a section stays as it was", () => {
  it.each([
    ["no closing line", "<details>\n<summary>T</summary>\n\nx"],
    ["a stray closing line", "x\n\n</details>"],
    ["a summary on its own", "<summary>T</summary>"],
    ["the tag inside a sentence", "Use <details> here\n\n</details>"],
    ["another tag", "<section>\n\nx\n\n</section>"],
    ["a lookalike", "<detailsx>\n\nx\n\n</detailsx>"],
  ])("%s", (_name, md) => {
    const html = plain(md);
    expect(html).not.toMatch(/<\/?(details|summary|section)/i);
    expect(html).toContain("&lt;");
  });

  it("code, fenced or indented, is never a section or the end of one", () => {
    expect(plain("```html\n<details>\n\nx\n\n</details>\n```")).not.toMatch(/<details/);
    expect(plain("    <details>\n\n    </details>")).not.toMatch(/<details/);
    const html = plain("<details>\n\n```\n</details>\n```\n\nstill inside\n\n</details>\n\nout");
    expect(html).toMatch(/<pre><code>&lt;\/details&gt;\n<\/code><\/pre><p>still inside<\/p><\/details><p>out<\/p>/);
  });

  it("an unclosed section doesn't take the next one with it", () => {
    const html = plain("<details>\n\na\n\n<details>\n\nb\n\n</details>\n\nc");
    expect(html).toBe("<p>&lt;details&gt;</p><p>a</p><details><p>b</p></details><p>c</p>");
  });

  it("loses no text when a section crosses the end of a list item", () => {
    const html = plain("- a\n\n  <details>\n\noutside\n\n</details>\n\nend");
    for (const word of ["a", "outside", "end"]) expect(html).toContain(word);
    expect(count(html, "<details")).toBe(count(html, "</details"));
  });
});

// #security: a document is attacker-controlled and rendered on the UI thread.
describe("hostile sections", () => {
  it("no attribute but a bare open ever reaches the output", () => {
    const html = render('<details open="x" ontoggle="alert(1)" style="position:fixed" id="i" class="c" name=\'n\'>\n<summary onclick="alert(2)" style="color:red">T</summary>\n\nx\n\n</details>');
    expect(flat(html)).toBe('<details open="" data-source-line="0"><summary dir="auto">T</summary><p dir="auto">x</p></details>');
  });

  it("other tags in a summary stay text", () => {
    const html = render("<details>\n<summary><img src=x onerror=alert(1)><b onclick=alert(2)>b</b><script>alert(3)</script></b></summary>\n\nx\n\n</details>");
    expect(html).not.toMatch(/<(img|b|script)/i);
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });

  it("unpaired and crossed formatting tags stay text and balanced", () => {
    for (const s of ["<b>x", "x</b>", "<b><i>x</b></i>", "<code>x", "<b><code>y</b></code>"]) {
      const html = plain(`<details>\n<summary>${s}</summary>\n\nx\n\n</details>`);
      for (const tag of ["strong", "em", "code"]) expect(count(html, `<${tag}>`)).toBe(count(html, `</${tag}>`));
    }
  });

  it("a javascript: link in a summary is refused", () => {
    expect(render("<details>\n<summary>[x](javascript:alert(1))</summary>\n\nx\n\n</details>")).not.toContain("href");
  });

  it("stops nesting at a fixed depth, and loses no text", () => {
    const n = 200;
    const html = render("<details>\n\n".repeat(n) + "deep\n\n" + "</details>\n\n".repeat(n));
    expect(count(html, "<details")).toBe(20);
    expect(count(html, "</details>")).toBe(20);
    expect(html).toContain("deep");
  });

  it("stays fast on crafted input", () => {
    const n = 20_000;
    const shapes: Record<string, string> = {
      "unclosed openers": "<details>\n\n".repeat(n),
      "closers only": "</details>\n\n".repeat(n),
      "nested pairs": "<details>\n\n".repeat(n) + "</details>\n\n".repeat(n),
      "openers in one paragraph": "x\n" + "<details>\n".repeat(n),
      "long attributes": "<details" + " a".repeat(100_000) + ">\n\nx\n\n</details>",
      "open quotes": ("<details " + "\"'".repeat(120) + ">\n\nx\n\n</details>\n\n").repeat(300),
      "unclosed summary": "<details>\n<summary>" + "</summary ".repeat(50_000) + "\n\nx\n\n</details>",
      "formatting tags": "<details>\n<summary>" + "<b>".repeat(1300) + "</summary>\n\nx\n\n</details>",
    };
    const base = "plain text\n\n".repeat(n * 2);
    render(base);
    let t = performance.now();
    render(base);
    const ordinary = performance.now() - t;
    for (const [name, doc] of Object.entries(shapes)) {
      t = performance.now();
      render(doc);
      expect(performance.now() - t, name).toBeLessThan(Math.max(1000, ordinary * 5));
    }
  });
});
