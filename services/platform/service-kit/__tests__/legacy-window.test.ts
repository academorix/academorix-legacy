/**
 * @file legacy-window.test.ts
 * @description Purpose: the dated windows of the old path forms (ACA-2952 trace leak f2): each is
 * open through the end of its day (UTC) and closed after, and none runs past 2027-01-31. Boundary:
 * pure; fake clock; no Encore runtime. Runtime: vitest. Governing contract:
 * packages/academorix/cli/src/core/scripts/check/sensitive-by-default.json `tokenPaths.legacy`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { LEGACY_WINDOWS, legacyOpen, movedHint, type LegacyWindow } from "../legacy-window";

const at = (iso: string) => new Date(iso);

describe("legacy windows (trace leak f2)", () => {
  it("the calendar feed's old form serves through 2027-01-31 and stops after (CTO window)", () => {
    expect(legacyOpen("calendarFeed", at("2026-12-01T09:00:00Z"))).toBe(true);
    expect(legacyOpen("calendarFeed", at("2027-01-31T23:59:59.999Z"))).toBe(true);
    expect(legacyOpen("calendarFeed", at("2027-02-01T00:00:00Z"))).toBe(false);
    expect(legacyOpen("calendarFeed", at("2027-06-01T00:00:00Z"))).toBe(false);
  });

  it("the u5 rows close after 2026-12-15", () => {
    for (const w of [
      "pushDeviceRevoke",
      "invitePreview",
      "payLink",
      "authorityInvitation",
    ] as const) {
      expect(legacyOpen(w, at("2026-12-15T12:00:00Z")), w).toBe(true);
      expect(legacyOpen(w, at("2026-12-16T00:00:00Z")), w).toBe(false);
    }
  });

  it("no window runs past 2027-01-31, the longest one (the CI check refuses a later date too)", () => {
    for (const [w, day] of Object.entries(LEGACY_WINDOWS)) {
      expect(day <= "2027-01-31", w).toBe(true);
      expect(legacyOpen(w as LegacyWindow, at("2027-02-01T00:00:00Z")), w).toBe(false);
    }
  });

  it("every window is the date its policy entry says (one date, two places)", () => {
    const policy = JSON.parse(
      readFileSync(
        join(
          __dirname,
          "../../../../packages/academorix/cli/src/core/scripts/check/sensitive-by-default.json",
        ),
        "utf8",
      ),
    ) as { tokenPaths: { legacy: { removeAfter: string; window: string }[] } };
    for (const e of policy.tokenPaths.legacy)
      expect(LEGACY_WINDOWS[e.window as LegacyWindow], e.window).toBe(e.removeAfter);
  });

  it("the hint names the new form and carries no token", () => {
    const h = movedHint("POST /notifications/push-devices/revoke");
    expect(h).toContain("POST /notifications/push-devices/revoke");
    expect(h).toMatch(/never in the URL path/);
  });
});
