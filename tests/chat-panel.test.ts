// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ChatPanel from "../src/components/ChatPanel.vue";

// Salah, 2026-12-04: "Let's add it for me to test out" (docs/superpowers/specs/2026-12-04-golboard-chat-design.md). A dev-only panel that
// talks to python/chat_server.py; the viewer's hidden clubs go with every question so the server can keep their scores out.
// Node 24 hides jsdom's localStorage behind its own experimental one, so the panel gets a plain stand-in (as in home-news.test.ts)
const memory = new Map<string, string>();
const storage = { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, String(v)), clear: () => memory.clear() };
beforeEach(() => { Object.defineProperty(window, "localStorage", { value: storage, configurable: true }); memory.clear(); });

function reply(body: object, ok = true) {
  return vi.fn().mockResolvedValue({ ok, json: async () => body });
}

async function ask(w: ReturnType<typeof mount>, text: string) {
  await w.get("button.chat-open").trigger("click");
  await w.get("textarea").setValue(text);
  await w.get("form").trigger("submit");
  await flushPromises();
}

describe("the golboard chat panel", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("sends the question, the hidden clubs and today's local date", async () => {
    localStorage.setItem("golboard.hideScores", JSON.stringify(["juventus"]));
    const fetch = reply({ reply: "Lazio are top.", looked_up: ["table it-1"] });
    vi.stubGlobal("fetch", fetch);
    await ask(mount(ChatPanel), "Who is top of Serie A?");
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("/__chat/chat");  // same origin: astro dev passes it on, so a phone on the Wi-Fi works too
    const body = JSON.parse(init.body);
    expect(body.messages.at(-1)).toEqual({ role: "user", content: "Who is top of Serie A?" });
    expect(body.hidden_clubs).toEqual(["juventus"]);
    const d = new Date();
    expect(body.today).toBe(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
  });

  it("shows the reply and what it looked up", async () => {
    vi.stubGlobal("fetch", reply({ reply: "Lazio are top.", looked_up: ["table it-1"] }));
    const w = mount(ChatPanel);
    await ask(w, "Who is top?");
    expect(w.text()).toContain("Lazio are top.");
    expect(w.get(".chat-looked").text()).toContain("table it-1");
  });

  it("says how to start the server when it isn't running", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    const w = mount(ChatPanel);
    await ask(w, "Who is top?");
    expect(w.text()).toContain("Start the chat server: python3 python/chat_server.py");
  });

  it("is added only by astro dev, never imported by the site, so a build has no trace of it", () => {
    expect(readFileSync("src/layouts/Page.astro", "utf8")).not.toContain("ChatPanel");
    const config = readFileSync("astro.config.mjs", "utf8");
    expect(config).toMatch(/if \(command === "dev"\) injectScript\("page", 'import "\/src\/dev\/chat\.ts";'\)/);
    // the dev server (not the build) passes /__chat on to the chat server, which stays on 127.0.0.1
    expect(config).toMatch(/updateConfig\(\{ vite: \{ server: \{ proxy: \{ "\/__chat": \{ target: "http:\/\/127\.0\.0\.1:8095"/);
  });
});
