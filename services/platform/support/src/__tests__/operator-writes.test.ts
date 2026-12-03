import { newPublicId } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { support } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import {
  operatorWithCapabilities,
  supportWorld,
  type SupportWorld,
} from "../contracts/testing/test-world";

/*
 * ACA-2006: support's Ops writes are listed under "operator" in .generated/write-permissions.json
 * (operators hold no academy grant, so no academy permission can name them). This pins the gate those
 * entries rely on: every write answers `not_found` to an academy owner or admin who is not an operator,
 * and every write that names a roster capability answers `not_found` to an operator without it. The
 * operators holding the capability keep each write: the operator-console, ops-platform, ops-jobs,
 * tickets, academy-invites, founding-offer and erasure-ops tests run them as such. The gate runs before
 * the handler's own checks, but Encore checks the request's shape before the handler runs (a missing
 * field is `invalid_argument` for every caller), so each body carries every field its request type
 * requires, with placeholder values. The bodies are typed, so a new required field fails the typecheck
 * here instead of the run.
 */

type Call = (a: AuthData) => Promise<unknown>;
const NOT_FOUND = "not_found/support_not_found";

const outcome = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as { code?: string; details?: unknown };
    return `${err.code}/${errorCodeOf(err.details) ?? "-"}`;
  }
};

const reason = "Operator write gate test";
const tenantAction = () => ({ idempotencyKey: idem(), id: "ten_x", reason });
const opts = (a: AuthData) => ({ authData: a });

/** Writes that need a roster capability; an operator holding only `website` is refused. */
const CAPABILITY_WRITES: [string, Call][] = [
  [
    "addOperatorNote",
    (a) => support.addOperatorNote({ idempotencyKey: idem(), id: "ten_x", body: "x" }, opts(a)),
  ],
  [
    "applyTenantCoupon",
    (a) => support.applyTenantCoupon({ ...tenantAction(), percentOff: 10, months: 1 }, opts(a)),
  ],
  [
    "applyTenantCredit",
    (a) => support.applyTenantCredit({ ...tenantAction(), amountMinor: 100 }, opts(a)),
  ],
  ["changeTenantPlan", (a) => support.changeTenantPlan({ ...tenantAction(), plan: "x" }, opts(a))],
  [
    "decideOperatorFactorReset",
    (a) =>
      support.decideOperatorFactorReset(
        { idempotencyKey: idem(), id: "x", decision: "approve", reason },
        opts(a),
      ),
  ],
  [
    "decideOperatorRecovery",
    (a) =>
      support.decideOperatorRecovery(
        { idempotencyKey: idem(), id: "x", decision: "approve", reason },
        opts(a),
      ),
  ],
  ["enterGrant", (a) => support.enterGrant({ idempotencyKey: idem(), id: "x" }, opts(a))],
  ["extendTrial", (a) => support.extendTrial({ ...tenantAction(), days: 1 }, opts(a))],
  ["holdDunning", (a) => support.holdDunning({ ...tenantAction(), until: null }, opts(a))],
  [
    "inviteOperator",
    (a) =>
      support.inviteOperator(
        {
          idempotencyKey: idem(),
          email: "x@example.test",
          name: "x",
          capabilities: ["support"],
          reason,
        },
        opts(a),
      ),
  ],
  ["issueAcademyInvite", (a) => support.issueAcademyInvite({ email: "x@example.test" }, opts(a))],
  ["markAcademyLive", (a) => support.markAcademyLive(tenantAction(), opts(a))],
  [
    "operatorReply",
    (a) => support.operatorReply({ idempotencyKey: idem(), id: "stk_x", body: "x" }, opts(a)),
  ],
  [
    "operatorResolveTicket",
    (a) => support.operatorResolveTicket({ idempotencyKey: idem(), id: "stk_x" }, opts(a)),
  ],
  [
    "operatorRetryDeadLetter",
    (a) => support.operatorRetryDeadLetter({ idempotencyKey: idem(), id: "x", reason }, opts(a)),
  ],
  ["operatorTicketAiTriage", (a) => support.operatorTicketAiTriage({ id: "stk_x" }, opts(a))],
  ["reinstateTenant", (a) => support.reinstateTenant(tenantAction(), opts(a))],
  [
    "releaseFoundingOfferPlace",
    (a) => support.releaseFoundingOfferPlace({ id: "x", reason }, opts(a)),
  ],
  [
    "removeOperatorRoster",
    (a) => support.removeOperatorRoster({ idempotencyKey: idem(), userId: "x", reason }, opts(a)),
  ],
  ["requestSupportAccess", (a) => support.requestSupportAccess(tenantAction(), opts(a))],
  [
    "resendOwnerEmail",
    (a) => support.resendOwnerEmail({ ...tenantAction(), userId: "x" }, opts(a)),
  ],
  [
    "resetOperatorFactor",
    (a) => support.resetOperatorFactor({ idempotencyKey: idem(), userId: "x", reason }, opts(a)),
  ],
  [
    "resolveCountryReview",
    (a) => support.resolveCountryReview({ ...tenantAction(), action: "clear" }, opts(a)),
  ],
  ["revokeAcademyInvite", (a) => support.revokeAcademyInvite({ id: "x" }, opts(a))],
  [
    "setAnnouncement",
    (a) =>
      support.setAnnouncement(
        { idempotencyKey: idem(), state: "operational", message: null, until: null, reason },
        opts(a),
      ),
  ],
  ["exportOperatorSessions", (a) => support.exportOperatorSessions(opts(a))],
  ["resumeSupportSession", (a) => support.resumeSupportSession({ id: "ims_x" }, opts(a))],
  [
    "startOperatorSession",
    (a) =>
      support.startOperatorSession(
        { idempotencyKey: idem(), grantId: "x", minutes: 60, reason },
        opts(a),
      ),
  ],
  [
    "setGlobalFlag",
    (a) =>
      support.setGlobalFlag({ idempotencyKey: idem(), key: "x", value: null, reason }, opts(a)),
  ],
  [
    "setOperatorAiProviderSwitch",
    (a) =>
      support.setOperatorAiProviderSwitch(
        {
          idempotencyKey: idem(),
          version: "x",
          bedrock: false,
          platformDefault: null,
          byCapability: {},
          bedrockRegion: null,
          reason,
        },
        opts(a),
      ),
  ],
  [
    "setOperatorRelease",
    (a) =>
      support.setOperatorRelease(
        {
          idempotencyKey: idem(),
          platform: "ios",
          minimumVersion: "1.0.0",
          forceUpdateBelow: "1.0.0",
          updateUrl: null,
          reason,
        },
        opts(a),
      ),
  ],
  [
    "setOperatorRoster",
    (a) =>
      support.setOperatorRoster(
        { idempotencyKey: idem(), userId: "x", capabilities: ["support"], reason },
        opts(a),
      ),
  ],
  [
    "setTenantFlag",
    (a) =>
      support.setTenantFlag(
        { idempotencyKey: idem(), id: "ten_x", key: "x", value: null, reason },
        opts(a),
      ),
  ],
  [
    "setTenantFoundingOffer",
    (a) => support.setTenantFoundingOffer({ ...tenantAction(), offer: null }, opts(a)),
  ],
  [
    "setTenantTypeModules",
    (a) => support.setTenantTypeModules({ ...tenantAction(), modules: [] }, opts(a)),
  ],
  [
    "setUserFlag",
    (a) =>
      support.setUserFlag(
        { idempotencyKey: idem(), userId: "x", key: "x", value: null, reason },
        opts(a),
      ),
  ],
  [
    "startOperatorErasure",
    (a) => support.startOperatorErasure({ ...tenantAction(), academyName: "x" }, opts(a)),
  ],
  ["suspendTenant", (a) => support.suspendTenant(tenantAction(), opts(a))],
];

