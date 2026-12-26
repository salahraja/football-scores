#!/usr/bin/env python3
"""golboard chat: the tool-calling loop and a local server (docs/superpowers/specs/2026-12-04-golboard-chat-design.md). Stdlib only.

  python3 python/chat_server.py        serves POST /chat on 127.0.0.1:8095 for the dev-only ChatPanel

The model is any OpenAI-compatible chat endpoint (GOLBOARD_CHAT_MODEL_URL): Qwen 4 on this Mac now, Salah's PC later. It may only
answer from the lookups in chat_tools.py; hidden scores are removed there, before the model sees anything.
"""
import json
import os
import re
import sys
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from chat_tools import TOOLS, Data, call  # noqa: E402

HOST, PORT = "127.0.0.1", 8095
MODEL_URL = os.environ.get("GOLBOARD_CHAT_MODEL_URL", "http://127.0.0.1:8091/v1/chat/completions")
# What the live site shows; a local folder (public/api/v1 after `npm run api`) works too.
DATA_DIR = os.environ.get("GOLBOARD_CHAT_DATA", "https://football-scores-salah.netlify.app/api/v1")
ROUND_CAP = 4
HISTORY = 10
MAX_CHARS = 2000
ORIGINS = {"http://localhost:4321", "http://127.0.0.1:4321"}

REFUSAL = "golboard doesn't do predictions or odds. I can tell you fixtures, results and tables."
GAVE_UP = "I couldn't finish looking that up."
DOWN = "The chat model isn't answering right now."
BETTING = re.compile(r"\b(odds|bet|bets|betting|bettor|wager|wagers|predict|prediction|predictions|tip|tips|accumulator|acca|parlay)\b", re.I)

SYSTEM = """You are golboard's football assistant. Today is {today}.
Only use facts from the tools: never from memory. Look things up before answering: find_team for any club name, then table or matches.
If the tools can't answer (players, goalscorers, transfers, news and anything outside golboard's leagues), say "golboard doesn't have that".
A game with status "result not in yet" has been played but golboard doesn't have the result yet: say so, never call it upcoming.
If a score comes back as "hidden", the viewer hid that club to avoid spoilers: never guess it, say it's hidden and they can reveal it.
If find_team returns several clubs, ask which one they mean.
Football and golboard only. No predictions, odds or betting. Answer in one to three short sentences. Plain text only: no Markdown."""


def _post(body):
    req = urllib.request.Request(MODEL_URL, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=120) as resp:
        return json.loads(resp.read())


def _plain(text):
    """The panel shows text, not Markdown: drop bold, italics, inline code and heading marks a model writes anyway."""
    text = re.sub(r"<think>.*?</think>", "", text or "", flags=re.S)
    text = re.sub(r"(\*\*|__)(.+?)\1", r"\2", text)
    text = re.sub(r"(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])", r"\1", text)
    text = re.sub(r"`([^`]+)`", r"\1", text)
    text = re.sub(r"(?m)^#{1,6}\s+", "", text)
    return text.strip()


def _clean(messages):
    """Only the viewer's and the assistant's own words come from the browser: no system or tool messages, bounded length."""
    kept = [{"role": m["role"], "content": str(m.get("content") or "")[:MAX_CHARS]}
            for m in messages if isinstance(m, dict) and m.get("role") in ("user", "assistant")]
    return kept[-HISTORY:]


def _label(name, args):
    return " ".join([name] + [str(v) for v in (args or {}).values() if v not in (None, "")])


def answer(messages, *, data, hidden, revealed, today, post=_post):
    history = _clean(messages)
    last = next((m["content"] for m in reversed(history) if m["role"] == "user"), "")
    if BETTING.search(last):
        return {"reply": REFUSAL, "looked_up": []}
    convo = [{"role": "system", "content": SYSTEM.format(today=today)}] + history
    looked_up = []
    try:
        for _ in range(ROUND_CAP + 1):
            body = {"model": "qwen4", "temperature": 0, "messages": convo, "tools": TOOLS,
                    "chat_template_kwargs": {"enable_thinking": False}}
            msg = (post(body).get("choices") or [{}])[0].get("message") or {}
            calls = msg.get("tool_calls") or []
            if not calls:
                text = _plain(msg.get("content") or "")
                return {"reply": text or "I couldn't find an answer to that.", "looked_up": looked_up}
            if len(looked_up) >= ROUND_CAP:
                break
            convo.append({"role": "assistant", "content": msg.get("content") or "", "tool_calls": calls})
            for c in calls:
                fn = c.get("function") or {}
                try:
                    args = json.loads(fn.get("arguments") or "{}")
                except ValueError:
                    args = {}
                result = call(data, fn.get("name", ""), args, hidden, revealed, today=today)
                looked_up.append(_label(fn.get("name", ""), args))
                convo.append({"role": "tool", "tool_call_id": c.get("id", ""), "content": json.dumps(result)})
        return {"reply": GAVE_UP, "looked_up": looked_up[:ROUND_CAP]}
    except (OSError, ValueError, KeyError, TypeError):
        return {"reply": DOWN, "looked_up": []}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def _cors(self):
        origin = self.headers.get("Origin", "")
        if origin in ORIGINS:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")

    def _json(self, code, obj):
        data = json.dumps(obj).encode()
        self.send_response(code)
        self._cors()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_POST(self):
        if self.path != "/chat":
            return self._json(404, {"error": "not found"})
        try:
            req = json.loads(self.rfile.read(min(int(self.headers.get("Content-Length") or 0), 200_000)) or b"{}")
            clubs = lambda key: {str(x) for x in (req.get(key) or [])[:200]}  # noqa: E731
            out = answer(req.get("messages") or [], data=self.server.data, hidden=clubs("hidden_clubs"), revealed=clubs("revealed"),
                         today=str(req.get("today") or "")[:10])
        except (ValueError, AttributeError, TypeError):
            return self._json(400, {"error": "bad request"})
        self._json(200, out)


def main():
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    server.data = Data(DATA_DIR)
    print(f"golboard chat on http://{HOST}:{PORT}/chat (model {MODEL_URL}, data {DATA_DIR})", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
