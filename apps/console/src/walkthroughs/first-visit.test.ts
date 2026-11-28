import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { mergeSeen, NEW_ACCOUNT_QUIET_MS, type SeenMap } from "@academorix/domain";

import {
  CONSOLE_HOME_SURFACE,
  consoleFirstVisitHeld,
  consoleSectionOf,
  FIRST_VISIT_OUTCOME_ON_OPEN,
  storyEndWrites,
} from "./first-visit";
import { CONSOLE_STORY_DEFS } from "./story-defs";

describe("first-visit story on a brand-new account (ACA-2229)", () => {
  const made = "2026-11-26T09:00:00.000Z";
  const t0 = Date.parse(made);

  it("treats the dashboard route as the home section, which has a story", () => {
    assert.equal(consoleSectionOf("/"), CONSOLE_HOME_SURFACE);
    assert.ok(CONSOLE_STORY_DEFS.some((s) => s.surface === CONSOLE_HOME_SURFACE));
  });

  it("holds the dashboard story on the account's first day", () => {
    const home = consoleSectionOf("/");
    assert.ok(home);
    assert.equal(consoleFirstVisitHeld(home, made, t0 + 2_000), true);
    assert.equal(consoleFirstVisitHeld(home, made, t0 + NEW_ACCOUNT_QUIET_MS), false);
  });

  it("leaves other sections and older accounts alone", () => {
    const other = CONSOLE_STORY_DEFS.find((s) => s.surface !== CONSOLE_HOME_SURFACE);
    assert.ok(other);
    assert.equal(consoleFirstVisitHeld(other.surface, made, t0 + 2_000), false);
    assert.equal(
      consoleFirstVisitHeld(CONSOLE_HOME_SURFACE, "2026-09-01T00:00:00.000Z", t0),
      false,
    );
    assert.equal(consoleFirstVisitHeld(CONSOLE_HOME_SURFACE, null, t0), false);
  });
});

describe("a first-visit story opens once (ACA-2646, ui.md 5g.5)", () => {
  const id = "console.schedule";
  const version = 1;
  const at = "2026-11-28T10:00:00.000Z";
  // The same check the provider runs on page load (`isStoryDue`'s seen part).
  const opensOnLoad = (seen: SeenMap) => (seen[id]?.version ?? 0) < version;

  it("is recorded when it opens, so a reload mid-story does not open it again", () => {
    // The member's Seen Record: a settings value (user scope), read again on every load.
    let server: SeenMap = {};
    assert.equal(opensOnLoad(server), true, "the first visit opens the story");
    server = mergeSeen(server, { [id]: { version, outcome: FIRST_VISIT_OUTCOME_ON_OPEN, at } });
    assert.equal(opensOnLoad(server), false, "a reload before any button is pressed stays closed");
    assert.equal(opensOnLoad(server), false, "and so does every page load after that");
  });

  it("upgrades the record when the member finishes the story it opened", () => {
    const prior = { version, outcome: FIRST_VISIT_OUTCOME_ON_OPEN, at };
    assert.equal(storyEndWrites({ prior, version, firstVisit: true, completed: true }), true);
    assert.equal(storyEndWrites({ prior, version, firstVisit: true, completed: false }), false);
    const done = mergeSeen(
      { [id]: prior },
      { [id]: { version, outcome: "completed", at: "2026-11-28T10:01:00.000Z" } },
    );
    assert.equal(done[id]?.outcome, "completed");
  });

  it("keeps a replay of a recorded version quiet, and writes a new version", () => {
    const prior = { version, outcome: "completed" as const, at };
    assert.equal(storyEndWrites({ prior, version, firstVisit: false, completed: true }), false);
    assert.equal(storyEndWrites({ prior, version, firstVisit: true, completed: true }), false);
    const skipped = { version, outcome: "skipped" as const, at };
    assert.equal(
      storyEndWrites({ prior: skipped, version, firstVisit: false, completed: true }),
      false,
    );
    assert.equal(
      storyEndWrites({ prior: undefined, version, firstVisit: false, completed: false }),
      true,
    );
    assert.equal(storyEndWrites({ prior, version: 2, firstVisit: false, completed: true }), true);
  });

  it("the provider writes the record the moment it opens a first-visit story", () => {
    const src = readFileSync(
      new URL("../components/platform/story-host.tsx", import.meta.url),
      "utf8",
    );
    assert.match(
      src,
      /open\(story, "first_visit"\);\s*void markSeen\(story\.id, story\.version, FIRST_VISIT_OUTCOME_ON_OPEN\);/,
    );
    assert.match(src, /storyEndWrites\(\{/);
    assert.doesNotMatch(src, /localStorage/);
  });
});
