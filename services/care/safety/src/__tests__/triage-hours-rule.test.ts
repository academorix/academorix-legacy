import { TRIAGE_SLA_HOURS, triageHoursKey } from "@academorix/domain";
import { describe, expect, it, vi } from "vitest";

import {
  triageHoursVia,
  TRIAGE_SETTINGS_PREFIX,
  type TriageReaders,
} from "../modules/safety/functions/triage-hours-rule";

// The settings service accepts a prefix of exactly one module segment (`tenantValuesInternal`,
// platform/settings/internal.ts); a second dot answers `invalid_argument`.
const ONE_MODULE_SEGMENT = /^[a-z][a-zA-Z0-9]*\.$/;

const readers = (
  platform: Record<string, unknown>,
  academy: Record<string, unknown>,
): TriageReaders & { academySpy: ReturnType<typeof vi.fn> } => {
  const academySpy = vi.fn(async (prefix: string) => {
    if (!ONE_MODULE_SEGMENT.test(prefix)) throw new Error("invalid_argument: bad prefix");
    return {
      entries: Object.entries(academy)
        .filter(([k]) => k.startsWith(prefix))
        .map(([key, value]) => ({ key, value })),
    };
  });
  return { platform: async () => ({ values: platform }), academy: academySpy, academySpy };
};

describe("triageHoursVia", () => {
  it("asks the settings service with a prefix it accepts", () => {
    expect(TRIAGE_SETTINGS_PREFIX).toMatch(ONE_MODULE_SEGMENT);
    expect(triageHoursKey("high").startsWith(TRIAGE_SETTINGS_PREFIX)).toBe(true);
  });

  it("an academy's shorter value reaches the hours that apply", async () => {
    const high = triageHoursKey("high");
    const r = readers({ [high]: 24 }, { [high]: 12 });
    const onError = vi.fn();
    expect((await triageHoursVia(r, onError)).high).toBe(12);
    expect(onError).not.toHaveBeenCalled();
    expect(r.academySpy).toHaveBeenCalledWith("safeguarding.");
  });

  it("the operator's platform standard reaches them, and a longer academy value does not", async () => {
    const medium = triageHoursKey("medium");
    const r = readers({ [medium]: 48 }, { [medium]: 60 });
    expect((await triageHoursVia(r, vi.fn())).medium).toBe(48);
  });

  it("a platform value longer than the code's standard never lengthens a deadline", async () => {
    const high = triageHoursKey("high");
    const r = readers({ [high]: 48 }, { [high]: 36 });
    expect((await triageHoursVia(r, vi.fn())).high).toBe(TRIAGE_SLA_HOURS.high);
  });

  it("an unanswered read is the code's standard, and the error is reported", async () => {
    const onError = vi.fn();
    const hours = await triageHoursVia(
      {
        platform: async () => {
          throw new Error("down");
        },
        academy: async () => ({ entries: [] }),
      },
      onError,
    );
    expect(hours).toEqual(TRIAGE_SLA_HOURS);
    expect(onError).toHaveBeenCalledOnce();
  });
});
