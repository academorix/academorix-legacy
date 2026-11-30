import { describe, expect, it } from "vitest";

import {
  checkSwitch,
  cleanJournal,
  journalAction,
  journalBody,
  MAX_JOURNAL_ENTRIES,
  switchAction,
} from "./maintenance-switch-rule";

/* Maintenance mode (ACA-2928): the pure rules of the operator's switch. */

const now = Date.parse("2026-11-30T20:00:00.000Z");
const at = (h: number) => new Date(now + h * 3600 * 1000).toISOString();

describe("checkSwitch", () => {
  it("switches on until an end time up to 8 hours away", () => {
    expect(checkSwitch({ on: true, until: at(2) }, now)).toEqual({
      ok: true,
      value: { on: true, until: at(2) },
    });
    expect(checkSwitch({ on: true, until: at(8) }, now).ok).toBe(true);
  });

  it("refuses on without an end time, one in the past, or one more than 8 hours away", () => {
    const code = (until: string | null | undefined) => {
      const c = checkSwitch({ on: true, until }, now);
      return c.ok ? "ok" : c.code;
    };
    expect(code(undefined)).toBe("support_maintenance_end_time_required");
    expect(code("soon")).toBe("support_maintenance_end_time_required");
    expect(code(at(0))).toBe("support_maintenance_end_time_must_be_in_the_future");
    expect(code(at(-1))).toBe("support_maintenance_end_time_must_be_in_the_future");
    expect(code(at(8.01))).toBe("support_maintenance_end_time_at_most_8_hours");
  });

  it("switches off with no end time (one sent is ignored)", () => {
    expect(checkSwitch({ on: false, until: at(30) }, now)).toEqual({
      ok: true,
      value: { on: false, until: null },
    });
  });
});

describe("the journal", () => {
  it("keeps known entries, trimmed, and drops the rest", () => {
    const entries = cleanJournal([
      { kind: "auto", on: true, at: at(0), streak: 3, extra: "dropped" },
      { kind: "manual", on: false, at: at(0), by: " op@academorix.com ", reason: "  done  " },
      { kind: "expired", on: false, at: at(0), until: at(-1) },
      {
        kind: "manual",
        on: true,
        at: at(0),
        by: "op@academorix.com",
        group: " ops-bg ",
        until: at(1),
      },
      { kind: "other", on: true, at: at(0) },
      { kind: "auto", on: "yes", at: at(0) },
      { kind: "auto", on: true, at: "yesterday" },
      null,
    ]);
    expect(entries).toEqual([
      { kind: "auto", on: true, at: at(0), streak: 3 },
      { kind: "manual", on: false, at: at(0), by: "op@academorix.com", reason: "done" },
      { kind: "expired", on: false, at: at(0), until: at(-1) },
      {
        kind: "manual",
        on: true,
        at: at(0),
        by: "op@academorix.com",
        until: at(1),
        group: "ops-bg",
      },
    ]);
  });

  it("takes at most MAX_JOURNAL_ENTRIES and nothing from a non-list", () => {
    const many = Array.from({ length: MAX_JOURNAL_ENTRIES + 5 }, () => ({
      kind: "auto",
      on: false,
      at: at(0),
    }));
    expect(cleanJournal(many)).toHaveLength(MAX_JOURNAL_ENTRIES);
    expect(cleanJournal("nope")).toEqual([]);
  });

  it("names each entry in the trail", () => {
    expect(switchAction(true)).toBe("maintenance.switched_on");
    expect(switchAction(false)).toBe("maintenance.switched_off");
    expect(journalAction({ kind: "auto", on: true, at: at(0) })).toBe("maintenance.auto_on");
    expect(journalAction({ kind: "auto", on: false, at: at(0) })).toBe("maintenance.auto_off");
    expect(journalAction({ kind: "expired", on: false, at: at(0) })).toBe(
      "maintenance.manual_expired",
    );
    expect(journalAction({ kind: "manual", on: true, at: at(0) })).toBe(
      "maintenance.break_glass_on",
    );
    expect(journalAction({ kind: "manual", on: false, at: at(0) })).toBe(
      "maintenance.switched_off_offline",
    );
    expect(
      journalBody({
        kind: "manual",
        on: true,
        at: at(0),
        by: "op@academorix.com",
        group: "ops-bg",
      }),
    ).toBe(`manual on at ${at(0)} by op@academorix.com (break-glass, Access group ops-bg)`);
    expect(journalBody({ kind: "auto", on: true, at: at(0), streak: 3 })).toBe(
      `auto on at ${at(0)} after 3 failed checks`,
    );
  });
});
