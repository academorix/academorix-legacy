import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";

import { idem } from "#lib/testing";
import {
  opsWorld,
  type OpsWorld,
} from "../../../../../../operations/scheduling/src/__tests__/test-world";
import { ApprovalRow } from "../../../database/entities/entities";
import { lockApproval, onRefundChanged } from "../actions/approvals.action";
import { getOrm } from "../../../database/orm";

let w: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("desk");
});

const failed = (tenantId: string, refundId: string) =>
  ({
    kind: "failed",
    tenantId,
    refundId,
    orderId: "ord_x",
    payerUserId: "usr_x",
    destination: "card",
    amount: { amountMinor: 1000, currency: "AED" },
    occurredAt: new Date().toISOString(),
  }) as never;

describe("approval row writes are serialised", () => {
  it("a staff decision that wins the row lock is not reopened by a delivery that read it pending", async () => {
    const tenantId = w.owner.tenantID!;
    const refundId = `ref_${idem()}`;
    const id = `refund:${refundId}`;
    const m = failed(tenantId, refundId);
    await onRefundChanged(m);
    const orm = await getOrm();
    let delivery!: Promise<void>;
    await withTenant(orm, { tenantID: tenantId }, async (em) => {
      await lockApproval(em, id); // "staff" hold the row ...
      delivery = onRefundChanged(m); // ... a redelivery arrives and must wait for them
      await new Promise((r) => setTimeout(r, 300));
      const r = await em.findOneOrFail(ApprovalRow, { id });
      r.status = "closed";
      await em.flush();
    });
    await delivery;
    const row = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.findOne(ApprovalRow, { id }),
    );
    expect(row?.status).toBe("closed");
  });
});
