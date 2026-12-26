"""Tests for python/chat_tools.py (golboard chat lookups). Standard library only: python3 -I -m unittest discover -s python"""
import json
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from chat_tools import Data, call  # noqa: E402

F = os.path.join(HERE, "fixtures", "chat", "v1")


def slugs(found):
    return sorted(t["team"] for t in found)


class ChatTools(unittest.TestCase):
    def setUp(self):
        self.d = Data(F)

    def test_table_leader_is_first(self):
        self.assertEqual(self.d.table("it-1")[0]["team"], "lazio")

    def test_competitions_lists_both(self):
        self.assertEqual([c["id"] for c in self.d.competitions()], ["it-1", "fr-1"])

    def test_matches_filter_by_team_and_status(self):
        got = self.d.matches("it-1", team="juventus", status="finished")
        self.assertEqual([m["id"] for m in got], ["it-1:2026-11-01:juventus-como", "it-1:2026-11-08:inter-juventus"])
        self.assertEqual(got[0]["score"], [2, 1])
        self.assertEqual(got[0]["home_name"], "Juventus")

    def test_matches_filter_by_dates(self):
        got = self.d.matches("it-1", date_from="2026-12-01", date_to="2026-12-06")
        self.assertEqual([m["id"] for m in got], ["it-1:2026-12-06:juventus-roma"])

    def test_hidden_club_hides_the_whole_match(self):
        got = {m["id"]: m["score"] for m in self.d.matches("it-1", hidden={"como"})}
        self.assertEqual(got["it-1:2026-11-01:juventus-como"], "hidden")  # Juventus isn't hidden, Como is: still hidden
        self.assertEqual(got["it-1:2026-11-09:como-lazio"], "hidden")
        self.assertEqual(got["it-1:2026-11-02:lazio-roma"], [3, 0])

    def test_revealed_overrides_hidden(self):
        got = {m["id"]: m["score"] for m in self.d.matches("it-1", hidden={"como"}, revealed={"como"})}
        self.assertEqual(got["it-1:2026-11-01:juventus-como"], [2, 1])

    def test_tables_are_not_covered_like_the_site(self):
        # docs/api.md "Hide scores": the league tables are not covered; only game scores are.
        self.assertEqual(self.d.table("it-1")[4]["points"], 1)

    def test_a_past_game_still_scheduled_is_marked_result_not_in(self):
        got = {m["id"]: m["status"] for m in self.d.matches("it-1", today="2026-12-07")}
        self.assertEqual(got["it-1:2026-12-06:juventus-roma"], "result not in yet")
        self.assertEqual(got["it-1:2026-12-07:roma-inter"], "scheduled")  # today's game is still to come
        self.assertEqual(got["it-1:2026-11-01:juventus-como"], "finished")

    def test_status_filter_scheduled_leaves_out_results_not_in(self):
        got = self.d.matches("it-1", status="scheduled", today="2026-12-07")
        self.assertEqual([m["id"] for m in got], ["it-1:2026-12-07:roma-inter"])

    def test_reads_a_site_over_http(self):
        import io
        from unittest import mock
        body = json.dumps({"competitions": [{"id": "it-1", "name": "Serie A", "current": "2026-27"}]}).encode()
        with mock.patch("chat_tools.urllib.request.urlopen", return_value=io.BytesIO(body)) as opened:
            d = Data("https://example.test/api/v1")
            self.assertEqual(d.competitions()[0]["id"], "it-1")
            d.competitions()
        self.assertEqual(opened.call_count, 1)  # cached
        self.assertEqual(opened.call_args[0][0].full_url, "https://example.test/api/v1/competitions.json")

    def test_find_team_short_names(self):
        self.assertEqual(slugs(self.d.find_team("Juve")), ["juventus"])
        self.assertEqual(slugs(self.d.find_team("inter")), ["inter"])
        self.assertEqual(slugs(self.d.find_team("lazio ")), ["lazio"])
        self.assertEqual(slugs(self.d.find_team("PSG")), ["paris-saint-germain"])
        self.assertEqual(slugs(self.d.find_team("Barcelona")), [])

    def test_find_team_ambiguous_returns_all(self):
        self.assertEqual(slugs(self.d.find_team("Paris")), ["paris", "paris-saint-germain"])

    def test_call_routes_and_reports_errors(self):
        self.assertEqual(call(self.d, "table", {"competition": "it-1"}, set(), set())["table"][0]["team"], "lazio")
        self.assertIn("error", call(self.d, "table", {"competition": "xx-9"}, set(), set()))
        self.assertIn("error", call(self.d, "no_such_tool", {}, set(), set()))
        self.assertIn("error", call(self.d, "matches", {"competition": 5}, set(), set()))


if __name__ == "__main__":
    unittest.main()
