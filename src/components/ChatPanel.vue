<script setup lang="ts">
// golboard chat, dev only (docs/superpowers/specs/2026-12-04-golboard-chat-design.md). Talks to python/chat_server.py through astro dev; every
// question carries the clubs this device hides (golboard.hideScores) so the server keeps their scores out of the answer. Page.astro mounts it
// only under import.meta.env.DEV, so it never reaches the built site.
import { nextTick, ref } from "vue";
import { loadHidden } from "../data/hide";

const ENDPOINT = "/__chat/chat"; // astro dev passes /__chat on to python/chat_server.py (astro.config.mjs)
const NOT_RUNNING = "Start the chat server: python3 python/chat_server.py";

type Turn = { role: "user" | "assistant"; content: string; looked?: string[] };
const open = ref(false);
const turns = ref<Turn[]>([]);
const draft = ref("");
const busy = ref(false);
const list = ref<HTMLElement | null>(null);

function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function scrollDown() {
  await nextTick();
  if (list.value) list.value.scrollTop = list.value.scrollHeight;
}

async function send() {
  const text = draft.value.trim();
  if (!text || busy.value) return;
  turns.value.push({ role: "user", content: text });
  draft.value = "";
  busy.value = true;
  scrollDown();
  try {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: turns.value.map(({ role, content }) => ({ role, content })),
        hidden_clubs: loadHidden(),
        today: today(),
      }),
    });
    const body = await res.json();
    turns.value.push({ role: "assistant", content: String(body.reply ?? ""), looked: body.looked_up ?? [] });
  } catch {
    turns.value.push({ role: "assistant", content: NOT_RUNNING });
  } finally {
    busy.value = false;
    scrollDown();
  }
}

function onKey(e: KeyboardEvent) {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
}
</script>

<template>
  <button v-if="!open" class="chat-open" type="button" aria-label="Open golboard chat" @click="open = true">Ask</button>
  <section v-else class="chat" aria-label="golboard chat">
    <header class="chat-head">
      <span>Ask golboard <small>test build</small></span>
      <button type="button" class="chat-close" aria-label="Close chat" @click="open = false">×</button>
    </header>
    <div ref="list" class="chat-list" aria-live="polite">
      <p v-if="!turns.length" class="chat-hint">Ask about fixtures, results and tables, e.g. “When do Juve play next?”</p>
      <div v-for="(t, i) in turns" :key="i" :class="['chat-turn', t.role]">
        <p>{{ t.content }}</p>
        <p v-if="t.looked?.length" class="chat-looked">Looked up: {{ t.looked.join(" · ") }}</p>
      </div>
      <p v-if="busy" class="chat-hint">Looking it up…</p>
    </div>
    <form class="chat-form" @submit.prevent="send">
      <textarea v-model="draft" rows="2" placeholder="Ask about a club or league" aria-label="Your question" @keydown="onKey" />
      <button type="submit" :disabled="busy || !draft.trim()">Send</button>
    </form>
  </section>
</template>

<style scoped>
.chat-open, .chat { position: fixed; right: var(--space-4, 1rem); bottom: calc(var(--space-4, 1rem) + env(safe-area-inset-bottom)); z-index: 1001; } /* above the theme button (public/theme-toggle.js, 1000) */
.chat-open {
  height: 3rem; padding: 0 1.25rem; border: 0; border-radius: 999px; background: var(--accent); color: var(--on-accent);
  font: 700 1rem var(--font-sans); box-shadow: 0 6px 20px rgb(0 0 0 / 18%); cursor: pointer;
}
.chat {
  width: min(360px, calc(100vw - 2rem)); height: min(520px, calc(100dvh - 6rem)); display: flex; flex-direction: column;
  background: var(--bg-card); color: var(--fg); border: 1px solid var(--border); border-radius: 24px; overflow: hidden;
  box-shadow: 0 12px 40px rgb(0 0 0 / 20%); font-family: var(--font-sans);
}
.chat-head { display: flex; justify-content: space-between; align-items: center; padding: 0.75rem 1rem; border-bottom: 1px solid var(--border); font-weight: 700; }
.chat-head small { font-weight: 400; color: var(--fg-muted); margin-left: 0.25rem; }
.chat-close { border: 0; background: none; font-size: 1.5rem; line-height: 1; color: var(--fg-muted); cursor: pointer; }
.chat-list { flex: 1; overflow-y: auto; padding: 0.75rem 1rem; display: flex; flex-direction: column; gap: 0.6rem; }
.chat-turn p { margin: 0; white-space: pre-wrap; }
.chat-turn.user { align-self: flex-end; max-width: 85%; background: var(--grey); padding: 0.5rem 0.75rem; border-radius: 16px 16px 4px 16px; }
.chat-turn.assistant { align-self: flex-start; max-width: 92%; }
.chat-looked, .chat-hint { font-size: 0.78rem; color: var(--fg-muted); margin-top: 0.2rem !important; }
.chat-form { display: flex; gap: 0.5rem; padding: 0.75rem; border-top: 1px solid var(--border); }
.chat-form textarea {
  flex: 1; resize: none; border: 1px solid var(--border); border-radius: 14px; padding: 0.5rem 0.75rem; background: var(--bg);
  color: var(--fg); font: 1rem var(--font-sans);
}
.chat-form button { border: 0; border-radius: 14px; padding: 0 1rem; background: var(--accent); color: var(--on-accent); font-weight: 700; cursor: pointer; }
.chat-form button:disabled { opacity: 0.45; cursor: default; }
@media (max-width: 480px) { .chat { right: 0.5rem; left: 0.5rem; width: auto; } }
</style>