/**
 * Writes any operator may run (the assistant behind its flag, the fake test outbox); ops-assistant.test.ts
 * runs the assistant as an operator. Only the non-operator refusal is pinned here.
 */
const ANY_OPERATOR_WRITES: [string, Call][] = [
  ["operatorAssistant", (a) => support.operatorAssistant({ question: "x" }, opts(a))],
  ["clearTestOutbox", (a) => support.clearTestOutbox({ idempotencyKey: idem() }, opts(a))],
];

let websiteOnly: AuthData;
let W: SupportWorld;
beforeAll(async () => {
  [websiteOnly, W] = await Promise.all([
    operatorWithCapabilities(["website"], { name: "Wendy Website" }),
    supportWorld("sow"),
  ]);
});

describe("support operator writes (ACA-2006)", () => {
  it("answer not_found to an academy owner or admin who is not an operator", async () => {
    for (const role of ["owner", "admin"]) {
      const root = testSlug("sow");
      const a = authAs({ tenantID: root, grants: [grant(role, root)], name: `An ${role}` });
      for (const [name, call] of [...CAPABILITY_WRITES, ...ANY_OPERATOR_WRITES])
        expect(`${name}: ${await outcome(call(a))}`).toBe(`${name}: ${NOT_FOUND}`);
    }
  });

  it("answer not_found to an operator without the roster capability they name", async () => {
    for (const [name, call] of CAPABILITY_WRITES)
      expect(`${name}: ${await outcome(call(websiteOnly))}`).toBe(`${name}: ${NOT_FOUND}`);
  });
});

describe("support own writes (ACA-2006)", () => {
  it("a member cannot end someone else's support session", async () => {
    // A real, open session: the academy's owner grants access and an operator enters it.
    const g = await support.createGrant(
      { idempotencyKey: idem(), scope: "academy", hours: 1, reason: "Plans page shows an error" },
      { authData: W.owner },
    );
    // A second factor proved just now, so the step-up holds however long the tests above ran.
    const operator = { ...W.operator, secondFactorAt: new Date().toISOString() };
    const s = await support.enterGrant({ id: g.id, idempotencyKey: idem() }, opts(operator));
    const SESSION_NOT_FOUND = "not_found/support_session_not_found";
    // The academy's own owner, and another operator, get the answer an id that names no session gets.
    expect(await outcome(support.exitSession({ id: s.sessionId }, opts(W.owner)))).toBe(
      SESSION_NOT_FOUND,
    );
    expect(await outcome(support.exitSession({ id: s.sessionId }, opts(websiteOnly)))).toBe(
      SESSION_NOT_FOUND,
    );
    expect(
      await outcome(
        support.exitSession({ id: newPublicId("impersonationSession") }, opts(W.owner)),
      ),
    ).toBe(SESSION_NOT_FOUND);
    // The operator who opened it still ends it.
    expect(await support.exitSession({ id: s.sessionId }, opts(operator))).toEqual({
      ended: true,
    });
  });
});
