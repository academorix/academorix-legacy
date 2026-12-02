/**
 * @file dsl-rota-ops.test.ts
 * @description The gate of the audited Ops clear of the safeguarding-routing dead letters
 * (ACA-2960): the exposed support routes run the real operator gate (authority.ts
 * `operatorWith("support", { stepUp: true })`, policy.ts `requireOperatorFlag`,
 * lib/operator-authority.ts `requireOperatorStepUp`) before safety is ever asked. A member, an
 * operator inside a support session, an operator without the roster's `support`, an operator with
 * no second factor on this sign-in and an operator without a fresh second factor are all refused,
 * and safety's clear and the operator trail are never reached. Only an operator on the roster with
 * a fresh factor gets through, and the trail keeps the reason and the count, nothing else.
 *
 * Plain Vitest (no `encore test`): the Encore runtime, the roster table, safety, the cache and the
 * settings read are stubbed; the gate itself is the real code.
 *
 * Purpose: pin that support.operatorClearDslRotaDeadLetters is operator-only with step-up, a
 * reason and an audit row, on the server.
 * Boundary: test-only; no database, no network.
 * Runtime: Vitest (Node), no Encore runtime.
 * Governing contract: Linear ACA-2960; .generated/write-permissions.json "operator".
 */
import { errorCodeOf } from "@academorix/domain";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AuthData } from "../../../service-kit/auth-data";

const h = vi.hoisted(() => ({
  who: null as unknown,
  roster: new Map<string, string[]>(),
  clear: vi.fn(),
  health: vi.fn(),
  trail: vi.fn(),
  trailQuiet: vi.fn(),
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
  safety: { clearDslRotaDeadLetters: h.clear, dslRotaDeliveryHealth: h.health },
  tenancy: {},
}));
// The roster table: the caller's row, read by authority.ts on every call. No real database
// module (it would load the Postgres driver): lib/errors.ts only needs the two error classes.
vi.mock("@academorix/db", () => ({
  InvalidIdError: class InvalidIdError extends Error {},
  NoTenantError: class NoTenantError extends Error {},
  tryFromPublicId: () => null,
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
  logOperatorAction: h.trail,
  logOperatorActionQuietly: h.trailQuiet,
}));
vi.mock("../../../service-kit/idempotency", () => ({
  idempotencyActor: (a: { userID: string }) => a.userID,
  idempotent: (_store: unknown, _key: unknown, fn: () => Promise<unknown>) => fn(),
}));

import {
  operatorClearDslRotaDeadLetters,
  operatorDslRotaHealth,
} from "../modules/support/actions/dsl-rota-ops";

const REASON = "Every dead-lettered grant change was replayed and handled; incident 5b checked.";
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

type Clear = (req: { idempotencyKey: string; reason: string }) => Promise<unknown>;
type Read = () => Promise<unknown>;

