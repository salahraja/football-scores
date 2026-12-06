import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";

// A public repository with a BZZOIRO_TOKEN in its build (2026-12-06, from the Atlas sweep: "Gitleaks - detect secrets in Git repos").
// The whole history is scanned for committed keys and tokens on every pull request, on main, and weekly, as Ranoo does
// (job-auto-apply/.github/workflows/secrets.yml): gitleaks' own container image pinned by digest, a read-only token, no credentials kept.
describe("the secret scan", () => {
  const file = ".github/workflows/secrets.yml";

  it("exists and runs on pull requests, on main and weekly", () => {
    expect(existsSync(file)).toBe(true);
    const y = readFileSync(file, "utf8");
    expect(y).toMatch(/^\s+pull_request:/m);
    expect(y).toMatch(/branches: \[main\]/);
    expect(y).toMatch(/cron: "/);
  });

  it("reads only, keeps no credentials, scans the whole history with a pinned image", () => {
    const y = readFileSync(file, "utf8");
    expect(y).toMatch(/^permissions:\n\s+contents: read$/m);
    expect(y).toMatch(/persist-credentials: false/);
    expect(y).toMatch(/fetch-depth: 0/);
    expect(y).toMatch(/actions\/checkout@[0-9a-f]{40}/);                  // pinned to a commit, not a tag
    expect(y).toMatch(/ghcr\.io\/gitleaks\/gitleaks:v[\d.]+@sha256:[0-9a-f]{64}/);
    expect(y).toMatch(/--redact/);                                       // a finding never prints the secret into the log
  });
});
