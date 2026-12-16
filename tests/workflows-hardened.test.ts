import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";

// Every workflow, not just the secret scan: on 2026-12-15 zizmor found the workflows running with a write token and with actions named by
// tag, and they were fixed by hand. A workflow added later (the rebuild's build-age check, 2026-12-16, came in with `actions/checkout@v4`
// and the token left in .git/config) was not covered by anything, so the same two findings came back. This holds the three rules for
// whatever is in .github/workflows: a tag can be moved to other code, a commit cannot; a kept token can leak through an artifact; and a
// workflow with no `permissions:` gets the repository's default token.
const dir = ".github/workflows";
const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort();

describe.each(files)("workflow %s", (name) => {
  const lines = readFileSync(`${dir}/${name}`, "utf8").split("\n");
  const uses = lines.map((text, at) => ({ text, at })).filter((l) => /^\s*(- )?uses:\s/.test(l.text));

  it("names every action by commit, never by tag or branch", () => {
    const loose = uses.map((l) => l.text.trim().replace(/^- /, ""))
      .filter((u) => !/^uses:\s+\.\//.test(u))                                        // an action in this repository
      .filter((u) => !/^uses:\s+[\w.-]+\/[\w./-]+@[0-9a-f]{40}(\s|$)/.test(u))        // owner/repo@<commit>
      .filter((u) => !/^uses:\s+docker:\/\/\S+@sha256:[0-9a-f]{64}(\s|$)/.test(u));   // an image by digest
    expect(loose).toEqual([]);
  });

  // The lines of the step that line `at` belongs to: from its "- " to the next line at that column or to its left.
  const step = (at: number) => {
    const own = lines[at].search(/\S/);
    const dash = lines[at].trim().startsWith("- ") ? own : own - 2;
    const skip = (t: string) => t.trim() === "" || t.trim().startsWith("#");
    let from = at;
    while (from > 0 && !(lines[from].search(/\S/) === dash && lines[from].trim().startsWith("- "))) from--;
    let to = at + 1;
    while (to < lines.length && (skip(lines[to]) || lines[to].search(/\S/) > dash)) to++;
    return lines.slice(from, to);
  };

  it("never keeps the checkout token in .git/config", () => {
    const kept = uses.filter((l) => /actions\/checkout@/.test(l.text))
      .filter((l) => !step(l.at).some((t) => /^\s*persist-credentials:\s*false\b/.test(t)))
      .map((l) => `line ${l.at + 1}`);
    expect(kept).toEqual([]);
  });

  it("says what its token may do", () => {
    expect(lines.some((t) => /^permissions:/.test(t))).toBe(true);
  });
});
