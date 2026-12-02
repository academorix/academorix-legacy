/**
 * @file safeguarding-lead-ops.test.ts
 * @description The gate of the Ops safeguarding-lead confirmation (ACA-2885 s2; write-permissions
 * ledger "operator"): the exposed support route runs the real operator gate (authority.ts
 * `operatorWith("support", { stepUp: true })`, policy.ts `requireOperatorFlag`,
 * lib/operator-authority.ts `requireOperatorStepUp`) before iam is ever asked. A member, an
 * operator inside a support session, an operator without the roster's `support`, an operator with
 * no second factor on this sign-in and an operator without a fresh second factor are all refused,
 * and iam's confirm and the operator trail are never reached. Only an operator on the roster with
 * a fresh factor gets through, and the trail names the academy iam read from the record.
 *
 * Plain Vitest (no `encore test`): the Encore runtime, the roster table, iam, the cache and the
 * settings read are stubbed; the gate itself is the real code. The end-to-end rule (two owners,
 * the operator in the grant, the academy from the record) is the Encore suite
 * iam/dsl-ops-confirm.test.ts.
 *
 * Purpose: pin that support.operatorConfirmSafeguardingLead is operator-only with step-up, on the
 * server.
 * Boundary: test-only; no database, no network.
 * Runtime: Vitest (Node), no Encore runtime.
 * Governing contract: Linear ACA-2885; .generated/write-permissions.json "operator".
 */
import { errorCodeOf } from "@academorix/domain";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AuthData } from "../../../service-kit/auth-data";

const h = vi.hoisted(() => ({
  who: null as unknown,
  roster: new Map<string, string[]>(),
  confirm: vi.fn(),
  list: vi.fn(),
  trail: vi.fn(),
}));

vi.mock("encore.dev", () => ({
  appMeta: () => ({ environment: { name: "test", type: "test", cloud: "local" } }),
}));
vi.mock("encore.dev/log", () => ({ error: () => undefined, warn: () => undefined }));
vi.mock("encore.dev/api", () => {
  class APIError extends Error {
    constructor(
      readonly code: string,
      message: string,
      readonly details?: unknown,
    ) {
      super(message);
    }
    withDetails(details: unknown): APIError {
      return new APIError(this.code, this.message, details);
    }
    static notFound = (m: string) => new APIError("not_found", m);
    static permissionDenied = (m: string) => new APIError("permission_denied", m);
    static invalidArgument = (m: string) => new APIError("invalid_argument", m);
    static failedPrecondition = (m: string) => new APIError("failed_precondition", m);
    static unauthenticated = (m: string) => new APIError("unauthenticated", m);
    static alreadyExists = (m: string) => new APIError("already_exists", m);
    static aborted = (m: string) => new APIError("aborted", m);
    static resourceExhausted = (m: string) => new APIError("resource_exhausted", m);
  }
  // `api(options, handler)` is the handler itself here: the test calls it directly.
  return { APIError, api: (_options: unknown, handler: unknown) => handler };
});
vi.mock("~encore/auth", () => ({ getAuthData: () => h.who }));
vi.mock("~encore/clients", () => ({
  iam: { opsConfirmSafeguardingLeadGrant: h.confirm, opsSafeguardingLeadConfirmations: h.list },
}));
// The roster table: the caller's row, read by authority.ts on every call. No real database
// module (it would load the Postgres driver): lib/errors.ts only needs the two error classes.
vi.mock("@academorix/db", () => ({
  InvalidIdError: class InvalidIdError extends Error {},
  NoTenantError: class NoTenantError extends Error {},
  withGlobal: async (_orm: unknown, fn: (em: unknown) => unknown) =>
    fn({
      findOne: async (_row: unknown, where: { userId: string }) => {
        const capabilities = h.roster.get(where.userId);
        return capabilities ? { capabilities } : null;
      },
    }),
}));
// The entity is only a token for findOne here.
vi.mock("../database/entities/entities", () => ({
  OperatorRosterRow: { name: "OperatorRosterRow" },
}));
vi.mock("../database/orm", () => ({ getOrm: async () => ({}) }));
vi.mock("../infra/cache", () => ({ idempotencyStore: {} }));
vi.mock("../modules/support_chat/services/settings-read.service", () => ({
  operatorReason: async (r: string) => r.trim(),
  operatorStepUpAsks: async () => false,
}));
vi.mock("../modules/operator_roster/services/trail.service", () => ({
  logOperatorActionQuietly: h.trail,
}));
vi.mock("../../../service-kit/idempotency", () => ({
  idempotencyActor: (a: { userID: string }) => a.userID,
  idempotent: (_store: unknown, _key: unknown, fn: () => Promise<unknown>) => fn(),
}));

import {
  operatorConfirmSafeguardingLead,
  operatorSafeguardingLeadConfirmations,
} from "../modules/support/actions/safeguarding-lead-ops";

const REASON = "The academy's only owner asked by phone; ticket 4411 checked.";
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

/** An operator on the roster with `support`, a factor on this sign-in proved a minute ago. */
const OPS = {
  userID: "usr_ops",
  tenantID: null,
  operator: true,
  secondFactor: "totp",
  secondFactorAt: minutesAgo(1),
  grants: [],
  grantedPaths: [],
} as unknown as AuthData;

