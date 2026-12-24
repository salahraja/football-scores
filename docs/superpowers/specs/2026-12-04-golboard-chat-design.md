# golboard chat (test build): design

Salah, 2026-12-04: "Let's add it for me to test out and then we can offload it to my future PC." He picked approach A.

## Intent
A chat panel on golboard that answers questions about the football golboard already carries ("Who's top of Serie A?", "When do Juve
play next?", "How did Lazio do last weekend?"). It is for Salah to try on his Mac first. The model runs on a server, so it can move to
his future PC by changing one address.

## Goals
- Every fact comes from golboard's own published data (`public/api/v1`: 8 leagues; competitions, matches, tables, teams), looked up by
  the model through tools. Nothing is answered from the model's memory; if golboard's data doesn't have it, the chat says so.
- Spoiler-free: clubs the viewer hides (`golboard.hideScores`) get no score or result in an answer until the viewer reveals it.
- Football and golboard only. No predictions, odds or betting talk. Israeli clubs and the Israel team are not in golboard's data, so
  the chat cannot surface them.
- The model address is a setting: Qwen 4 on this Mac now, the PC later.

## Non-goals
Public launch, accounts, saved chat history, the iOS app (approach B, later), players and goalscorers (not in the data yet).

## Approaches (Salah picked A)
- **A. Server chat on Qwen 4, tested in golboard's local site (picked).** Fast to try, moves to the PC unchanged, later serves the app.
- B. The same server from the iOS app over Wi-Fi: after A proves useful.
- C. Apple's on-device model in the app: free per user, but can't move to the PC and is a weaker model.

## How it works
- `python/chat_server.py`: standard-library Python HTTP server on 127.0.0.1:8095 (golboard already has stdlib `python/footy.py`).
  `POST /chat {messages, hidden_clubs, revealed}` returns `{reply, looked_up}`.
- Model: any OpenAI-compatible chat endpoint, `GOLBOARD_CHAT_MODEL_URL` (default `http://127.0.0.1:8091/v1/chat/completions`, the
  Mac's Qwen 4; the PC later). Tool calling, at most 4 lookup rounds per question, temperature 0.
- Tools, all reading `public/api/v1` (or a data folder setting): `competitions()`, `table(competition)`,
  `matches(competition, team?, status?, from?, to?)`, `find_team(name)` (fuzzy club-name match: "Juve" -> juventus).
  Scores of hidden clubs come back as "hidden" from the tool itself, so the model never sees them.
- `looked_up` lists what each answer read, shown under the reply so Salah can check it.
- UI: `src/components/ChatPanel.vue`, a small floating panel, mounted only when `import.meta.env.DEV` is true, so it never reaches the
  production build or Netlify.

## Proof (what shows it's right, other than us)
- Unit tests with a fake model: tool routing, hidden-score redaction, the 4-round cap, unknown teams, a betting question refused.
- A 20-question check against real Qwen 4 where every expected answer is computed from the JSON itself (e.g. the Serie A leader is
  `table[0]`), plus questions the data can't answer (scorers) that must get "golboard doesn't have that".

## Left to the builder
Exact panel look (golboard's clay design tokens), prompt wording, date handling ("this weekend" in the viewer's time zone).
