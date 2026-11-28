// @vitest-environment node
import { describe, expect, it } from "vitest";

// The switch for goal alerts on /following/ (Salah, 2026-11-28, "Do both"): hidden until the page knows alerts are set up; it says what
// is kept, turns on only after the browser's own permission, sends the clubs followed minus the ones whose scores are hidden, and on an
// iPhone outside the Home Screen app says how to get there.
describe("goal alerts on the Following page", async () => {
  const { mkdtempSync, readFileSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { build } = await import("../scripts/api/build.mjs");
  const { pages } = await import("../scripts/api/pages.mjs");
  const { afterAll } = await import("vitest");
  const made: string[] = [];
  const tmp = () => { const d = mkdtempSync(join(tmpdir(), "golboard-alerts-")); made.push(d); return d; };
  afterAll(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });
  const out = tmp();
  build({ input: "tests/fixtures/openfootball", wikipedia: tmp(), espn: tmp(), out, seasons: ["2025-26"], now: "2026-05-25T09:00:00Z" });
  pages({ api: join(out, "api/v1"), out });
  const html = readFileSync(join(out, "following/index.html"), "utf8");
  const script = readFileSync(join(out, "leagues/follow.js"), "utf8");

  it("has a hidden Goal alerts box that says what is kept", () => {
    const box = html.slice(html.indexOf('<section class="glass" id="alerts" hidden>'));
    expect(box).toMatch(/^<section class="glass" id="alerts" hidden>\n<h2>Goal alerts<\/h2>/);
    expect(box).toContain("keeps only this phone's push address and the clubs");
    expect(box).toContain('<button type="button" class="dent" id="alerts-toggle" aria-pressed="false">');
  });

  it("is driven by follow.js: the key from /api/push, the browser's permission, the service worker, the clubs minus hidden ones", () => {
    for (const bit of ['"/api/push"', "Notification.requestPermission", '"/alerts-sw.js"', "pushManager.subscribe", "userVisibleOnly: true", '"golboard.hideScores"', "Add to Home Screen"])
      expect(script).toContain(bit);
  });
});
