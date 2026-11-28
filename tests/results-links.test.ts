import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import ResultsView from "../src/views/ResultsView.vue";
import { getResultRounds } from "../src/data";
import { teamId } from "../src/data/clubid";

// The Results page links each game that has a game page (Salah, 2026-11-28: "There's no way to click into the match info"), from the
// same list Home uses (games.json, data/leagues.ts gamePages).
const first = getResultRounds()[0].events[0];
const name = `2026-01-01-${teamId(first.homeTeam.name)}-${teamId(first.awayTeam.name)}`;
function stub(games: string[] | null) {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const key = url.replace("/api/v1/", "");
    if (key === "competitions.json") return { ok: true, status: 200, json: async () => ({ competitions: [{ id: "it-1", name: "Serie A", current: "2026-27" }] }) };
    if (key === "it-1/2026-27/games.json" && games) return { ok: true, status: 200, json: async () => ({ competition: "it-1", season: "2026-27", games }) };
    return { ok: false, status: 404 };
  }));
}
afterEach(() => vi.unstubAllGlobals());

describe("the Results page", () => {
  it("links a game to its page, saying what is there", async () => {
    stub([name]);
    const w = mount(ResultsView);
    await flushPromises();
    const link = w.find("article.card a.more");
    expect(link.attributes("href")).toBe(`/leagues/it-1/${name}/`);
    expect(link.text()).toBe("Lineups, stats and ratings");
    expect(w.findAll("article.card a.more")).toHaveLength(1);
  });

  it("links nothing when no game has a page", async () => {
    stub(null);
    const w = mount(ResultsView);
    await flushPromises();
    expect(w.find("article.card a.more").exists()).toBe(false);
  });
});
