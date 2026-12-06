import { mount, RouterLinkStub } from "@vue/test-utils";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import HomeView from "../src/views/HomeView.vue";

// Salah, 2026-11-18, on an iPhone: "The bar is back on home only. Also the gradient should be only on the top like it is here" (the
// Leagues page). Safari paints the strip under the status bar in the body's colour (WebKit bug 301756). One colour, --top, is both the
// body's colour and the poster's top, and the poster fades from it to the page's own background near the top, like the league pages.
// Salah, 2026-12-05: "I like the faded gradient look at the top header area, but I don't want to do team colors anymore." So --top is the
// theme's own slate (light and dark each have theirs), the same on every game.
const css = readFileSync("src/styles/base.css", "utf8");
const tokens = readFileSync("src/styles/tokens.css", "utf8");

describe("Home's top: the slate fade, no club colours", () => {
  it("gives the body the poster's top colour, --top, and --top is the theme's slate", () => {
    expect(css).toMatch(/html:has\(\.poster\),\s*html:has\(\.poster\) body\s*\{[^}]*background-color:\s*var\(--top\)/);
    expect(css).toMatch(/html:has\(\.poster\)\s*\{\s*--top:\s*var\(--slate\);\s*\}/);
  });

  it("fades the poster from --top to the page near the top", () => {
    expect(css).toMatch(/\.poster\s*\{[^}]*background:\s*linear-gradient\(180deg, var\(--top, var\(--slate\)\), var\(--bg\) \d+%\)/);
  });

  it("has no club colour anywhere: no club variables, no club layer, no club share", () => {
    for (const text of [css, tokens]) expect(text).not.toMatch(/--home-c|--away-c|--club-share|--club-base|poster__club/);
  });

  it("puts no club colour on the page root, and no club layer in the poster", async () => {
    const w = mount(HomeView, { global: { stubs: { RouterLink: RouterLinkStub } }, attachTo: document.body });
    await w.vm.$nextTick();
    expect(w.find(".poster__club").exists()).toBe(false);
    expect(document.documentElement.style.getPropertyValue("--home-c")).toBe("");
    w.unmount();
  });
});