type Confirm = (req: {
  confirmationId: string;
  idempotencyKey: string;
  reason: string;
}) => Promise<unknown>;
type List = (req: { id: string }) => Promise<unknown>;

const confirm = (who: unknown) => {
  h.who = who;
  return (operatorConfirmSafeguardingLead as unknown as Confirm)({
    confirmationId: "dgc_1",
    idempotencyKey: "idem-1",
    reason: REASON,
  }).then(
    () => "ok",
    (e: { code?: string; details?: unknown }) => `${e.code}/${errorCodeOf(e.details) ?? "-"}`,
  );
};

beforeEach(() => {
  h.roster.clear();
  h.roster.set("usr_ops", ["support"]);
  h.roster.set("usr_billing", ["billing"]);
  h.confirm.mockReset();
  h.confirm.mockResolvedValue({ tenantId: "ten_from_record", confirmation: { id: "dgc_1" } });
  h.list.mockReset();
  h.list.mockResolvedValue({ ownerCount: 1, confirmations: [] });
  h.trail.mockReset();
});

describe("support.operatorConfirmSafeguardingLead: operator-only, with step-up (ACA-2885)", () => {
  it("refuses an academy member (no Operator Flag), even an owner with a fresh factor: not found", async () => {
    const owner = {
      ...OPS,
      userID: "usr_owner",
      tenantID: "ten_a",
      operator: false,
      grants: [{ role: "owner", scopePath: "/ten_a" }],
    };
    expect(await confirm(owner)).toBe("not_found/support_not_found");
    expect(h.confirm).not.toHaveBeenCalled();
    expect(h.trail).not.toHaveBeenCalled();
  });

  it("refuses an operator inside a support session: not found", async () => {
    expect(await confirm({ ...OPS, actingFor: { userID: "usr_member" } })).toBe(
      "not_found/support_not_found",
    );
    expect(h.confirm).not.toHaveBeenCalled();
  });

  it("refuses an operator without the roster's support capability: not found, before any step-up", async () => {
    // A stale factor too: the step-up is asked last, so this caller is never told about it.
    expect(await confirm({ ...OPS, userID: "usr_billing", secondFactorAt: minutesAgo(60) })).toBe(
      "not_found/support_not_found",
    );
    h.roster.delete("usr_ops");
    expect(await confirm(OPS)).toBe("not_found/support_not_found");
    expect(h.confirm).not.toHaveBeenCalled();
  });

  it("refuses an operator with no second factor on this sign-in", async () => {
    expect(await confirm({ ...OPS, secondFactor: undefined, secondFactorAt: undefined })).toBe(
      "permission_denied/support_operator_factor_required",
    );
    expect(h.confirm).not.toHaveBeenCalled();
  });

  it("refuses an operator without a fresh second factor: operator_step_up_required, nothing confirmed", async () => {
    for (const secondFactorAt of [minutesAgo(60), undefined])
      expect(await confirm({ ...OPS, secondFactorAt })).toBe(
        "permission_denied/operator_step_up_required",
      );
    expect(h.confirm).not.toHaveBeenCalled();
    expect(h.trail).not.toHaveBeenCalled();
  });

  it("refuses an idle-locked or expired operator session", async () => {
    expect(await confirm({ ...OPS, operatorSession: { state: "idle" } })).toBe(
      "permission_denied/operator_session_locked",
    );
    expect(await confirm({ ...OPS, operatorSession: { state: "expired" } })).toBe(
      "permission_denied/operator_session_expired",
    );
    expect(h.confirm).not.toHaveBeenCalled();
  });

  it("lets an operator with support and a fresh factor confirm; the trail names the academy from the record", async () => {
    expect(await confirm(OPS)).toBe("ok");
    expect(h.confirm).toHaveBeenCalledTimes(1);
    expect(h.confirm).toHaveBeenCalledWith({
      confirmationId: "dgc_1",
      reason: REASON,
      idempotencyKey: "idem-1",
    });
    expect(h.trail).toHaveBeenCalledTimes(1);
    const [actor, tenantId, action] = h.trail.mock.calls[0] as [AuthData, string, string];
    expect(actor.userID).toBe("usr_ops");
    expect(tenantId).toBe("ten_from_record");
    expect(action).toBe("dsl_grant.confirmed");
  });
});

describe("support.operatorSafeguardingLeadConfirmations: operators only", () => {
  const list = (who: unknown) => {
    h.who = who;
    return (operatorSafeguardingLeadConfirmations as unknown as List)({ id: "ten_a" }).then(
      () => "ok",
      (e: { code?: string; details?: unknown }) => `${e.code}/${errorCodeOf(e.details) ?? "-"}`,
    );
  };

  it("refuses a member and an operator without support; an operator on the roster reads", async () => {
    expect(await list({ ...OPS, userID: "usr_owner", tenantID: "ten_a", operator: false })).toBe(
      "not_found/support_not_found",
    );
    expect(await list({ ...OPS, userID: "usr_billing" })).toBe("not_found/support_not_found");
    expect(h.list).not.toHaveBeenCalled();
    expect(await list(OPS)).toBe("ok");
    expect(h.list).toHaveBeenCalledWith({ tenantId: "ten_a" });
  });
});
