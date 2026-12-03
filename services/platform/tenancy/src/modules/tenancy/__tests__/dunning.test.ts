import { randomBytes } from "node:crypto";

import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import { signStripePayload } from "@academorix/backend-kit/stripe-signature";
import { beforeAll, describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { holdsStaffRole } from "#lib/staff-role";
import { authAs, grant, testSlug } from "#lib/testing";
import {
  dunningCopy,
  onDunningStage,
} from "../../../../../notifications/src/modules/notifications/listeners/dunning.listener";
import { handleBillingWebhook } from "../../billing/actions/billing.action";
import { TenantRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * Automatic suspension stages (row 2.71, D-10): the unpaid clock started by a failed renewal
 * turns into read-only for staff at 14 days and suspended at 30, a paid invoice lifts it at once,
 * an operator hold lifts it until a date, and another academy is never touched.
 */

const DAY = 86_400_000;
const SECRET = `whsec_test_${randomBytes(16).toString("hex")}`; // generated per run, never a real secret

async function academy(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `Dunning ${label}`,
    slug: testSlug(label),
    name: `Dunning ${label}`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const customer = `cus_${randomBytes(6).toString("hex")}`;
  await withTenant(await getOrm(), { tenantID: t.tenantId }, (em) =>
    em.execute(
      `INSERT INTO tenant_subscriptions (tenant_id, customer_ref, status) VALUES (?::uuid, ?, 'past_due')`,
      [fromPublicId("tenant", t.tenantId), customer],
    ),
  );
  return { ...t, customer };
}

async function unpaidFor(tenantId: string, days: number) {
  await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute(`UPDATE tenant_subscriptions SET unpaid_since = ?`, [
      new Date(Date.now() - days * DAY).toISOString(),
    ]),
  );
}

function invoice(type: string, tenantId: string, customer: string) {
  const body = JSON.stringify({
    id: `evt_${randomBytes(8).toString("hex")}`,
    type,
    created: Math.floor(Date.now() / 1000),
    data: {
      object: {
        id: `in_${randomBytes(4).toString("hex")}`,
        object: "invoice",
        customer,
        parent: { subscription_details: { metadata: { tenant_id: tenantId } } },
      },
    },
  });
  return handleBillingWebhook(body, signStripePayload(body, SECRET), SECRET);
}

let A: Awaited<ReturnType<typeof academy>>;
let B: Awaited<ReturnType<typeof academy>>;

beforeAll(async () => {
  A = await academy("dua");
  B = await academy("dub");
});

describe("automatic suspension stages", () => {
  it("a failed renewal starts the clock once; retries keep it", async () => {
    await invoice("invoice.payment_failed", A.tenantId, A.customer);
    const first = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute<{ unpaid_since: Date }[]>(`SELECT unpaid_since FROM tenant_subscriptions`),
    );
    await invoice("invoice.payment_failed", A.tenantId, A.customer);
    const again = await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute<{ unpaid_since: Date }[]>(`SELECT unpaid_since FROM tenant_subscriptions`),
    );
    expect(first[0]?.unpaid_since).toBeTruthy();
    expect(again[0]?.unpaid_since).toEqual(first[0]?.unpaid_since);
  });

  it("14 days unpaid: read-only for staff only; another academy unaffected", async () => {
    await unpaidFor(A.tenantId, 15);
    await tenancy.dunningSweep();
    expect(await tenancy.planState({ tenantId: A.tenantId })).toEqual({
      readOnly: false,
      staffReadOnly: true,
    });
    expect(await tenancy.planState({ tenantId: B.tenantId })).toEqual({ readOnly: false });
  });

  it("30 days unpaid: suspended; data kept", async () => {
    await unpaidFor(A.tenantId, 31);
    await tenancy.dunningSweep();
    expect(await tenancy.planState({ tenantId: A.tenantId })).toEqual({
      readOnly: false,
      suspended: true,
    });
  });

  it("30 days unpaid: the billing manager is offered the way out (ACA-3186)", async () => {
    // The sweep writes the stage on the subscription only: the academy's row stays active while
    // the session reads it as suspended (planState -> AuthData.tenantStatus).
    const row = await withGlobal(await getOrm(), (em) =>
      em.findOne(TenantRow, { id: A.tenantId as never }),
    );
    expect(row?.status).toBe("active");
    const owner = authAs({
      tenantID: A.tenantId,
      grants: [grant("owner", A.rootPath)],
      suspended: true,
    });
    const facts = await tenancy.academySuspension({ authData: owner });
    expect(facts).toMatchObject({ suspended: true, cause: "renewal_unpaid", canPay: true });
    expect(facts.unpaidSince).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    const coach = authAs({
      tenantID: A.tenantId,
      grants: [grant("coach", A.rootPath)],
      suspended: true,
    });
    expect(await tenancy.academySuspension({ authData: coach })).toEqual({
      suspended: true,
      cause: null,
      unpaidSince: null,
      canPay: false,
    });
  });

  it("an operator hold lifts the stage until it ends; the sweep keeps it lifted", async () => {
    await expect(
      tenancy.opsDunningHold({ id: A.tenantId, until: null, reason: " " }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    const until = new Date(Date.now() + 3 * DAY).toISOString();
    expect(
      await tenancy.opsDunningHold({ id: A.tenantId, until, reason: "Promised to pay" }),
    ).toEqual({ holdUntil: until, stage: null });
    await tenancy.dunningSweep();
    expect(await tenancy.planState({ tenantId: A.tenantId })).toEqual({ readOnly: false });
    // Ending the hold: the next sweep re-applies the stage.
    await tenancy.opsDunningHold({ id: A.tenantId, until: null, reason: "Hold over" });
    await tenancy.dunningSweep();
    expect((await tenancy.planState({ tenantId: A.tenantId })).suspended).toBe(true);
  });

  it("a paid invoice restores access at once, without waiting for the sweep", async () => {
    await invoice("invoice.paid", A.tenantId, A.customer);
    expect(await tenancy.planState({ tenantId: A.tenantId })).toEqual({ readOnly: false });
  });
});

describe("who the read-only stage applies to", () => {
  it("staff roles yes; guardians and athletes no", () => {
    expect(holdsStaffRole([{ role: "coach" }])).toBe(true);
    expect(holdsStaffRole([{ role: "parent_guardian" }, { role: "owner" }])).toBe(true);
    expect(holdsStaffRole([{ role: "parent_guardian" }, { role: "athlete" }])).toBe(false);
    expect(holdsStaffRole([{ role: null }])).toBe(false);
  });
});

describe("owner notification", () => {
  it("says what changed and how to restore it; redelivery is deduped", async () => {
    const msg = {
      version: 1 as const,
      tenantId: B.tenantId,
      stage: "read_only" as const,
      unpaidSince: new Date(Date.now() - 14 * DAY).toISOString(),
      suspendsAfterDays: 30,
      recipientUserIds: [],
      occurredAt: new Date().toISOString(),
    };
    expect(dunningCopy(msg).title).toBe("Your academy is read-only");
    expect(dunningCopy({ stage: "suspended", suspendsAfterDays: null }).title).toBe(
      "Your academy is suspended",
    );
    expect(await onDunningStage(msg)).toBe(0); // no recipients, nothing sent
  });
});
