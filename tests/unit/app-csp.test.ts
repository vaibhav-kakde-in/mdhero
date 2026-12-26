import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const config = JSON.parse(
  readFileSync(resolve(__dirname, "../../src-tauri/tauri.conf.json"), "utf8")
);

const sources = (name: string): string[] | undefined =>
  (config.app.security.csp as string)
    .split(";")
    .map((directive) => directive.trim().split(/\s+/))
    .find(([directive]) => directive === name)
    ?.slice(1);

describe("the app's security policy", () => {
  it.each(["default-src", "connect-src"])(
    "lets the Tauri IPC bridge through %s",
    (name) => {
      expect(sources(name)).toEqual(
        expect.arrayContaining(["'self'", "ipc:", "http://ipc.localhost"])
      );
    }
  );
});
