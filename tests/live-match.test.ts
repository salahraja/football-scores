import { flushPromises, mount } from "@vue/test-utils";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { liveMatch, liveLineupGame } from "../src/data/live";
import LiveMatchView from "../src/views/LiveMatchView.vue";

// The live match page (Salah, 2026-11-28: "It shows goal scored but I can't click the score to get the match info"): a game on today
// has no game page until ESPN's detail is in, about six hours after full time, so its score opens /live/, built in the browser from
// SportScore's match detail (the live feed the pages use): the score and minute, both lineups on a pitch, the goals and cards, the
// stats. No odds, ever (no betting on golboard). The fixture is an invented match in SportScore's shape.
const raw = JSON.parse(readFileSync("tests/fixtures/sportscore/invented-live.json", "utf8"));
const stub = (body: unknown, ok = true) => vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.includes("sportscore.com/api/v1/match/")
  ? { ok, status: ok ? 200 : 404, json: async () => body } : { ok: false, status: 404, json: async () => ({}) })));
const local = new Map<string, string>(), session = new Map<string, string>();
const store = (m: Map<string, string>) => ({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), clear: () => m.clear() });
beforeEach(() => {
  Object.defineProperty(window, "localStorage", { value: store(local), configurable: true });
  Object.defineProperty(window, "sessionStorage", { value: store(session), configurable: true });
  local.clear(); session.clear();
});
afterEach(() => { vi.unstubAllGlobals(); window.history.replaceState(null, "", "/"); });

describe("a live match's detail", () => {
  it("keeps the score, minute, half time, ground, referee, goals and cards, stats and lineups, and never the odds", async () => {
    stub(raw);
    const m = (await liveMatch("alpha-fc-vs-beta-united-abc123"))!;
    expect(m).toMatchObject({ home: "Alpha FC", away: "Beta United", score: [2, 1], ht: [1, 0], status: "live", minute: "67", round: "Round 12", venue: "Alpha Park", referee: "Cy Ref" });
    // Salah, 2026-11-28 (owner's reversal): "We should put all match facts, including substitutions"
    expect(m.events.map((e) => [e.minute, e.kind, e.side, e.player, e.other])).toEqual([[19, "goal", "home", "Home Nine", null], [35, "yellow", "away", "Away Back 4", null], [52, "penalty", "away", "Away Fwd 9", null], [60, "sub", "home", "Home Sub 14", "Home Mid 7"], [64, "goal", "home", "Home Mid 10", null]]);
    expect(m.stats[0]).toEqual({ label: "Ball Possession", home: "59%", away: "41%", share: 59 });
    expect(JSON.stringify(m)).not.toMatch(/odds|price|1X2/);
  });
  it("turns the lineups into the pitch's shape, in their formations", async () => {
    stub(raw);
    const g = liveLineupGame((await liveMatch("x"))!)!;
    expect(g.home.formation).toBe("4-2-3-1");
    expect(g.players.filter((p) => p.side === "away" && p.starter)).toHaveLength(11);
    expect(g.players.find((p) => p.name === "Home Sub 14")).toMatchObject({ starter: false, side: "home" });
  });
  it("is null when the feed has nothing for it", async () => {
    stub({}, false);
    expect(await liveMatch("nope")).toBeNull();
  });
});

describe("the live match page", () => {
  const open = async () => { window.history.replaceState(null, "", "/live/?m=alpha-fc-vs-beta-united-abc123&l=en-1"); const w = mount(LiveMatchView); await flushPromises(); return w; };
  it("shows the score and minute, the lineups on a pitch, the goals and cards, the stats, and credits SportScore", async () => {
    stub(raw);
    const w = await open();
    expect(w.get('[data-test="live-score"]').text()).toBe("2–1");
    expect(w.get('[data-test="live-state"]').text()).toContain("67'");
    expect(w.find("svg.pitch.lineup").exists()).toBe(true);
    // Salah, 2026-11-28 (owner's reversal): every match fact, substitutions included, each goal with its score, half time marked
    expect(w.findAll('[data-test="live-events"] li').map((li) => li.text())).toEqual(["19' Goal Home Nine · 1–0", "35' Yellow card Away Back 4", "HT Half time 1–0", "52' Penalty Away Fwd 9 · 1–1", "60' Substitution Home Sub 14 on, Home Mid 7 off", "64' Goal Home Mid 10 · 2–1"]);
    expect(w.get('[data-test="live-stats"]').text()).toContain("Ball Possession");
    expect(w.html()).toContain('href="https://sportscore.com"');
    expect(w.html()).not.toMatch(/odds|1X2/i);
  });
  it("covers everything that gives the score away while one of the clubs' scores is hidden", async () => {
    stub(raw);
    local.set("golboard.hideScores", '["alpha"]');
    const w = await open();
    expect(w.find('[data-test="live-score"]').exists()).toBe(false);
    expect(w.find('[data-test="live-events"]').exists()).toBe(false);
    expect(w.get('[data-test="live-show"]').text()).toBe("Show score");
  });
  it("says so when the game cannot be read", async () => {
    stub({}, false);
    const w = await open();
    expect(w.text()).toContain("can't read this game");
  });
});
