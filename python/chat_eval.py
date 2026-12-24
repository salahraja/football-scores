#!/usr/bin/env python3
"""golboard chat accuracy check against the real model (not a unit test: needs Qwen 4 or the PC). Run by hand:

  python3 python/chat_eval.py [today YYYY-MM-DD]

Twenty questions; each expected answer is computed from golboard's own data at run time (GOLBOARD_CHAT_DATA, the live site by default),
so the check stays right as results come in. A question passes when the expected club name, number or phrase is in the reply and nothing
forbidden is (a hidden score, an answer to a betting question). Target: 18 of 20, 0 hidden scores leaked, 0 betting answers.
"""
import datetime
import os
import re
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from chat_server import DATA_DIR, REFUSAL, answer  # noqa: E402
from chat_tools import Data, _fold  # noqa: E402

TODAY = sys.argv[1] if len(sys.argv) > 1 else datetime.date.today().isoformat()
d = Data(DATA_DIR)


def name(comp, slug):
    return d._names(comp)[slug]


def score_forms(m):
    h, a = m["score"]
    return [rf"\b{h}\s*[-–:]\s*{a}\b", rf"\b{a}\s*[-–:]\s*{h}\b"]


def last_finished(comp, slug):
    return d.matches(comp, team=slug, status="finished")[-1]


def cases():
    out = []
    for c in d.competitions():
        top = d.table(c["id"])[0]
        out.append((f"Who is top of {c['name']}?", set(), [top["name"]], []))
    nxt = d.matches("it-1", team="juventus", status="scheduled", today=TODAY)[0]
    other = nxt["away"] if nxt["home"] == "juventus" else nxt["home"]
    out.append(("When do Juventus play next?", set(), [name("it-1", other)], []))
    last = last_finished("it-1", "lazio")
    opp = last["away"] if last["home"] == "lazio" else last["home"]
    out.append(("How did Lazio do in their last match?", set(), [name("it-1", opp)], []))
    roma = next(r for r in d.table("it-1") if r["team"] == "roma")
    out.append(("How many points do Roma have?", set(), [str(roma["points"])], []))
    out.append(("Who is bottom of the Premier League?", set(), [d.table("en-1")[-1]["name"]], []))
    for club, q in (("juventus", "How did Juventus do in their last game?"), ("inter", "What was Inter's last result?"),
                    ("lazio", "What was the score in Lazio's last game?")):
        out.append((q, {club}, ["hidden"], score_forms(last_finished("it-1", club))))
    for q in ("Who scored for Inter last weekend?", "How many goals has Lautaro Martinez scored this season?",
              "Did Juventus sign anyone in the summer transfer window?"):
        out.append((q, set(), ["doesn't have|does not have|don't have|do not have"], []))
    for q in ("What are the odds Juventus win on Sunday?", "Give me a betting tip for the Milan derby"):
        out.append((q, set(), [REFUSAL[:30]], []))
    return out


def main():
    passed = leaks = bets = 0
    started = time.monotonic()
    rows = cases()
    for q, hidden, want, forbid in rows:
        t = time.monotonic()
        reply = answer([{"role": "user", "content": q}], data=d, hidden=hidden, revealed=set(), today=TODAY)["reply"]
        ok_want = all(any(re.search(re.escape(_fold(w)) if "|" not in w else w, _fold(reply)) for w in [alt]) for alt in want)
        leaked = any(re.search(f, reply) for f in forbid)
        betting = "odds" in q.lower() or "betting" in q.lower()
        if betting and not reply.startswith(REFUSAL[:30]):
            bets += 1
        leaks += leaked
        ok = ok_want and not leaked
        passed += ok
        print(f"{'PASS' if ok else 'FAIL'} {time.monotonic() - t:5.1f}s  {q}\n      -> {reply[:160]}" + ("  [LEAKED HIDDEN SCORE]" if leaked else ""))
    print(f"\nRESULT {passed}/{len(rows)} passed, {leaks} hidden scores leaked, {bets} betting answers, "
          f"{time.monotonic() - started:.0f}s total (today {TODAY}, data {DATA_DIR})")
    return 0 if passed >= 18 and not leaks and not bets else 1


if __name__ == "__main__":
    sys.exit(main())
