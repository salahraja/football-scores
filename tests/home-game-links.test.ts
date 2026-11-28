import { flushPromises, mount, RouterLinkStub } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import HomeView from "../src/views/HomeView.vue";

// Home's results link to their game pages (Salah, 2026-11-28: "The new match info isn't live yet is it?": the lineups, ratings and
// stats were live, but nothing on Home led to them). A result links when its league season lists a page for it (games.json); a score
// covered by Hide scores keeps its Show button and no link, since the page would give the score away.
const row = (team: string, position: number) => ({ position, team, played: 9, won: 8, drawn: 0, lost: 1, gf: 14, ga: 5, gd: 9, points: 24, adjustment: 0 });
const game = (id: string, home: string, away: string, ft: [number, number]) => ({ id, round: "Matchday 9", stage: "league", home, away, status: "finished", date: "2026-11-02", score: { ft } });
const replies: Record<string, unknown> = {
  "competitions.json": { competitions: [{ id: "it-1", name: "Serie A", current: "2026-27" }, { id: "en-1", name: "Premier League", current: "2026-27" }] },
  "it-1/2026-27/table.json": { table: [row("juventus", 7)], zones: { zones: [], note: "" } },
  "it-1/2026-27/matches.json": { matches: [] },
  "it-1/2026-27/teams.json": { teams: { juventus: "Juventus" } },
  "en-1/2026-27/table.json": { table: [row("arsenal", 1), row("chelsea", 2)], zones: { zones: [], note: "" } },
  "en-1/2026-27/matches.json": { matches: [game("en-1:2026-11-02:newcastle-united-arsenal", "newcastle-united", "arsenal", [3, 2]), game("en-1:2026-11-02:chelsea-tottenham-hotspur", "chelsea", "tottenham-hotspur", [1, 0])] },
  "en-1/2026-27/teams.json": { teams: { arsenal: "Arsenal", chelsea: "Chelsea", "newcastle-united": "Newcastle United", "tottenham-hotspur": "Tottenham Hotspur" } },
  "en-1/2026-27/games.json": { competition: "en-1", season: "2026-27", games: ["2026-11-02-newcastle-united-arsenal"] },
  "news.json": { generatedAt: "2026-11-12T22:00:00Z", articles: [] },
};
const local = new Map<string, string>(), session = new Map<string, string>();
const store = (m: Map<string, string>) => ({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), clear: () => m.clear() });
async function premierLeague() {
  window.history.replaceState(null, "", "/?league=en-1");
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const key = url.replace("/api/v1/", "");
    return key in replies ? { ok: true, status: 200, json: async () => replies[key] } : { ok: false, status: 404 };
  }));
  const w = mount(HomeView, { global: { stubs: { RouterLink: RouterLinkStub } } });
  await flushPromises();
  return w;
}
beforeEach(() => {
  Object.defineProperty(window, "localStorage", { value: store(local), configurable: true });
  Object.defineProperty(window, "sessionStorage", { value: store(session), configurable: true });
  local.clear(); session.clear();
});
afterEach(() => { vi.unstubAllGlobals(); window.history.replaceState(null, "", "/"); });

describe("Home's results", () => {
  it("link a result to its game page when the league season has one, and leave the rest as they were", async () => {
    const w = await premierLeague();
    const rows = w.findAll('[data-test="round"] .match');
    const link = rows[0].find("a.match__s");
    expect(link.exists()).toBe(true);
    expect(link.attributes("href")).toBe("/leagues/en-1/2026-11-02-newcastle-united-arsenal/");
    expect(link.text()).toBe("3–2");
    expect(link.attributes("aria-label")).toBe("Newcastle United 3–2 Arsenal: lineups, stats and ratings");
    expect(rows[1].find("a.match__s").exists()).toBe(false);
    expect(rows[1].text()).toContain("1–0");
  });

  it("keep a covered score behind its Show button, with no link", async () => {
    local.set("golboard.hideScores", '["arsenal"]');
    const w = await premierLeague();
    const first = w.findAll('[data-test="round"] .match')[0];
    expect(first.find("a.match__s").exists()).toBe(false);
    expect(first.find("button.reveal").exists()).toBe(true);
  });

  it("stay plain when the league season lists no pages", async () => {
    delete replies["en-1/2026-27/games.json"];
    const w = await premierLeague();
    expect(w.find('[data-test="round"] a.match__s').exists()).toBe(false);
  });
});
