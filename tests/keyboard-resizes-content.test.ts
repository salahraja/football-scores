import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Safari 27.3 (2026-12-14) supports the viewport tag's interactive-widget key; Chrome and Firefox already did. With resizes-content the
// page shrinks to the space above the on-screen keyboard, so a field near the bottom (the onboarding's club search) and anything fixed to
// the bottom stay above the keyboard instead of behind it (Salah, 2026-12-17: "go ahead").
const layout = readFileSync("src/layouts/Page.astro", "utf8");
const pages = readFileSync("scripts/api/pages.mjs", "utf8");

describe("the page makes room for the on-screen keyboard", () => {
  it("in the app", () => {
    expect(layout).toMatch(/<meta name="viewport" content="[^"]*interactive-widget=resizes-content/);
  });
  it("on the league pages", () => {
    expect(pages).toMatch(/<meta name="viewport" content="[^"]*interactive-widget=resizes-content/);
  });
});
