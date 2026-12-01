import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { support } from "~encore/clients";

import { idem } from "#lib/testing";
import { SupportGrantRow, SupportTicketRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { supportWorld, type SupportWorld } from "../contracts/testing/test-world";

/*
 * Tenant isolation (service checklist): academy B gets not_found / zero rows for academy A's
 * Support Grants and tickets; RLS is fail-closed.
 */
describe("support isolation", () => {
  let A: SupportWorld;
  let B: SupportWorld;
  let grantA: string;

  beforeAll(async () => {
    A = await supportWorld("supa");
    B = await supportWorld("supb");
    const g = await support.createGrant(
      { idempotencyKey: idem(), scope: "academy", hours: 4, reason: "Invoices look wrong" },
      { authData: A.owner },
    );
    grantA = g.id;
    await support.createTicket(
      {
        idempotencyKey: idem(),
        surface: "console",
        route: "/billing",
        category: "billing",
        message: "An invoice shows the wrong total",
        appVersion: "1.0.0",
        locale: "en",
      },
      { authData: A.owner },
    );
  });

  it("list: B's owner sees none of A's grants", async () => {
    const r = await support.listGrants({ authData: B.owner });
    expect(r.grants.map((g) => g.id)).not.toContain(grantA);
  });

  it("get / update / revoke: B is not_found on A's grant", async () => {
    await expect(
      support.grantActivity({ id: grantA }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      support.revokeGrant({ id: grantA, idempotencyKey: idem() }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("direct query: withTenant(A) sees A's grant and ticket, withTenant(B) sees none", async () => {
    const orm = await getOrm();
    const inA = await withTenant(orm, A.owner, (em) => em.find(SupportGrantRow, {}));
    expect(inA.map((g) => g.id as string)).toContain(grantA);
    expect(await withTenant(orm, B.owner, (em) => em.find(SupportGrantRow, {}))).toHaveLength(0);
    expect(await withTenant(orm, A.owner, (em) => em.count(SupportTicketRow, {}))).toBe(1);
    expect(await withTenant(orm, B.owner, (em) => em.count(SupportTicketRow, {}))).toBe(0);
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const orm = await getOrm();
    for (const table of [
      "support_grants",
      "support_tickets",
      "support_ticket_messages",
      // ACA-949: the API key request log and file requests inside a case
      "api_key_requests",
      "support_file_requests",
      // ACA-2607: requests for an app, with or without an academy
      "app_requests",
    ]) {
      const n = await withGlobal(orm, (em) =>
        em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM ${table}`),
      );
      expect(Number(n[0]!.n)).toBe(0);
    }
  });

  it("an ORM query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(SupportGrantRow, {})).rejects.toThrow(/tenant/);
  });

  it("tenant B cannot insert a grant for tenant A (RLS WITH CHECK)", async () => {
    const orm = await getOrm();
    await expect(
      withTenant(orm, B.owner, (em) =>
        em.execute(
          `INSERT INTO support_grants (id, tenant_id, grantor_user_id, grantor_name, impersonated_user_id,
             impersonated_name, root_path, reason, special, hours, status, created_at, expires_at)
           VALUES (?, ?, ?, 'x', ?, 'x', 'x', 'stolen access', false, 1, 'active', now(), now())`,
          [
            fromPublicId("supportGrant", newPublicId("supportGrant")),
            fromPublicId("tenant", A.tenantId),
            fromPublicId("user", B.owner.userID),
            fromPublicId("user", B.owner.userID),
          ],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });
});