const clear = (who: unknown) => {
  h.who = who;
  return (operatorClearDslRotaDeadLetters as unknown as Clear)({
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
  h.clear.mockReset();
  h.clear.mockResolvedValue({ cleared: 3 });
  h.health.mockReset();
  h.health.mockResolvedValue({
    healthy: false,
    reasons: ["dead_letter"],
    oldestUndeliveredMinutes: null,
    retryingMessages: 0,
    deadLetters: 3,
  });
  h.trail.mockReset();
  h.trailQuiet.mockReset();
});

describe("support.operatorClearDslRotaDeadLetters: operator-only, with step-up and a reason (ACA-2960)", () => {
  it("refuses an academy member (no Operator Flag), even an owner with a fresh factor: not found", async () => {
    const owner = {
      ...OPS,
      userID: "usr_owner",
      tenantID: "ten_a",
      operator: false,
      grants: [{ role: "owner", scopePath: "/ten_a" }],
    };
    expect(await clear(owner)).toBe("not_found/support_not_found");
    expect(h.clear).not.toHaveBeenCalled();
    expect(h.trail).not.toHaveBeenCalled();
  });

  it("refuses an operator inside a support session: not found", async () => {
    expect(await clear({ ...OPS, actingFor: { userID: "usr_member" } })).toBe(
      "not_found/support_not_found",
    );
    expect(h.clear).not.toHaveBeenCalled();
  });

  it("refuses an operator without the roster's support capability: not found, before any step-up", async () => {
    expect(await clear({ ...OPS, userID: "usr_billing", secondFactorAt: minutesAgo(60) })).toBe(
      "not_found/support_not_found",
    );
    h.roster.delete("usr_ops");
    expect(await clear(OPS)).toBe("not_found/support_not_found");
    expect(h.clear).not.toHaveBeenCalled();
  });

  it("refuses an operator with no second factor on this sign-in", async () => {
    expect(await clear({ ...OPS, secondFactor: undefined, secondFactorAt: undefined })).toBe(
      "permission_denied/support_operator_factor_required",
    );
    expect(h.clear).not.toHaveBeenCalled();
  });

  it("refuses an operator without a fresh second factor: operator_step_up_required, nothing cleared", async () => {
    for (const secondFactorAt of [minutesAgo(60), undefined])
      expect(await clear({ ...OPS, secondFactorAt })).toBe(
        "permission_denied/operator_step_up_required",
      );
    expect(h.clear).not.toHaveBeenCalled();
    expect(h.trail).not.toHaveBeenCalled();
  });

  it("refuses an idle-locked or expired operator session", async () => {
    expect(await clear({ ...OPS, operatorSession: { state: "idle" } })).toBe(
      "permission_denied/operator_session_locked",
    );
    expect(await clear({ ...OPS, operatorSession: { state: "expired" } })).toBe(
      "permission_denied/operator_session_expired",
    );
    expect(h.clear).not.toHaveBeenCalled();
  });

  it("lets an operator with support and a fresh factor clear; the trail keeps the reason and the count only", async () => {
    expect(await clear(OPS)).toBe("ok");
    expect(h.clear).toHaveBeenCalledTimes(1);
    expect(h.clear).toHaveBeenCalledWith();
    // The request row (the reason) is written before the clear, the result row (the count) after.
    expect(h.trail).toHaveBeenCalledTimes(1);
    const [actor, tenantId, action, body] = h.trail.mock.calls[0] as [
      AuthData,
      string | null,
      string,
      string,
    ];
    expect(actor.userID).toBe("usr_ops");
    expect(tenantId).toBeNull();
    expect(action).toBe("dsl_rota.dead_letters_clear_requested");
    expect(body).toContain(REASON);
    expect(h.trailQuiet).toHaveBeenCalledTimes(1);
    const [, quietTenant, quietAction, quietBody] = h.trailQuiet.mock.calls[0] as [
      AuthData,
      string | null,
      string,
      string,
    ];
    expect(quietTenant).toBeNull();
    expect(quietAction).toBe("dsl_rota.dead_letters_cleared");
    expect(quietBody).toContain("3");
    expect(quietBody).not.toContain(REASON);
  });

  it("answers the count safety cleared, and nothing more", async () => {
    h.who = OPS;
    const out = await (operatorClearDslRotaDeadLetters as unknown as Clear)({
      idempotencyKey: "idem-2",
      reason: REASON,
    });
    expect(out).toEqual({ cleared: 3 });
  });
});

describe("support.operatorDslRotaHealth: operators only", () => {
  const read = (who: unknown) => {
    h.who = who;
    return (operatorDslRotaHealth as unknown as Read)().then(
      () => "ok",
      (e: { code?: string; details?: unknown }) => `${e.code}/${errorCodeOf(e.details) ?? "-"}`,
    );
  };

  it("refuses a member; any operator on the roster reads the counts", async () => {
    expect(await read({ ...OPS, userID: "usr_owner", tenantID: "ten_a", operator: false })).toBe(
      "not_found/support_not_found",
    );
    expect(h.health).not.toHaveBeenCalled();
    expect(await read(OPS)).toBe("ok");
    expect(await read({ ...OPS, userID: "usr_billing" })).toBe("ok");
    expect(h.health).toHaveBeenCalledTimes(2);
  });
});
