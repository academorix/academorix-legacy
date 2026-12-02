import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import type { AuthData } from "../../../service-kit/auth-data";
import { hasFresh } from "../../../service-kit/step-up-rule";
import {
  checkEnforced,
  pauseHolds,
  PAUSE_MS,
} from "../../../../id/identity/src/modules/identity/actions/token-revocation-switch-rule";
import {
  PAUSE_OPS_CHANNEL,
  PAUSED_ACTION,
  pauseOperatorNotice,
  pauseOpsAlert,
  pauseTrailEntry,
  RESUMED_ACTION,
  resumeTrailEntry,
  REVOCATION_CHECK_CAPABILITY,
  runPause,
  runResume,
  type PauseOutcome,
  type PauseView,
} from "../modules/support/actions/revocation-check-rule";

/*
 * ACA-2919 kill switch (CTO FIG-88, 30 Nov): the Ops pause's audit row and notice (pure), and a
 * source guard that each Ops write writes its trail row after identity answered. The Encore case
 * (the row read back from operator_tenant_log) is ops-revocation-check.test.ts: written, run on the
 * test track.
 */

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, "../modules/support/actions/ops-revocation-check.ts"), "utf8");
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

  it("each Ops write runs the one order: the gate with step-up, the reason, identity, the row, Ops", () => {
    // r4b: the endpoints are wired through runPause / runResume (whose order the tests below
    // drive); the gate is operatorWith with step-up, the reason the live ops.reason rule.
    expect(src).toContain(
      "gate: () => operatorWith(REVOCATION_CHECK_CAPABILITY, { stepUp: true })",
    );
    expect(src).toContain("reason: (raw) => operatorReason(raw)");
    expect(src).toContain(
      "trail: (a, entry) => logOperatorAction(a, null, entry.action, entry.body)",
    );
    for (const [name, flow, call] of [
      [
        "operatorPauseTokenRevocationCheck",
        "runPause(req.reason",
        "identity.pauseTokenRevocationCheck(",
      ],
      [
        "operatorResumeTokenRevocationCheck",
        "runResume(req.reason",
        "identity.resumeTokenRevocationCheck(",
      ],
    ] as const) {
      const body = bodyOf(name);
      expect(body).toContain(flow);
      expect(body).toContain(call);
      expect(body).not.toContain("logOperatorAction"); // only through the flow's trail step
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

/*
 * r4b (CTO addendum 3): the pause endpoint enforces exactly the kill-switch rules. The flow is
 * driven with the endpoint's own order (runPause / runResume); the gate below decides with the same
 * pure predicates operatorWith uses (the Operator Flag, the roster capability, `hasFresh`, which for
 * an operator never counts an emailed code), the reason with the 10–500 default of ops.reason.*.
 * The Encore case (the real gate, the row read back, the notices) is ops-revocation-check.test.ts.
 */

type Caller = Pick<
  AuthData,
  "userID" | "operator" | "actingFor" | "secondFactor" | "secondFactorAt"
> & { roster: string[] };

class Refused extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

const NOW = Date.parse("2026-11-30T19:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();

const operator = (over: Partial<Caller> = {}): Caller =>
  ({
    userID: "usr_0000000000000000000000000c",
    operator: true,
    actingFor: undefined,
    secondFactor: "passkey",
    secondFactorAt: iso(Date.now() - 60_000),
    roster: [REVOCATION_CHECK_CAPABILITY],
    ...over,
  }) as Caller;

function world(
  opts: {
    alreadyPaused?: boolean;
    nothingToEnd?: boolean;
    trailFails?: boolean;
    opsFails?: boolean;
  } = {},
) {
  const order: string[] = [];
  const rows: { action: string; body: string }[] = [];
  const told: unknown[] = [];
  const pause: PauseView = {
    id: "0193a000-0000-7000-8000-000000000001",
    pausedAt: iso(NOW),
    resumesAt: iso(NOW + PAUSE_MS),
  };
  const steps = (c: Caller) => ({
    gate: async () => {
      // operatorWith(platform_config, { stepUp: true }): flag and roster first, then the factor.
      if (c.operator !== true || c.actingFor || !c.roster.includes(REVOCATION_CHECK_CAPABILITY))
        throw new Refused("support_not_found");
      if (!hasFresh(c as never, "standard")) throw new Refused("operator_step_up_required");
      order.push("gate");
      return c;
    },
    reason: async (raw: string | undefined) => {
      const r = (raw ?? "").trim();
      if (r.length < 10 || r.length > 500) throw new Refused("support_reason_must_be_characters");
      order.push("reason");
      return r;
    },
    once: <T>(_a: Caller, run: () => Promise<T>) => {
      order.push("once");
      return run();
    },
    pause: async (): Promise<PauseOutcome> => {
      order.push("identity");
      return { pause, alreadyPaused: opts.alreadyPaused === true };
    },
    resume: async () => {
      order.push("identity");
      return { resumed: opts.nothingToEnd !== true };
    },
    trail: async (_a: Caller, entry: { action: string; body: string }) => {
      order.push("trail");
      if (opts.trailFails) throw new Error("operator trail unavailable");
      rows.push(entry);
    },
    tellOps: async (_a: Caller, what: unknown) => {
      order.push("ops");
      told.push(what);
      if (opts.opsFails) throw new Error("mail down");
    },
  });
  return { order, rows, told, pause, steps };
}

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof Refused ? e.code : String(e);
  }
};

const REASON = "INC-77: revocation reads time out in one region";

describe("r4b: the pause endpoint enforces the kill-switch rules", () => {
  it("a non-operator is refused (not_found), and nothing is paused, written or sent", async () => {
    for (const c of [
      operator({ operator: false }),
      operator({ roster: ["support"] }), // an operator without platform_config
      operator({ actingFor: { tenantId: "ten_x" } as never }), // inside a support session
    ]) {
      const w = world();
      expect(await codeOf(runPause(REASON, w.steps(c)))).toBe("support_not_found");
      expect(await codeOf(runResume(REASON, w.steps(c)))).toBe("support_not_found");
      expect(w.order).toEqual([]);
      expect(w.rows).toEqual([]);
      expect(w.told).toEqual([]);
    }
  });

  it("without step-up it is refused before anything: no fresh factor, a stale one, an emailed code", async () => {
    for (const c of [
      operator({ secondFactorAt: null }),
      operator({ secondFactorAt: iso(Date.now() - 11 * 60_000) }),
      operator({ secondFactor: "email_code" }), // an operator never confirms with the mailbox
    ]) {
      const w = world();
      expect(await codeOf(runPause(REASON, w.steps(c)))).toBe("operator_step_up_required");
      expect(await codeOf(runResume(REASON, w.steps(c)))).toBe("operator_step_up_required");
      expect(w.order).toEqual([]);
      expect(w.rows).toEqual([]);
      expect(w.told).toEqual([]);
    }
  });

  it("step-up is asked before the reason is judged (the retry after confirming is the first act)", async () => {
    const w = world();
    expect(await codeOf(runPause("", w.steps(operator({ secondFactorAt: null }))))).toBe(
      "operator_step_up_required",
    );
  });

  it("without a reason it is refused, after the gate and before identity", async () => {
    for (const reason of [undefined, "", "     ", "too short"]) {
      const w = world();
      expect(await codeOf(runPause(reason, w.steps(operator())))).toBe(
        "support_reason_must_be_characters",
      );
      expect(await codeOf(runResume(reason, w.steps(operator())))).toBe(
        "support_reason_must_be_characters",
      );
      expect(w.order).toEqual(["gate", "gate"]);
      expect(w.rows).toEqual([]);
      expect(w.told).toEqual([]);
    }
  });

  it("a pause writes the audit row, then tells Ops; identity tells the owners", async () => {
    const w = world();
    const out = await runPause(REASON, w.steps(operator()));
    expect(out).toEqual({ pause: w.pause, alreadyPaused: false });
    expect(w.order).toEqual(["gate", "reason", "once", "identity", "trail", "ops"]);
    expect(w.rows).toEqual([
      pauseTrailEntry({ reason: REASON, resumesAt: w.pause.resumesAt, alreadyPaused: false }),
    ]);
    expect(w.rows[0]?.body).toContain(REASON);
    expect(w.told).toEqual([{ paused: true, pause: w.pause }]);
    // The owners' notice is identity's, in the pause's own request (token-revocation-switch-api.ts).
    const identitySrc = readFileSync(
      join(
        here,
        "..",
        "..",
        "..",
        "..",
        "id",
        "identity",
        "src",
        "modules",
        "identity",
        "actions",
        "token-revocation-switch-api.ts",
      ),
      "utf8",
    );
    expect(identitySrc).toContain("void tellOwners(out.pause)");
    expect(identitySrc).toContain('action: "token_revocation_check.paused"');
  });

  it("Ops is told even when the trail write fails; the failure still reaches the operator", async () => {
    const w = world({ trailFails: true });
    expect(await codeOf(runPause(REASON, w.steps(operator())))).toBe(
      "Error: operator trail unavailable",
    );
    expect(w.order).toEqual(["gate", "reason", "once", "identity", "trail", "ops"]);
    expect(w.told).toHaveLength(1);
    // The retry finds the pause holding: its row is the audit, and nobody is told twice.
    const retry = world({ alreadyPaused: true });
    await runPause(REASON, retry.steps(operator()));
    expect(retry.rows[0]?.body).toContain("not extended");
    expect(retry.told).toEqual([]);
  });

  it("an Ops notice that fails never fails the pause", async () => {
    const w = world({ opsFails: true });
    expect((await runPause(REASON, w.steps(operator()))).alreadyPaused).toBe(false);
    expect(w.rows).toHaveLength(1);
  });

  it("an early end writes its row and tells Ops only when it ended a pause", async () => {
    const ended = world();
    expect(await runResume(REASON, ended.steps(operator()))).toEqual({ resumed: true });
    expect(ended.order).toEqual(["gate", "reason", "once", "identity", "trail", "ops"]);
    expect(ended.rows).toEqual([resumeTrailEntry({ reason: REASON, resumed: true })]);
    expect(ended.told).toEqual([{ paused: false }]);
    const none = world({ nothingToEnd: true });
    expect(await runResume(REASON, none.steps(operator()))).toEqual({ resumed: false });
    expect(none.rows[0]?.body).toContain("nothing changed");
    expect(none.told).toEqual([]);
  });

  it("the check turns back on by itself 60 minutes after the pause began", async () => {
    const w = world();
    const { pause } = await runPause(REASON, w.steps(operator()));
    const held = {
      id: pause.id,
      pausedAt: Date.parse(pause.pausedAt),
      resumesAt: Date.parse(pause.resumesAt),
    };
    expect(held.resumesAt - held.pausedAt).toBe(60 * 60_000);
    expect(checkEnforced({ flagOn: true, pause: held, now: NOW + 59 * 60_000 })).toBe(false);
    expect(checkEnforced({ flagOn: true, pause: held, now: NOW + 60 * 60_000 })).toBe(true);
    // A row that claims longer still ends at 60 minutes.
    expect(pauseHolds({ ...held, resumesAt: NOW + 3 * PAUSE_MS }, NOW + PAUSE_MS)).toBe(false);
  });
});

describe("r4b: the Ops alerts channel", () => {
  it("posts the pause with when it turns back on; words and times only", () => {
    const a = pauseOpsAlert("prod", { paused: true, resumesAt: "2026-11-30T20:00:00.000Z" });
    expect(a?.channel).toBe(PAUSE_OPS_CHANNEL);
    expect(a?.channel).toBe("#acx-alerts-prod");
    expect(a?.text).toContain("2026-11-30T20:00:00.000Z");
    expect(a?.text).toContain("60 minutes at most");
    expect(a?.text).not.toMatch(/usr_|INC-|@|https?:/);
  });

  it("posts an early end, and nothing when no pause was ended", () => {
    expect(pauseOpsAlert("prod", { paused: false, resumed: true })?.text).toContain("on again");
    expect(pauseOpsAlert("prod", { paused: false, resumed: false })).toBeNull();
  });

  it("every operator is emailed, the one who paused it included", () => {
    expect(src).toContain("operatorsHolding(OPERATOR_CAPABILITIES, [])");
  });
});
