import { flushPromises, mount, RouterLinkStub } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import HomeView from "../src/views/HomeView.vue";
import ResultsView from "../src/views/ResultsView.vue";
import { getResultRounds } from "../src/data";
import { teamId } from "../src/data/clubid";

// Salah, 2026-11-28: "You should be able to click a match score to get to the match info." Home's poster score and the Results page's
// scores link to the game's page when it has one; a covered score does not.
const row = (team: string, position: number) => ({ position, team, played: 9, won: 8, drawn: 0, lost: 1, gf: 14, ga: 5, gd: 9, points: 24, adjustment: 0 });
const game = (id: string, home: string, away: string, ft: [number, number]) => ({ id, round: "Matchday 9", stage: "league", home, away, status: "finished", date: "2026-11-02", score: { ft } });
const first = getResultRounds()[0].events[0];
const resultName = `2026-01-01-${teamId(first.homeTeam.name)}-${teamId(first.awayTeam.name)}`;
const replies: Record<string, unknown> = {
  "competitions.json": { competitions: [{ id: "it-1", name: "Serie A", current: "2026-27" }, { id: "en-1", name: "Premier League", current: "2026-27" }] },
  "it-1/2026-27/table.json": { table: [row("juventus", 7)], zones: { zones: [], note: "" } },
  "it-1/2026-27/matches.json": { matches: [] },
  "it-1/2026-27/teams.json": { teams: { juventus: "Juventus" } },
  "it-1/2026-27/games.json": { competition: "it-1", season: "2026-27", games: [resultName] },
  "en-1/2026-27/table.json": { table: [row("arsenal", 1)], zones: { zones: [], note: "" } },
  "en-1/2026-27/matches.json": { matches: [game("en-1:2026-11-02:newcastle-united-arsenal", "newcastle-united", "arsenal", [3, 2])] },
  "en-1/2026-27/teams.json": { teams: { arsenal: "Arsenal", "newcastle-united": "Newcastle United" } },
  "en-1/2026-27/games.json": { competition: "en-1", season: "2026-27", games: ["2026-11-02-newcastle-united-arsenal"] },
  "news.json": { generatedAt: "2026-11-12T22:00:00Z", articles: [] },
};
const local = new Map<string, string>(), session = new Map<string, string>();
const store = (m: Map<string, string>) => ({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), clear: () => m.clear() });
beforeEach(() => {
  Object.defineProperty(window, "localStorage", { value: store(local), configurable: true });
  Object.defineProperty(window, "sessionStorage", { value: store(session), configurable: true });
  local.clear(); session.clear();
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const key = url.replace("/api/v1/", "");
    return key in replies ? { ok: true, status: 200, json: async () => replies[key] } : { ok: false, status: 404 };
  }));
});
afterEach(() => { vi.unstubAllGlobals(); window.history.replaceState(null, "", "/"); });
const home = async () => { window.history.replaceState(null, "", "/?league=en-1"); const w = mount(HomeView, { global: { stubs: { RouterLink: RouterLinkStub } } }); await flushPromises(); return w; };

describe("Home's poster score", () => {
  it("links to the game's page", async () => {
    const w = await home();
    const score = w.get('[data-test="hero"] .poster__score');
    expect(score.element.tagName).toBe("A");
    expect(score.attributes("href")).toBe("/leagues/en-1/2026-11-02-newcastle-united-arsenal/");
    expect(score.text()).toBe("3–2");
  });
  it("does not while its score is covered", async () => {
    local.set("golboard.hideScores", '["arsenal"]');
    const w = await home();
    expect(w.find('[data-test="hero"] a.poster__score').exists()).toBe(false);
  });
});

describe("the Results page's scores", () => {
  it("link to the game's page", async () => {
    const w = mount(ResultsView);
    await flushPromises();
    const scores = w.findAll("article.card a.score");
    expect(scores).toHaveLength(2);
    expect(scores[0].attributes("href")).toBe(`/leagues/it-1/${resultName}/`);
  });
});
