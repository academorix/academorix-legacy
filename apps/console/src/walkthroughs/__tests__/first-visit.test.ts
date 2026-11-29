import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { NEW_ACCOUNT_QUIET_MS } from "@academorix/domain";

import { CONSOLE_HOME_SURFACE, consoleFirstVisitHeld, consoleSectionOf } from "../first-visit";
import { CONSOLE_STORY_DEFS } from "../story-defs";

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
