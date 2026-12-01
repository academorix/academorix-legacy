import { AI_CAPABILITY_PERMISSION } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  CAPABILITY_MODULE,
  WEARABLES_TASK,
  isCapability,
  systemPrompt,
} from "../modules/capabilities/functions/capabilities.function";
import { WEARABLES_UNITS, wearablesFacts } from "../modules/assistant/functions/context.function";

/*
 * The wearables facts source in the assistant (ACA-1514), pure: a capability registered only
 * behind the wearables module, an allow-listed snapshot with units, and a task that quotes
 * numbers exactly and never ranks.
 */

const stored = {
  startsAt: "2026-09-21T09:30:00.000Z",
  activity: "match",
  durationS: 5400,
  distanceM: 6120,
  sprintCount: 14,
  topSpeedMps: 7.4,
  shotCount: 3,
  splits: [{ startsAt: "2026-09-21T09:30:00.000Z", walkM: 120, runM: 310, sprintM: 45 }],
};

describe("athlete.wearables (ACA-1514)", () => {
  it("is a capability that exists only while the wearables module is on", () => {
    expect(isCapability("athlete.wearables")).toBe(true);
    expect(CAPABILITY_MODULE["athlete.wearables"]).toBe("wearables");
    expect(AI_CAPABILITY_PERMISSION["athlete.wearables"]).toBe("athletes.drafts");
  });

  it("the facts snapshot holds the stored aggregates with units, and nothing else", () => {
    const leaky = {
      ...stored,
      athleteName: "Sami Example",
      dateOfBirth: "2014-02-03",
      heightCm: 150,
      weightKg: 40,
      eptsStatus: "ready",
      eptsSummary: { hsr: 1 },
      externalUserId: "4812",
      splits: [{ ...stored.splits[0]!, heartRate: 180 }],
    };
    const f = wearablesFacts([leaky as typeof stored]);
    expect(f.units).toEqual(WEARABLES_UNITS);
    expect(f.sessions).toEqual([stored]);
    const text = JSON.stringify(f);
    for (const banned of [/Sami/, /birth/i, /height/i, /weight/i, /epts/i, /4812/, /heart/i])
      expect(text, String(banned)).not.toMatch(banned);
  });

  it("the task quotes numbers exactly with units and never ranks or compares", () => {
    expect(WEARABLES_TASK).toMatch(/exactly as given with its unit/);
    expect(WEARABLES_TASK).toMatch(/never estimate/);
    expect(WEARABLES_TASK).toMatch(/rank/);
    expect(systemPrompt("en")).toMatch(/Never rate, rank or compare children/);
  });
});
