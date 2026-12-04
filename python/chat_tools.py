"""golboard chat: the lookups the model may use, over golboard's published API files (docs/api.md). Standard library only.

Every fact in a chat answer comes from here (docs/superpowers/specs/2026-12-04-golboard-chat-design.md). Spoiler-free mode is applied in
these lookups, not left to the model: a game involving a club the viewer hides comes back with "score": "hidden" unless the viewer revealed
that club, so the model never sees the result. League tables are not covered, as on the site (docs/api.md, "Hide scores").
"""
import json
import os
import time
import unicodedata
import urllib.request

# Short names people use that neither the slug nor the club's name contains.
ALIASES = {
    "juve": "juventus", "man city": "manchester-city", "man utd": "manchester-united", "man united": "manchester-united",
    "spurs": "tottenham-hotspur", "barca": "barcelona", "psg": "paris-saint-germain", "atleti": "atletico-madrid",
}


def _fold(text):
    text = unicodedata.normalize("NFKD", str(text)).encode("ascii", "ignore").decode()
    return " ".join(text.casefold().replace("-", " ").split())


class Data:
    """golboard's API from a folder (public/api/v1, or test fixtures) or from a site over https (what the live site shows).
    Read files are kept for FRESH_SECONDS, so a long chat session still sees new results."""

    FRESH_SECONDS = 600

    def __init__(self, root):
        self.root = root.rstrip("/")
        self._cache = {}

    def _read(self, *parts):
        remote = self.root.startswith(("http://", "https://"))
        where = "/".join([self.root, *parts]) if remote else os.path.join(self.root, *parts)
        hit = self._cache.get(where)
        if hit and time.monotonic() - hit[0] < self.FRESH_SECONDS:
            return hit[1]
        if remote:
            req = urllib.request.Request(where, headers={"User-Agent": "golboard-chat"})
            with urllib.request.urlopen(req, timeout=20) as resp:
                value = json.loads(resp.read())
        else:
            with open(where, encoding="utf-8") as f:
                value = json.load(f)
        self._cache[where] = (time.monotonic(), value)
        return value

    def competitions(self):
        return [{"id": c["id"], "name": c["name"], "country": c.get("country", ""), "season": c["current"]}
                for c in self._read("competitions.json")["competitions"]]

    def _season(self, competition):
        for c in self._read("competitions.json")["competitions"]:
            if c["id"] == competition:
                return c["current"]
        raise KeyError(f"no competition {competition!r}; use one of {[c['id'] for c in self.competitions()]}")

    def _names(self, competition):
        return self._read(competition, self._season(competition), "teams.json")["teams"]

    def table(self, competition):
        names = self._names(competition)
        rows = self._read(competition, self._season(competition), "table.json")["table"]
        return [{**r, "name": names.get(r["team"], r["team"])} for r in rows]

    def matches(self, competition, team=None, status=None, date_from=None, date_to=None, hidden=frozenset(), revealed=frozenset(), today=None):
        """A game dated before `today` that the feed still calls scheduled is "result not in yet": golboard's source lags, and the
        chat must not offer it as upcoming."""
        names = self._names(competition)
        covered = set(hidden) - set(revealed)
        out = []
        for m in self._read(competition, self._season(competition), "matches.json")["matches"]:
            state = m["status"]
            if state == "scheduled" and today and m["date"] < today:
                state = "result not in yet"
            if team and team not in (m["home"], m["away"]):
                continue
            if status and state != status:
                continue
            if (date_from and m["date"] < date_from) or (date_to and m["date"] > date_to):
                continue
            score = (m.get("score") or {}).get("ft")
            if score is not None and covered & {m["home"], m["away"]}:
                score = "hidden"
            out.append({"id": m["id"], "date": m["date"], "time": m.get("time", ""), "kickoff": m.get("kickoff", ""),
                        "round": m.get("round", ""), "home": m["home"], "away": m["away"],
                        "home_name": names.get(m["home"], m["home"]), "away_name": names.get(m["away"], m["away"]),
                        "status": state, "score": score})
        return sorted(out, key=lambda m: m["kickoff"] or m["date"])

    def find_team(self, name):
        want = _fold(name)
        if not want:
            return []
        alias = ALIASES.get(want)
        found = []
        for c in self.competitions():
            for slug, full in self._names(c["id"]).items():
                if alias == slug or want in (_fold(slug), _fold(full)):
                    found.append({"team": slug, "name": full, "competition": c["id"], "exact": True})
                elif not alias and (want in _fold(full) or want in _fold(slug)):
                    found.append({"team": slug, "name": full, "competition": c["id"], "exact": False})
        exact = [t for t in found if t["exact"]]
        if len(exact) == 1 and len(found) > 1 and not any(_fold(t["name"]).startswith(want) and not t["exact"] for t in found):
            found = exact
        return [{k: v for k, v in t.items() if k != "exact"} for t in found]


TOOLS = [
    {"type": "function", "function": {"name": "competitions", "description": "The leagues golboard carries, with their ids.",
                                       "parameters": {"type": "object", "properties": {}}}},
    {"type": "function", "function": {"name": "find_team", "description": "Find a club by any name or nickname. Returns its id and league.",
                                       "parameters": {"type": "object", "properties": {"name": {"type": "string"}}, "required": ["name"]}}},
    {"type": "function", "function": {"name": "table", "description": "A league's current table, top first.",
                                       "parameters": {"type": "object", "properties": {"competition": {"type": "string"}}, "required": ["competition"]}}},
    {"type": "function", "function": {
        "name": "matches", "description": "A league's games this season, oldest first. Filter by club id, status (finished|scheduled) and dates (YYYY-MM-DD). A score of \"hidden\" is a spoiler the viewer hid; status \"result not in yet\" is a past game golboard has no result for.",
        "parameters": {"type": "object", "properties": {
            "competition": {"type": "string"}, "team": {"type": "string"}, "status": {"type": "string", "enum": ["finished", "scheduled"]},
            "date_from": {"type": "string"}, "date_to": {"type": "string"}}, "required": ["competition"]}}},
]


def call(data, name, args, hidden, revealed, today=None):
    """One tool call by name, as a JSON-able dict; any problem comes back as {"error": ...} for the model to read."""
    try:
        args = args or {}
        if name == "competitions":
            return {"competitions": data.competitions()}
        if name == "find_team":
            return {"teams": data.find_team(str(args.get("name", "")))}
        if name == "table":
            return {"table": data.table(str(args["competition"]))}
        if name == "matches":
            comp = args["competition"]
            if not isinstance(comp, str):
                raise TypeError("competition must be a league id such as it-1")
            return {"matches": data.matches(comp, team=args.get("team") or None, status=args.get("status") or None,
                                            date_from=args.get("date_from") or None, date_to=args.get("date_to") or None,
                                            hidden=hidden, revealed=revealed, today=today)}
        return {"error": f"no tool named {name!r}"}
    except (KeyError, TypeError, ValueError, OSError) as error:  # OSError covers a site that can't be reached
        return {"error": str(error).strip("'\"")}
