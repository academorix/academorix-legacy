import { errorCodeOf } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { support } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { operatorWithCapabilities } from "./test-world";

/*
 * ACA-2006: support's Ops writes are listed under "operator" in tools/scripts/data/write-permissions.json
 * (operators hold no academy grant, so no academy permission can name them). This pins the gate those
 * entries rely on: every write answers `not_found` to an academy owner or admin who is not an operator,
 * and every write that names a roster capability answers `not_found` to an operator without it. The
 * operators holding the capability keep each write: the operator-console, ops-platform, ops-jobs,
 * tickets, academy-invites, founding-offer and erasure-ops tests run them as such. The gate runs before any
 * validation, so the request bodies only need the path parameters.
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

const body = (extra: Record<string, unknown> = {}) =>
  ({ idempotencyKey: idem(), reason: "Operator write gate test", ...extra }) as never;
const tenant = { id: "ten_x" };
const opts = (a: AuthData) => ({ authData: a });

/** Writes that need a roster capability; an operator holding only `website` is refused. */
const CAPABILITY_WRITES: [string, Call][] = [
  ["addOperatorNote", (a) => support.addOperatorNote(body(tenant), opts(a))],
  ["applyTenantCoupon", (a) => support.applyTenantCoupon(body(tenant), opts(a))],
  ["applyTenantCredit", (a) => support.applyTenantCredit(body(tenant), opts(a))],
  ["changeTenantPlan", (a) => support.changeTenantPlan(body(tenant), opts(a))],
  ["enterGrant", (a) => support.enterGrant(body({ id: "x" }), opts(a))],
  ["extendTrial", (a) => support.extendTrial(body(tenant), opts(a))],
  ["holdDunning", (a) => support.holdDunning(body(tenant), opts(a))],
  ["inviteOperator", (a) => support.inviteOperator(body(), opts(a))],
  ["issueAcademyInvite", (a) => support.issueAcademyInvite(body(), opts(a))],
  ["markAcademyLive", (a) => support.markAcademyLive(body(tenant), opts(a))],
  [
    "operatorDecideRequirement",
    (a) => support.operatorDecideRequirement(body({ itemId: "x" }), opts(a)),
  ],
  ["operatorReply", (a) => support.operatorReply(body({ id: "stk_x" }), opts(a))],
  ["operatorResolveTicket", (a) => support.operatorResolveTicket(body({ id: "stk_x" }), opts(a))],
  ["operatorRetryDeadLetter", (a) => support.operatorRetryDeadLetter(body({ id: "x" }), opts(a))],
  ["operatorTicketAiTriage", (a) => support.operatorTicketAiTriage(body({ id: "stk_x" }), opts(a))],
  ["reinstateTenant", (a) => support.reinstateTenant(body(tenant), opts(a))],
  [
    "releaseFoundingOfferPlace",
    (a) => support.releaseFoundingOfferPlace(body({ id: "x" }), opts(a)),
  ],
  ["removeOperatorRoster", (a) => support.removeOperatorRoster(body({ userId: "x" }), opts(a))],
  ["requestSupportAccess", (a) => support.requestSupportAccess(body(tenant), opts(a))],
  ["resendOwnerEmail", (a) => support.resendOwnerEmail(body({ ...tenant, userId: "x" }), opts(a))],
  ["resetOperatorFactor", (a) => support.resetOperatorFactor(body({ userId: "x" }), opts(a))],
  ["resolveCountryReview", (a) => support.resolveCountryReview(body(tenant), opts(a))],
  ["revokeAcademyInvite", (a) => support.revokeAcademyInvite(body({ id: "x" }), opts(a))],
  ["setAnnouncement", (a) => support.setAnnouncement(body(), opts(a))],
  ["setGlobalFlag", (a) => support.setGlobalFlag(body({ key: "x" }), opts(a))],
  ["setOperatorRelease", (a) => support.setOperatorRelease(body({ platform: "ios" }), opts(a))],
  ["setOperatorRoster", (a) => support.setOperatorRoster(body({ userId: "x" }), opts(a))],
  ["setTenantFlag", (a) => support.setTenantFlag(body({ ...tenant, key: "x" }), opts(a))],
  ["setTenantFoundingOffer", (a) => support.setTenantFoundingOffer(body(tenant), opts(a))],
  ["setUserFlag", (a) => support.setUserFlag(body({ userId: "x", key: "x" }), opts(a))],
  ["startOperatorErasure", (a) => support.startOperatorErasure(body(tenant), opts(a))],
  ["suspendTenant", (a) => support.suspendTenant(body(tenant), opts(a))],
];

/**
 * Writes any operator may run (the assistant behind its flag, the fake test outbox); ops-assistant.test.ts
 * runs the assistant as an operator. Only the non-operator refusal is pinned here.
 */
const ANY_OPERATOR_WRITES: [string, Call][] = [
  ["operatorAssistant", (a) => support.operatorAssistant(body({ question: "x" }), opts(a))],
  ["clearTestOutbox", (a) => support.clearTestOutbox(body(), opts(a))],
];

let websiteOnly: AuthData;
beforeAll(async () => {
  websiteOnly = await operatorWithCapabilities(["website"], { name: "Wendy Website" });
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
    const root = testSlug("sow");
    const a = authAs({ tenantID: root, grants: [grant("owner", root)], name: "Ola Owner" });
    expect(await outcome(support.exitSession({ id: "x" } as never, opts(a)))).toBe(
      "not_found/support_session_not_found",
    );
  });
});
