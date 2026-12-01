import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { reception as frontdesk } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem } from "#lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../operations/scheduling/src/__tests__/test-world";
import { onRefundChanged } from "../actions/approvals.action";
import { ApprovalRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * F-03 (threat model, pilot): the approvals inbox lists and decides a refund at the refund's own
 * scope, carried by `refund-changed`. A finance user of one team does not see another team's refund;
 * a guardian grant across the academy widens nothing; a row stored before the event carried a scope
 * counts as academy-wide. Needs the Encore test environment.
 */

let w: OpsWorld;
let u10Finance: AuthData;
let dualFinance: AuthData;
let u10Refund: string;
let u12Refund: string;
let legacyRefund: string;

const requested = (refundId: string, scopePath: string | undefined) => ({
  version: 1 as const,
  dedupeKey: `refund-requested:${refundId}`,
  tenantId: w.owner.tenantID!,
  kind: "requested" as const,
  refundId,
  orderId: newPublicId("order"),
  invoiceId: null,
  payerUserId: newPublicId("user"),
  amount: { amountMinor: 1_000, currency: "AED" },
  destination: "wallet" as const,
  ...(scopePath === undefined ? {} : { scopePath }),
  occurredAt: new Date().toISOString(),
});

const inbox = async (who: AuthData) =>
  (await frontdesk.approvals({ kind: "refund" }, { authData: who })).rows;

beforeAll(async () => {
  w = await opsWorld("rfdesk");
  u10Finance = authAs({
    tenantID: w.owner.tenantID!,
    grants: [grant("finance", w.u10.path)],
    name: "U10 Finance",
  });
  dualFinance = authAs({
    tenantID: w.owner.tenantID!,
    grants: [grant("finance", w.u10.path), grant("parent_guardian", w.rootPath)],
    name: "U10 Finance and guardian",
  });
  u10Refund = newPublicId("refund");
  u12Refund = newPublicId("refund");
  legacyRefund = newPublicId("refund");
  await onRefundChanged(requested(u10Refund, w.u10.path));
  await onRefundChanged(requested(u12Refund, w.u12.path));
  // Published before the event carried a scope.
  await onRefundChanged(requested(legacyRefund, undefined));
});

describe("the approvals inbox shows a refund only at its own scope", () => {
  it("stores the scope the event carries", async () => {
    const orm = await getOrm();
    const row = await withTenant(orm, { tenantID: w.owner.tenantID! }, (em) =>
      em.findOne(ApprovalRow, { id: `refund:${u12Refund}` }),
    );
    expect(row?.scopePath).toBe(w.u12.path);
  });

  it("a finance user of one team sees that team's refund only, and may decide it", async () => {
    const rows = await inbox(u10Finance);
    expect(rows.map((r) => r.sourceId)).toEqual([u10Refund]);
    expect(rows[0]?.can.decide).toBe(true);
  });

  it("a guardian grant across the academy widens nothing", async () => {
    expect((await inbox(dualFinance)).map((r) => r.sourceId)).toEqual([u10Refund]);
  });

  it("the owner sees every refund, the unscoped one as academy-wide, and may decide each", async () => {
    const rows = (await inbox(w.owner)).filter((r) =>
      [u10Refund, u12Refund, legacyRefund].includes(r.sourceId),
    );
    expect(rows.map((r) => r.sourceId).sort()).toEqual([u10Refund, u12Refund, legacyRefund].sort());
    expect(rows.every((r) => r.can.decide)).toBe(true);
  });

  it("deciding another team's refund answers as for a decided one, and nothing changes", async () => {
    const r = await frontdesk.decideApprovals(
      {
        idempotencyKey: idem(),
        approvalIds: [`refund:${u12Refund}`],
        approve: false,
        note: "Not ours",
      },
      { authData: u10Finance },
    );
    expect(r.ok).toEqual([]);
    expect(r.failed[0]?.message).toMatch(/already decided or withdrawn/);
    const orm = await getOrm();
    const row = await withTenant(orm, { tenantID: w.owner.tenantID! }, (em) =>
      em.findOne(ApprovalRow, { id: `refund:${u12Refund}` }),
    );
    expect(row?.status).toBe("pending");
  });
});
