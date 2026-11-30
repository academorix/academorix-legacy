import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  PAUSED_ACTION,
  pauseOperatorNotice,
  pauseTrailEntry,
  RESUMED_ACTION,
  resumeTrailEntry,
  REVOCATION_CHECK_CAPABILITY,
} from "./revocation-check-rule";

/*
 * ACA-2919 kill switch (CTO FIG-88, 30 Nov): the Ops pause's audit row and notice (pure), and a
 * source guard that each Ops write writes its trail row after identity answered. The Encore case
 * (the row read back from operator_tenant_log) is ops-revocation-check.test.ts: written, run on the
 * test track.
 */

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, "ops-revocation-check.ts"), "utf8");
const bodyOf = (name: string) => {
  const start = src.indexOf(`export const ${name} = api(`);
  const next = src.indexOf("export const ", start + 1);
  return src.slice(start, next < 0 ? undefined : next);
};

describe("the pause's audit row (operator trail)", () => {
  it("says what, until when and why, and that it turns back on by itself", () => {
    const e = pauseTrailEntry({
      reason: "INC-42: revocation reads time out",
      resumesAt: "2026-11-30T18:00:00.000Z",
      alreadyPaused: false,
    });
    expect(e.action).toBe(PAUSED_ACTION);
    expect(e.action).toMatch(/^[a-z][a-z0-9_.]{2,80}$/); // the trail's own rule
    expect(e.body).toContain("2026-11-30T18:00:00.000Z");
    expect(e.body).toContain("60 minutes, then on again by itself");
    expect(e.body).toContain("INC-42: revocation reads time out");
  });

  it("a second pause while one holds is recorded, and says it was not extended", () => {
    const e = pauseTrailEntry({ reason: "again", resumesAt: "t", alreadyPaused: true });
    expect(e.action).toBe(PAUSED_ACTION);
    expect(e.body).toContain("not extended");
  });

  it("ending it early is its own row", () => {
    expect(resumeTrailEntry({ reason: "fixed", resumed: true })).toEqual({
      action: RESUMED_ACTION,
      body: "Revoked-before check pause ended early; the check is on again — fixed",
    });
    expect(resumeTrailEntry({ reason: "x", resumed: false }).body).toContain("nothing changed");
  });

  it("each Ops write writes its trail row after identity answered, and needs step-up", () => {
    for (const [name, call] of [
      ["operatorPauseTokenRevocationCheck", "identity.pauseTokenRevocationCheck("],
      ["operatorResumeTokenRevocationCheck", "identity.resumeTokenRevocationCheck("],
    ] as const) {
      const body = bodyOf(name);
      expect(body).toContain("operatorWith(REVOCATION_CHECK_CAPABILITY, { stepUp: true })");
      expect(body).toContain("await operatorReason(req.reason)");
      const asked = body.indexOf(call);
      const logged = body.indexOf("await logOperatorAction(a, null, entry.action, entry.body)");
      expect(asked).toBeGreaterThan(0);
      expect(logged).toBeGreaterThan(asked);
    }
    expect(REVOCATION_CHECK_CAPABILITY).toBe("platform_config");
  });
});

describe("the operators' email", () => {
  it("names when it turns back on; no reason, no name, no link", () => {
    for (const locale of ["en", "ar", null]) {
      const n = pauseOperatorNotice(locale, "2026-11-30T18:00:00.000Z");
      expect(n.body).toContain("2026-11-30T18:00:00.000Z");
      expect(n.body).not.toMatch(/https?:|INC-|@/);
    }
  });
});
