/**
 * @file step-up-policy.test.ts
 * @description `requireStepUpFor` (ACA-3565): the flag, today's guard while it is off, the support
 * session, API keys, server-built AuthData, a delegated member with no session (ACA-3962), the act's
 * own window, the academy's rows and identity's ledger (each kind of change its own window), and
 * payout and payroll refusing delegated and no-session callers and a support session whatever
 * the flag (ACA-3978, p1 and p2).
 */
import {
  DEFAULT_STEP_UP_POLICY,
  STEP_UP_ALWAYS_ACTIONS,
  STEP_UP_OPTIONAL_ACTIONS,
  STEP_UP_SESSION_ONLY_ACTIONS,
  errorCodeOf,
  type StepUpPolicy,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  STEP_UP_PERSON_ONLY,
  STEP_UP_SESSION_ONLY,
  STEP_UP_SUPPORT_SESSION,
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
      actorLabel: "Calendar sync",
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

describe("requireStepUpFor: only a member's own sign-in confirms (ACA-3962)", () => {
  // Every "Also ask for these" row on, refunds from 1.00: every act asks.
  const everyRowOn: StepUpPolicy = {
    refunds: { on: true, minutes: 10, amountMinor: 100 },
    teamDelete: { on: true, minutes: 10 },
    messageAllFamilies: { on: true, minutes: 30 },
    roleChange: { on: true, minutes: 5 },
  };
  const rowsOn: StepUpPolicyReaders = { ...on, policy: async () => everyRowOn };
  const rowsOff: StepUpPolicyReaders = { ...on, policy: async () => DEFAULT_STEP_UP_POLICY };

  const messageOf = async (p: Promise<unknown>): Promise<string | null> => {
    try {
      await p;
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : "thrown";
    }
  };

  const noSession = { sessionRef: null, secondFactorAt: null, actingFor: null } as const;
  const delegated: Record<string, Caller> = {
    "a chat's approved write": {
      ...noSession,
      method: "bearer",
      readOnly: false,
      aiChannelWrite: { channel: "whatsapp", linkId: "acl_x" },
    },
    "an outside app over OAuth": { ...noSession, method: "bearer" },
    "a job reading as the member": {
      ...noSession,
      method: "bearer",
      purpose: "ai.workflow.coach_brief",
      readOnly: true,
    },
    // A proof copied onto it changes nothing: there is no session for the ledger to check.
    "one carrying a proof": {
      ...noSession,
      method: "bearer",
      secondFactor: "passkey",
      secondFactorAt: ago(10_000),
    },
  };

  it("refuses a delegated member with no session each always-asked act, payout and payroll included", async () => {
    for (const [who, caller] of Object.entries(delegated))
      for (const act of STEP_UP_ALWAYS_ACTIONS) {
        expect(await codeOf(requireStepUpFor(caller, act, rowsOn, { now })), `${who} ${act}`).toBe(
          "step_up_required",
        );
        expect(await messageOf(requireStepUpFor(caller, act, rowsOn, { now }))).toContain(
          STEP_UP_SESSION_ONLY,
        );
      }
  });

  it("refuses it the academy's rows that ask (refunds, roles, announcements, team delete)", async () => {
    for (const [who, caller] of Object.entries(delegated))
      for (const act of STEP_UP_OPTIONAL_ACTIONS)
        expect(
          await codeOf(requireStepUpFor(caller, act, rowsOn, { now, amountMinor: 145_000 })),
          `${who} ${act}`,
        ).toBe("step_up_required");
    // A row that can't be read asks, so it refuses too (fail closed).
    const broken: StepUpPolicyReaders = {
      ...on,
      policy: async () => {
        throw new Error("settings down");
      },
    };
    expect(
      await codeOf(
        requireStepUpFor(delegated["an outside app over OAuth"]!, "roleChange", broken, { now }),
      ),
    ).toBe("step_up_required");
  });

  it("lets it through a row the academy left off (nobody is asked)", async () => {
    for (const act of STEP_UP_OPTIONAL_ACTIONS)
      expect(
        await codeOf(
          requireStepUpFor(delegated["a chat's approved write"]!, act, rowsOff, {
            now,
            amountMinor: 145_000,
          }),
        ),
      ).toBeNull();
  });

  it("never asks identity's ledger for a delegated member", async () => {
    let asked = 0;
    const ledger: StepUpPolicyReaders = {
      ...rowsOn,
      claim: async () => {
        asked += 1;
        return { ok: true };
      },
    };
    await codeOf(
      requireStepUpFor(delegated["one carrying a proof"]!, "payoutBank", ledger, { now }),
    );
    expect(asked).toBe(0);
  });

  it("refuses an API key every always-asked act and lets it through the academy's own rows", async () => {
    const key: Caller = {
      method: "api_key",
      sessionRef: null,
      secondFactorAt: null,
      actingFor: null,
    };
    for (const act of STEP_UP_ALWAYS_ACTIONS) {
      expect(await codeOf(requireStepUpFor(key, act, rowsOn, { now })), act).toBe(
        "step_up_required",
      );
      expect(await messageOf(requireStepUpFor(key, act, rowsOn, { now }))).toContain(
        STEP_UP_PERSON_ONLY,
      );
    }
    // Even with an older guard on the act (close, ownership transfer).
    const whenOff = () => undefined;
    expect(await codeOf(requireStepUpFor(key, "closeAcademy", rowsOn, { now, whenOff }))).toBe(
      "step_up_required",
    );
    for (const act of STEP_UP_OPTIONAL_ACTIONS)
      expect(
        await codeOf(requireStepUpFor(key, act, rowsOn, { now, amountMinor: 145_000 })),
        act,
      ).toBeNull();
  });

  it("still refuses server-built AuthData that carries a delegation mark", async () => {
    const marked: Caller = {
      ...delegated["a job reading as the member"]!,
      actorLabel: "Calendar sync",
    };
    expect(await codeOf(requireStepUpFor(marked, "payrollBankFile", rowsOn, { now }))).toBe(
      "step_up_required",
    );
  });
});

/*
 * ACA-3978 (CTO ruling 3 Dec): payout onboarding and the payout OAuth link (`payoutBank`) and the
 * payroll export (`payrollBankFile`) refuse a delegated caller and any caller with no session of
 * its own, with `security.stepUpPolicy` off as with it on. A member's own session still passes
 * under the existing rules (the flag off: today's enrolment rule; on: the fresh proof and ledger).
 */
describe("requireStepUpFor: payout and payroll are a member's own session's, flag or not", () => {
  const acts = {
    "payout onboarding": "payoutBank",
    "the payout OAuth link": "payoutBank",
    "the payroll export": "payrollBankFile",
  } as const;
  const noSession = { sessionRef: null, secondFactorAt: null, actingFor: null } as const;
  const refused: Record<string, Caller> = {
    "a chat's approved write": {
      ...noSession,
      method: "bearer",
      readOnly: false,
      aiChannelWrite: { channel: "whatsapp", linkId: "acl_x" },
    },
    "an outside app over OAuth": { ...noSession, method: "bearer" },
    "a job acting as the member": {
      ...noSession,
      method: "bearer",
      purpose: "ai.workflow.coach_brief",
      readOnly: true,
    },
    "an academy API key": { ...noSession, method: "api_key" },
    "a delegated caller carrying a proof": {
      ...noSession,
      method: "bearer",
      secondFactor: "passkey",
      secondFactorAt: ago(10_000),
    },
  };
  const unreadable: StepUpPolicyReaders = {
    flag: async () => {
      throw new Error("config down");
    },
    claim: async () => ({ ok: true }),
  };
  const flags: Record<string, StepUpPolicyReaders> = {
    "flag off": off,
    "flag on": on,
    "flag unreadable": unreadable,
  };

  it("covers exactly the session-only acts", () => {
    expect([...new Set(Object.values(acts))].sort()).toEqual(
      [...STEP_UP_SESSION_ONLY_ACTIONS].sort(),
    );
  });

  it("refuses each delegated and no-session caller each act, the flag off and on", async () => {
    for (const [flag, readers] of Object.entries(flags))
      for (const [actName, act] of Object.entries(acts))
        for (const [who, caller] of Object.entries(refused))
          expect(
            await codeOf(requireStepUpFor(caller, act, readers, { now })),
            `${flag}: ${who}, ${actName}`,
          ).toBe("step_up_required");
  });

  it("says why: an API key can't, a connected app or a chat can't", async () => {
    const messageOf = async (p: Promise<unknown>): Promise<string> => {
      try {
        await p;
        return "";
      } catch (e) {
        return e instanceof Error ? e.message : "thrown";
      }
    };
    for (const act of STEP_UP_SESSION_ONLY_ACTIONS) {
      expect(
        await messageOf(requireStepUpFor(refused["an academy API key"]!, act, off, { now })),
      ).toContain(STEP_UP_PERSON_ONLY);
      expect(
        await messageOf(requireStepUpFor(refused["a chat's approved write"]!, act, off, { now })),
      ).toContain(STEP_UP_SESSION_ONLY);
      expect(
        await messageOf(requireStepUpFor(refused["an outside app over OAuth"]!, act, off, { now })),
      ).toContain(STEP_UP_SESSION_ONLY);
    }
  });

  it("refuses before the flag or today's guard is read", async () => {
    let flagRead = 0;
    let guardRan = 0;
    const counted: StepUpPolicyReaders = {
      flag: async () => {
        flagRead += 1;
        return { on: false, source: "store" };
      },
    };
    for (const act of STEP_UP_SESSION_ONLY_ACTIONS)
      await codeOf(
        requireStepUpFor(refused["an outside app over OAuth"]!, act, counted, {
          now,
          whenOff: () => {
            guardRan += 1;
          },
        }),
      );
    expect({ flagRead, guardRan }).toEqual({ flagRead: 0, guardRan: 0 });
  });

  it("lets a member's own session through under the existing rules", async () => {
    for (const act of STEP_UP_SESSION_ONLY_ACTIONS) {
      // Flag off: nothing is asked here (the enrolment rule runs at the endpoint).
      expect(await codeOf(requireStepUpFor(member(null), act, off, { now })), act).toBeNull();
      // Flag on: a fresh strong proof the ledger binds to this act.
      expect(await codeOf(requireStepUpFor(member(30_000), act, on, { now })), act).toBeNull();
      expect(await codeOf(requireStepUpFor(member(null), act, on, { now })), act).toBe(
        "step_up_required",
      );
    }
    const phone: Caller = { ...member(30_000), method: "jwt", sessionRef: null };
    expect(await codeOf(requireStepUpFor(phone, "payoutBank", on, { now }))).toBeNull();
  });

  it("keeps server-built AuthData (tests, the seed) passing, the flag off and on", async () => {
    const job: Caller = { ...noSession, method: "session_cookie", actorLabel: "Calendar sync" };
    for (const act of STEP_UP_SESSION_ONLY_ACTIONS) {
      expect(await codeOf(requireStepUpFor(job, act, off, { now })), act).toBeNull();
      expect(await codeOf(requireStepUpFor(job, act, on, { now })), act).toBeNull();
    }
  });

  it("leaves every other act to the policy while the flag is off", async () => {
    for (const act of STEP_UP_ALWAYS_ACTIONS.filter(
      (x) => !(STEP_UP_SESSION_ONLY_ACTIONS as readonly string[]).includes(x),
    ))
      expect(
        await codeOf(requireStepUpFor(refused["an outside app over OAuth"]!, act, off, { now })),
        act,
      ).toBeNull();
  });
});

/*
 * ACA-3978 p2 (2c, fail-closed default; CTO to confirm): a support session (an operator acting for
 * a member) is refused payout onboarding, the payout OAuth link and the payroll export whatever
 * the flag says, as delegated callers are. With the flag off it passed before (the enrolment rule
 * skips `actingFor`).
 */
describe("requireStepUpFor: a support session on payout and payroll (ACA-3978 p2)", () => {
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
  const unreadable: StepUpPolicyReaders = {
    flag: async () => {
      throw new Error("config down");
    },
    claim: async () => ({ ok: true }),
  };
  const messageOf = async (p: Promise<unknown>): Promise<string> => {
    try {
      await p;
      return "";
    } catch (e) {
      return e instanceof Error ? e.message : "thrown";
    }
  };

  it("refuses each session-only act, the flag off, on and unreadable", async () => {
    for (const [flag, readers] of Object.entries({ off, on, unreadable }))
      for (const act of STEP_UP_SESSION_ONLY_ACTIONS) {
        expect(
          await codeOf(requireStepUpFor(support, act, readers, { now })),
          `${flag} ${act}`,
        ).toBe("step_up_required");
        expect(await messageOf(requireStepUpFor(support, act, readers, { now }))).toContain(
          STEP_UP_SUPPORT_SESSION,
        );
      }
  });

  it("refuses before the flag or today's guard is read", async () => {
    let flagRead = 0;
    let guardRan = 0;
    const counted: StepUpPolicyReaders = {
      flag: async () => {
        flagRead += 1;
        return { on: false, source: "store" };
      },
    };
    for (const act of STEP_UP_SESSION_ONLY_ACTIONS)
      await codeOf(
        requireStepUpFor(support, act, counted, {
          now,
          whenOff: () => {
            guardRan += 1;
          },
        }),
      );
    expect({ flagRead, guardRan }).toEqual({ flagRead: 0, guardRan: 0 });
  });

  it("is refused even with a fresh proof on the session (an operator never proves the member's)", async () => {
    for (const act of STEP_UP_SESSION_ONLY_ACTIONS)
      expect(await codeOf(requireStepUpFor(support, act, on, { now })), act).toBe(
        "step_up_required",
      );
  });

  it("leaves every other act as before while the flag is off (today's guard)", async () => {
    let guardRan = 0;
    for (const act of STEP_UP_ALWAYS_ACTIONS.filter(
      (x) => !(STEP_UP_SESSION_ONLY_ACTIONS as readonly string[]).includes(x),
    ))
      expect(
        await codeOf(
          requireStepUpFor(support, act, off, {
            now,
            whenOff: () => {
              guardRan += 1;
            },
          }),
        ),
        act,
      ).toBeNull();
    expect(guardRan).toBeGreaterThan(0);
  });
});
