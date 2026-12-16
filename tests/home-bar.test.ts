import { mount, RouterLinkStub } from "@vue/test-utils";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import HomeView from "../src/views/HomeView.vue";

// Salah, 2026-11-25, on the iPhone Duo's outer screen: brown edges, "also the bar is brown based on our gradient even if you change
// fixtures". Safari paints its bar (and, on a wide screen, its side strip) from the body's background colour, read when the page loads.
// Home writes the resolved top colour onto the body itself and into theme-color. Since 2026-12-05 (no club colours) that colour is the
// theme's slate on every game, so stepping through the games leaves it as it is. And the body's own colour stays at the top of the page:
// below the poster it is the page's background.
const css = readFileSync("src/styles/base.css", "utf8");

describe("Safari's bar is the poster's slate on every game", () => {
  afterEach(() => { vi.restoreAllMocks(); document.body.removeAttribute("style"); document.querySelector('meta[name="theme-color"]')?.remove(); });

  it("writes the resolved top colour onto the body and into theme-color, the same for every game", async () => {
    // jsdom resolves no stylesheet here; stand in for the browser: the body's colour is the slate
    const real = window.getComputedStyle;
    vi.spyOn(window, "getComputedStyle").mockImplementation((el: Element, pseudo?: string | null) => {
      const style = real(el, pseudo);
      return el === document.body ? ({ ...style, backgroundColor: "rgb(111, 126, 152)" } as CSSStyleDeclaration) : style;
    });
    const w = mount(HomeView, { global: { stubs: { RouterLink: RouterLinkStub } }, attachTo: document.body });
    await w.vm.$nextTick();
    await w.vm.$nextTick();
    const meta = () => document.querySelector('meta[name="theme-color"]')?.getAttribute("content");
    expect(document.body.style.backgroundColor).toBe("rgb(111, 126, 152)");
    expect(meta()).toBe("rgb(111, 126, 152)");
    const next = w.find('[data-test="game-next"]');
    expect(next.exists()).toBe(true);  // the sample data has a week of games to step through
    for (let i = 0; i < 6; i++) {
      await next.trigger("click");
      await w.vm.$nextTick();
      expect(document.body.style.backgroundColor).toBe("rgb(111, 126, 152)");
      expect(meta()).toBe("rgb(111, 126, 152)");
    }
    w.unmount();
    expect(document.body.style.backgroundColor).toBe("");  // leaving Home gives the body back to the stylesheet
    expect(meta()).toBeUndefined();
  });
});

describe("no club colour round the sheet", () => {
  it("the body's top colour stops near the top of the page, not halfway down it", () => {
    const rule = css.match(/html:has\(\.poster\) body\s*\{[^}]*background-image:[^}]*\}/)![0];
    expect(rule).not.toMatch(/var\(--top\) 0 50%/);
    expect(rule).toMatch(/linear-gradient\(var\(--top\) 0 30lvh, var\(--bg\) 30lvh\)/);
  });
});
