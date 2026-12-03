/**
 * @file step-up-policy.test.ts
 * @description `requireStepUpFor` (ACA-3565): the flag, today's guard while it is off, the support
 * session, API keys, server-built AuthData, the act's own window, the academy's rows and identity's
 * ledger (each kind of change its own window).
 */
import { DEFAULT_STEP_UP_POLICY, errorCodeOf } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  requireStepUpFor,
  stepUpPolicyOn,
  type StepUpClaimRequest,
  type StepUpPolicyReaders,
} from "../step-up-policy";

type Caller = Parameters<typeof requireStepUpFor>[0];

const now = Date.parse("2026-12-03T10:00:00Z");
const ago = (ms: number) => new Date(now - ms).toISOString();

const member = (
  proofAgoMs: number | null,
  factor: "passkey" | "email_code" = "passkey",
): Caller => ({
  method: "session_cookie",
  sessionRef: "ses_1",
  secondFactor: proofAgoMs === null ? null : factor,
  secondFactorAt: proofAgoMs === null ? null : ago(proofAgoMs),
  actingFor: null,
});

// The ledger says yes: these tests are about the fresh check; the ledger has its own below.
const on: StepUpPolicyReaders = {
  flag: async () => ({ on: true, source: "store" }),
  claim: async () => ({ ok: true }),
};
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
    const support: Caller = {
      ...member(1_000),
      actingFor: {
        operatorUserID: "usr_op",
        grantID: "sag_x",
        grantScope: "academy",
        sessionID: "ims_x",
        special: false,
        expiresAt: ago(-60_000),
      },
    };
    expect(await codeOf(requireStepUpFor(support, "teamDelete", on, { now }))).toBe(
      "step_up_required",
    );
  });

  it("refuses an API key an always-asked act and lets it through the academy's rows", async () => {
    const key: Caller = {
      method: "api_key",
      sessionRef: null,
      secondFactorAt: null,
      actingFor: null,
    };
    expect(await codeOf(requireStepUpFor(key, "payrollBankFile", on, { now }))).toBe(
      "step_up_required",
    );
    expect(await codeOf(requireStepUpFor(key, "refunds", on, { now }))).toBeNull();
  });

  it("lets server-built AuthData through", async () => {
    const job: Caller = {
      method: "session_cookie",
      sessionRef: null,
      secondFactorAt: null,
      actingFor: null,
    };
    expect(await codeOf(requireStepUpFor(job, "closeAcademy", on, { now }))).toBeNull();
    // An act that had a guard before keeps refusing it.
    const whenOff = () => undefined;
    expect(await codeOf(requireStepUpFor(job, "closeAcademy", on, { now, whenOff }))).toBe(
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

describe("requireStepUpFor: each kind of change has its own window", () => {
  it("asks again when identity's ledger refuses the proof for this kind", async () => {
    const asked: StepUpClaimRequest[] = [];
    const ledger: StepUpPolicyReaders = {
      ...on,
      claim: async (r) => {
        asked.push(r);
        return { ok: r.act === "payrollBankFile" };
      },
    };
    expect(
      await codeOf(requireStepUpFor(member(60_000), "payrollBankFile", ledger, { now })),
    ).toBeNull();
    expect(await codeOf(requireStepUpFor(member(60_000), "appInstall", ledger, { now }))).toBe(
      "step_up_required",
    );
    expect(asked).toEqual([
      { act: "payrollBankFile", windowMinutes: 10 },
      { act: "appInstall", windowMinutes: 10 },
    ]);
  });

  it("passes the shorter window of the act and the realm", async () => {
    const asked: StepUpClaimRequest[] = [];
    const ledger: StepUpPolicyReaders = {
      ...on,
      claim: async (r) => {
        asked.push(r);
        return { ok: true };
      },
    };
    await requireStepUpFor({ ...member(30_000), stepUpMinutes: 5 }, "payrollBankFile", ledger, {
      now,
    });
    await requireStepUpFor(member(30_000), "payoutBank", ledger, { now });
    expect(asked.map((r) => r.windowMinutes)).toEqual([5, 2]);
  });

  it("asks when there is no ledger or it can't answer (fail closed)", async () => {
    const none: StepUpPolicyReaders = { flag: on.flag };
    expect(await codeOf(requireStepUpFor(member(30_000), "closeAcademy", none, { now }))).toBe(
      "step_up_required",
    );
    const down: StepUpPolicyReaders = {
      ...on,
      claim: async () => {
        throw new Error("identity down");
      },
    };
    expect(await codeOf(requireStepUpFor(member(30_000), "closeAcademy", down, { now }))).toBe(
      "step_up_required",
    );
  });

  it("never asks the ledger when the fresh check already refused", async () => {
    let asked = 0;
    const ledger: StepUpPolicyReaders = {
      ...on,
      claim: async () => {
        asked += 1;
        return { ok: true };
      },
    };
    expect(await codeOf(requireStepUpFor(member(null), "closeAcademy", ledger, { now }))).toBe(
      "step_up_required",
    );
    expect(asked).toBe(0);
  });
});
