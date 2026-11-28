// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { build } from "../scripts/api/build.mjs";
import { pages } from "../scripts/api/pages.mjs";

// Salah, 2026-11-28 (a league page on his phone): "Why are the arrows for switching games this style on other pages?" Home draws its
// arrows, red with no pill: chevrons beside the league name, long arrows to step through games. The league pages had glass pills with a
// "‹" or "›" in them. They now draw Home's arrows.
const made: string[] = [];
const tmp = () => { const d = mkdtempSync(join(tmpdir(), "golboard-arrows-")); made.push(d); return d; };
afterAll(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });
const out = tmp();
build({ input: "tests/fixtures/openfootball", wikipedia: tmp(), espn: tmp(), out, seasons: ["2025-26"], now: "2026-05-25T09:00:00Z" });
pages({ api: join(out, "api/v1"), out });
const html = readFileSync(join(out, "leagues/it-1/index.html"), "utf8");
const css = readFileSync(join(out, "leagues/site.css"), "utf8");

describe("a league page's arrows", () => {
  it("are Home's chevrons beside the league's name", () => {
    expect(html).toMatch(/<a class="arrow prev" href="[^"]+" aria-label="Previous league: [^"]+"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 12H6M12 5l-7 7 7 7" \/><\/svg><\/a>/);
    expect(html).toMatch(/<a class="arrow next" href="[^"]+" aria-label="Next league: [^"]+"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12h16M12 5l7 7-7 7" \/><\/svg><\/a>/);
  });
  it("are Home's long arrows for stepping through games", () => {
    expect(html).toContain('aria-label="Previous game" hidden><svg viewBox="0 0 48 24" aria-hidden="true"><path d="M47 12H6M12 5l-7 7 7 7" /></svg></button>');
    expect(html).toContain('aria-label="Next game" hidden><svg viewBox="0 0 48 24" aria-hidden="true"><path d="M1 12h41M36 5l7 7-7 7" /></svg></button>');
  });
  it("have no pill or glyph left", () => {
    expect(html).not.toMatch(/class="arrow[^"]*"[^>]*><span aria-hidden="true">[‹›]<\/span>/);
    expect(css).toMatch(/\.arrow \{[^}]*background: none[^}]*color: var\(--accent\)/);
    expect(css).toMatch(/\.feature \.arrow \{ width: 78px; height: 44px; \}/);
  });
});
