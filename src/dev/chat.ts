// golboard chat, test build (docs/superpowers/specs/2026-12-04-golboard-chat-design.md). Added to every page by the dev-chat hook in
// astro.config.mjs, and only under `astro dev`: nothing imports it, so `astro build` never sees the panel, its styles or its code.
import { createApp } from "vue";
import ChatPanel from "../components/ChatPanel.vue";

const host = document.createElement("div");
host.id = "golboard-dev-chat";
document.body.append(host);
createApp(ChatPanel).mount(host);
