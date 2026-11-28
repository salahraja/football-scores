import { flushPromises, mount, RouterLinkStub } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import HomeView from "../src/views/HomeView.vue";
import { liveScript } from "../scripts/api/pages.mjs";

// Today's scores open the live match page (Salah, 2026-11-28: "It shows goal scored but I can't click the score to get the match info"):
// on Home, a game of today with no game page yet links to /live/; on a league page, the live script makes a live or finished score of
// today the same link, unless it already links to the game's own page.
const row = (team: string, position: number) => ({ position, team, played: 9, won: 8, drawn: 0, lost: 1, gf: 14, ga: 5, gd: 9, points: 24, adjustment: 0 });
const today = [
  { home: "Leeds United", away: "Coventry City", home_score: 3, away_score: 0, status: "finished", status_text: "Finished", time: "2026-11-28T12:30:00+00:00", url: "/football/match/leeds-united-vs-coventry-city/1l4r/" },
  { home: "Manchester United", away: "Brentford", home_score: 0, away_score: 4, status: "inprogress", status_text: "2nd half", time: "2026-11-28T15:00:00+00:00", url: "/football/match/brentford-vs-manchester-united/965m/" },
];
const replies: Record<string, unknown> = {
  "competitions.json": { competitions: [{ id: "it-1", name: "Serie A", current: "2026-27" }, { id: "en-1", name: "Premier League", current: "2026-27" }] },
  "it-1/2026-27/table.json": { table: [row("juventus", 7)], zones: { zones: [], note: "" } }, "it-1/2026-27/matches.json": { matches: [] }, "it-1/2026-27/teams.json": { teams: { juventus: "Juventus" } },
  "en-1/2026-27/table.json": { table: [row("arsenal", 1)], zones: { zones: [], note: "" } }, "en-1/2026-27/matches.json": { matches: [] }, "en-1/2026-27/teams.json": { teams: { arsenal: "Arsenal" } },
  "news.json": { generatedAt: "2026-11-12T22:00:00Z", articles: [] },
};
const local = new Map<string, string>(), session = new Map<string, string>();
const store = (m: Map<string, string>) => ({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), clear: () => m.clear() });
beforeEach(() => {
  Object.defineProperty(window, "localStorage", { value: store(local), configurable: true });
  Object.defineProperty(window, "sessionStorage", { value: store(session), configurable: true });
  local.clear(); session.clear();
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.includes("sportscore.com/api/v1/fixtures/")) return { ok: true, status: 200, json: async () => ({ matches: url.includes("english-premier-league") ? today : [] }) };
    if (url.includes("sportscore.com")) return { ok: false, status: 404, json: async () => ({}) };
    const key = url.replace("/api/v1/", "");
    return key in replies ? { ok: true, status: 200, json: async () => replies[key] } : { ok: false, status: 404 };
  }));
});
afterEach(() => { vi.unstubAllGlobals(); window.history.replaceState(null, "", "/"); });
const home = async () => { window.history.replaceState(null, "", "/?league=en-1"); const w = mount(HomeView, { global: { stubs: { RouterLink: RouterLinkStub } } }); await flushPromises(); return w; };

describe("today's scores on Home", () => {
  it("link to the live match page while the game has no page of its own", async () => {
    const w = await home();
    const links = w.findAll('[data-test="round"] a.match__s').map((a) => a.attributes("href"));
    expect(links).toContain("/live/?m=leeds-united-vs-coventry-city-1l4r&l=en-1");
    expect(links).toContain("/live/?m=brentford-vs-manchester-united-965m&l=en-1");
  });
  it("and the poster's score does too", async () => {
    const w = await home();
    expect(w.get('[data-test="hero"] .poster__score').attributes("href")).toMatch(/^\/live\/\?m=[a-z0-9-]+&l=en-1$/);
  });
  it("not while a score is covered", async () => {
    local.set("golboard.hideScores", '["brentford", "leeds-united"]');
    const w = await home();
    expect(w.findAll('[data-test="round"] a.match__s')).toHaveLength(0);
  });
});

describe("today's scores on a league page", () => {
  it("become the link to the live match page, unless they already link to the game's own page", () => {
    const s = liveScript();
    expect(s).toContain('"/live/?m=" + encodeURIComponent(key) + "&l=" + LEAGUE');
    expect(s).toContain('mid.getAttribute("href").indexOf("/live/") !== 0');
  });
});
