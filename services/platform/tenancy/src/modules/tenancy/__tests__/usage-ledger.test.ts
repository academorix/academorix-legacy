import { ACADEMY_PLANS, METERS, PLAN_CATALOGUE, VIDEO_MINUTES_PER_UNIT } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  RATED_AT,
  ledgerMonth,
  usageLedger,
  usageState,
  type UsageInputs,
  type UsageLedgerWire,
} from "../actions/usage-ledger";

const NOV = new Date("2026-11-20T10:00:00Z");
const quiet = { used: 0, notCounted: 0 };
const none: UsageInputs = {
  messaging: { sms: quiet, whatsapp: quiet },
  ai: { sidekick: null, video: null },
  storageBytes: 0,
};
const line = (v: UsageLedgerWire | null, key: string) => v?.lines.find((l) => l.key === key);

describe("usageLedger (R1-73, ACA-840)", () => {
  it("shows nothing without an active self-serve plan or a catalogue currency", () => {
    expect(usageLedger(null, "active", none, "AED", NOV)).toBeNull();
    expect(usageLedger("starter", "trialing", none, "AED", NOV)).toBeNull();
    expect(usageLedger("starter", "read_only", none, "AED", NOV)).toBeNull();
    expect(usageLedger("enterprise", "active", none, "AED", NOV)).toBeNull();
    expect(usageLedger("starter", "active", none, "EGP", NOV)).toBeNull();
    expect(usageLedger("mystery", "active", none, "AED", NOV)).toBeNull();
  });

  it("bills nothing inside the allowance and says the allowance and the unit price", () => {
    const sms = PLAN_CATALOGUE.starter.allowances.sms;
    const v = usageLedger(
      "starter",
      "active",
      {
        ...none,
        messaging: { sms: { used: sms, notCounted: 4 }, whatsapp: { used: 1, notCounted: 0 } },
      },
      "AED",
      NOV,
    );
    expect(v?.month).toBe("2026-11");
    expect(v?.totalMinor).toBe(0);
    expect(line(v, "sms")).toEqual({
      key: "sms",
      unit: "messages",
      past: "rated",
      unread: false,
      used: sms,
      notCounted: 4,
      included: sms,
      over: 0,
      cap: null,
      packsLeft: null,
      state: "used_up",
      perUnitMinor: METERS[RATED_AT.sms].overage?.AED,
      amountMinor: 0,
    });
    expect(line(v, "whatsapp")).toMatchObject({
      included: PLAN_CATALOGUE.starter.allowances.whatsapp,
      used: 1,
      state: "ok",
      perUnitMinor: METERS[RATED_AT.whatsapp].overage?.AED,
    });
  });

  it("rates use past the allowance at the catalogue's usage price, never the safety sends", () => {
    const included = PLAN_CATALOGUE.pro.allowances.sms;
    const v = usageLedger(
      "pro",
      "active",
      {
        ...none,
        messaging: { sms: { used: included + 10, notCounted: 500 }, whatsapp: quiet },
      },
      "SAR",
      NOV,
    );
    const price = METERS[RATED_AT.sms].overage?.SAR ?? 0;
    expect(line(v, "sms")).toMatchObject({ over: 10, amountMinor: 10 * price, state: "over" });
    expect(v?.currency).toBe("SAR");
    expect(v?.totalMinor).toBe(10 * price);
  });

  it("lists a source it could not read as unread, never guessed, and rates nothing for it", () => {
    const v = usageLedger(
      "pro",
      "active",
      { messaging: null, ai: null, storageBytes: null },
      "AED",
      NOV,
    );
    expect(v?.lines.map((l) => l.key)).toEqual([
      "sms",
      "whatsapp",
      "ai_credits",
      "video",
      "storage",
    ]);
    for (const l of v?.lines ?? []) {
      expect(l).toMatchObject({ unread: true, used: null, state: null, over: 0, amountMinor: 0 });
    }
    expect(line(v, "ai_credits")?.included).toBe(PLAN_CATALOGUE.pro.allowances["ai.credits"]);
    expect(line(v, "video")?.included).toBe(
      Math.floor(PLAN_CATALOGUE.pro.allowances["video.footage_minutes"] / VIDEO_MINUTES_PER_UNIT),
    );
    expect(v?.totalMinor).toBe(0);
  });

  it("draws AI credits and videos from packs past the allowance, never as overage", () => {
    const v = usageLedger(
      "pro",
      "active",
      {
        ...none,
        ai: {
          sidekick: { used: 650, allowance: 500, academyCap: null, packsLeft: 350 },
          video: { used: 4, allowance: 4, academyCap: 6, packsLeft: 0 },
        },
      },
      "AED",
      NOV,
    );
    expect(line(v, "ai_credits")).toEqual({
      key: "ai_credits",
      unit: "credits",
      past: "packs",
      unread: false,
      used: 650,
      notCounted: null,
      included: 500,
      over: 150,
      cap: null,
      packsLeft: 350,
      state: "over",
      perUnitMinor: null,
      amountMinor: 0,
    });
    expect(line(v, "video")).toMatchObject({
      unit: "videos",
      past: "packs",
      used: 4,
      included: 4,
      cap: 6,
      packsLeft: 0,
      state: "used_up",
      amountMinor: 0,
    });
    expect(v?.totalMinor).toBe(0);
  });

  it("shows a Sidekick cap of 0 as reached (the AI gate refuses every turn), never as within", () => {
    const v = usageLedger(
      "pro",
      "active",
      {
        ...none,
        ai: {
          sidekick: { used: 0, allowance: 500, academyCap: 0, packsLeft: 20 },
          video: null,
        },
      },
      "AED",
      NOV,
    );
    expect(line(v, "ai_credits")).toMatchObject({
      used: 0,
      included: 500,
      over: 0,
      cap: 0,
      packsLeft: 20,
      state: "at_cap",
      amountMinor: 0,
    });
  });

  it("reads a video cap of 0 as no cap, so the allowance alone sets the state", () => {
    const v = usageLedger(
      "pro",
      "active",
      {
        ...none,
        ai: {
          sidekick: null,
          video: { used: 1, allowance: 4, academyCap: 0, packsLeft: 0 },
        },
      },
      "AED",
      NOV,
    );
    expect(line(v, "video")).toMatchObject({
      used: 1,
      included: 4,
      cap: null,
      state: "ok",
      amountMinor: 0,
    });
  });

  it("leaves out a pool whose switch is off", () => {
    const v = usageLedger("pro", "active", none, "AED", NOV);
    expect(v?.lines.map((l) => l.key)).toEqual(["sms", "whatsapp", "storage"]);
  });

  it("counts stored bytes against the plan's storage; past it uploads are refused, not billed", () => {
    const included = ACADEMY_PLANS.starter.storageBytes ?? 0;
    const v = usageLedger(
      "starter",
      "active",
      { ...none, storageBytes: Math.ceil(included * 0.9) },
      "USD",
      NOV,
    );
    expect(line(v, "storage")).toMatchObject({
      unit: "bytes",
      past: "refused",
      included,
      over: 0,
      state: "near",
      perUnitMinor: null,
      amountMinor: 0,
    });
  });

  it("names the month in UTC", () => {
    expect(ledgerMonth(new Date("2026-12-31T23:30:00Z"))).toBe("2026-12");
    expect(ledgerMonth(new Date("2027-01-01T00:00:00Z"))).toBe("2027-01");
  });
});

describe("usageState (the meter's alert level)", () => {
  it("is near from 80 % of the allowance, used up at it and over past it", () => {
    expect(usageState(79, 100, null)).toBe("ok");
    expect(usageState(80, 100, null)).toBe("near");
    expect(usageState(100, 100, null)).toBe("used_up");
    expect(usageState(101, 100, null)).toBe("over");
  });

  it("measures near against the academy's own cap when it is below the allowance", () => {
    expect(usageState(40, 100, 50)).toBe("near");
    expect(usageState(50, 100, 50)).toBe("at_cap");
    expect(usageState(120, 100, null)).toBe("over");
  });

  it("reads a cap of zero as a cap, reached before the first unit", () => {
    expect(usageState(0, 100, 0)).toBe("at_cap");
    expect(usageState(0, null, 0)).toBe("at_cap");
    expect(usageState(120, 100, 0)).toBe("at_cap");
  });

  it("with no plan limit is only ever ok or at the academy's cap", () => {
    expect(usageState(10_000, null, null)).toBe("ok");
    expect(usageState(10_000, null, 10_000)).toBe("at_cap");
    expect(usageState(0, 0, null)).toBe("ok");
  });
});
