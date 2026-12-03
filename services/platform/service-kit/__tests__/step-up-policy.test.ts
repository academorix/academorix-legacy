/**
 * @file step-up-policy.test.ts
 * @description `requireStepUpFor` (ACA-3565): the flag, today's guard while it is off, the support
 * session, API keys, server-built AuthData, the act's own window and the academy's rows.
 */
import { DEFAULT_STEP_UP_POLICY, errorCodeOf } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { requireStepUpFor, stepUpPolicyOn, type StepUpPolicyReaders } from "../step-up-policy";

const now = Date.parse("2026-12-03T10:00:00Z");
const ago = (ms: number) => new Date(now - ms).toISOString();

const member = (proofAgoMs: number | null, factor: "passkey" | "email_code" = "passkey") => ({
  method: "session_cookie" as const,
  sessionRef: "ses_1",
  secondFactor: proofAgoMs === null ? null : factor,
  secondFactorAt: proofAgoMs === null ? null : ago(proofAgoMs),
  actingFor: null,
});

const on: StepUpPolicyReaders = { flag: async () => ({ on: true, source: "store" }) };
const off: StepUpPolicyReaders = { flag: async () => ({ on: false, source: "store" }) };

const codeOf = async (p: Promise<unknown>): Promise<string | null> => {
  try {
    await p;
    return null;
  } catch (e) {
    return (
      errorCodeOf(typeof e === "object" && e !== null ? Reflect.get(e, "details") : undefined) ??
      "thrown"
    );
  }
};

describe("stepUpPolicyOn", () => {
  it("follows the stored flag and applies the policy when the flag can't be read", async () => {
    expect(await stepUpPolicyOn(on)).toBe(true);
    expect(await stepUpPolicyOn(off)).toBe(false);
    expect(await stepUpPolicyOn({ flag: async () => ({ on: false, source: "defaults" }) })).toBe(
      true,
    );
    expect(
      await stepUpPolicyOn({
        flag: async () => {
          throw new Error("config down");
        },
      }),
    ).toBe(true);
  });
});

describe("requireStepUpFor", () => {
  it("runs today's guard, and nothing else, while the flag is off", async () => {
    let ran = false;
    await requireStepUpFor(member(null), "payoutBank", off, {
      now,
      whenOff: () => {
        ran = true;
      },
    });
    expect(ran).toBe(true);
  });

  it("asks an always-asked act every time: an older confirmation no longer counts", async () => {
    expect(await codeOf(requireStepUpFor(member(30_000), "payoutBank", on, { now }))).toBeNull();
    expect(await codeOf(requireStepUpFor(member(5 * 60_000), "payoutBank", on, { now }))).toBe(
      "step_up_required",
    );
    expect(
      await codeOf(requireStepUpFor(member(5 * 60_000), "payrollBankFile", on, { now })),
    ).toBeNull();
    expect(
      await codeOf(requireStepUpFor(member(11 * 60_000), "payrollBankFile", on, { now })),
    ).toBe("step_up_required");
  });

  it("never takes the emailed code for an always-asked act", async () => {
    expect(
      await codeOf(requireStepUpFor(member(10_000, "email_code"), "closeAcademy", on, { now })),
    ).toBe("step_up_required");
  });

  it("stays closed inside a support session", async () => {
    const support = {
      ...member(1_000),
      actingFor: {
        operatorUserID: "usr_op",
        operatorName: "Op",
        grantID: "sag_x",
        grantScope: "academy",
        sessionID: "ims_x",
        special: false,
        expiresAt: ago(-60_000),
      },
    };
    expect(await codeOf(requireStepUpFor(support as never, "teamDelete", on, { now }))).toBe(
      "step_up_required",
    );
  });

  it("refuses an API key an always-asked act and lets it through the academy's rows", async () => {
    const key = {
      method: "api_key" as const,
      sessionRef: null,
      secondFactorAt: null,
      actingFor: null,
    };
    expect(await codeOf(requireStepUpFor(key as never, "payrollBankFile", on, { now }))).toBe(
      "step_up_required",
    );
    expect(await codeOf(requireStepUpFor(key as never, "refunds", on, { now }))).toBeNull();
  });

  it("lets server-built AuthData through", async () => {
    const job = {
      method: "session_cookie" as const,
      sessionRef: null,
      secondFactorAt: null,
      actingFor: null,
    };
    expect(await codeOf(requireStepUpFor(job as never, "closeAcademy", on, { now }))).toBeNull();
    // An act that had a guard before keeps refusing it.
    const whenOff = () => undefined;
    expect(await codeOf(requireStepUpFor(job as never, "closeAcademy", on, { now, whenOff }))).toBe(
      "step_up_required",
    );
  });

  it("reads the academy's rows for an optional act", async () => {
    const readers = (policy: unknown): StepUpPolicyReaders => ({
      ...on,
      policy: async () => policy,
    });
    const offRows = readers(DEFAULT_STEP_UP_POLICY);
    expect(await codeOf(requireStepUpFor(member(null), "teamDelete", offRows, { now }))).toBeNull();
    const refunds = readers({
      ...DEFAULT_STEP_UP_POLICY,
      refunds: { on: true, minutes: 10, amountMinor: 100_000 },
    });
    expect(
      await codeOf(requireStepUpFor(member(null), "refunds", refunds, { now, amountMinor: 5_000 })),
    ).toBeNull();
    expect(
      await codeOf(
        requireStepUpFor(member(null), "refunds", refunds, { now, amountMinor: 145_000 }),
      ),
    ).toBe("step_up_required");
    expect(
      await codeOf(
        requireStepUpFor(member(60_000), "refunds", refunds, { now, amountMinor: 145_000 }),
      ),
    ).toBeNull();
  });

  it("asks when the academy's rows can't be read (fail closed)", async () => {
    const broken: StepUpPolicyReaders = {
      ...on,
      policy: async () => {
        throw new Error("settings down");
      },
    };
    expect(await codeOf(requireStepUpFor(member(null), "teamDelete", broken, { now }))).toBe(
      "step_up_required",
    );
    expect(
      await codeOf(requireStepUpFor(member(60_000, "email_code"), "teamDelete", broken, { now })),
    ).toBeNull();
  });
});
