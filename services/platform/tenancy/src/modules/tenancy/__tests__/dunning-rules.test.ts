import { describe, expect, it } from "vitest";

import {
  dunningStage,
  dunningThresholds,
  DUNNING_DEFAULTS,
} from "../functions/dunning-rules.function";

const DAY = 86_400_000;
const now = new Date("2026-11-30T12:00:00Z");
const ago = (days: number) => new Date(now.getTime() - days * DAY);

describe("dunningStage (D-10)", () => {
  it("is none while paid up or still inside the retry window", () => {
    expect(dunningStage(null, now)).toBeNull();
    expect(dunningStage(ago(13.9), now)).toBeNull();
  });

  it("is read-only from day 14 and suspended from day 30", () => {
    expect(dunningStage(ago(14), now)).toBe("read_only");
    expect(dunningStage(ago(29.9), now)).toBe("read_only");
    expect(dunningStage(ago(30), now)).toBe("suspended");
  });

  it("follows the configured thresholds", () => {
    expect(dunningStage(ago(8), now, { readOnlyDays: 7, suspendDays: 21 })).toBe("read_only");
    expect(dunningStage(ago(21), now, { readOnlyDays: 7, suspendDays: 21 })).toBe("suspended");
    // suspend at or below read-only: straight to suspended
    expect(dunningStage(ago(10), now, { readOnlyDays: 20, suspendDays: 10 })).toBe("suspended");
  });

  it("an operator hold keeps the academy open until it lapses", () => {
    const hold = new Date(now.getTime() + DAY);
    expect(dunningStage(ago(40), now, DUNNING_DEFAULTS, hold)).toBeNull();
    expect(dunningStage(ago(40), now, DUNNING_DEFAULTS, ago(1))).toBe("suspended");
  });
});

describe("dunningThresholds", () => {
  it("reads the settings and falls back to the defaults", () => {
    expect(dunningThresholds(new Map())).toEqual(DUNNING_DEFAULTS);
    expect(
      dunningThresholds(
        new Map<string, unknown>([
          ["billing.dunning.readOnlyDays", 7],
          ["billing.dunning.suspendDays", "x"],
        ]),
      ),
    ).toEqual({ readOnlyDays: 7, suspendDays: 30 });
  });
});
