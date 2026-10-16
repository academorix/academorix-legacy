import { newPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";
import { notifications } from "~encore/clients";

import { makeWorld, type World } from "../../money/commerce/test-world";
import { idem } from "../../lib/testing";
import { NotificationRow } from "./entities";
import { getOrm } from "./orm";
import { engine as workflowEngine, whatsappDelivery } from "./workflows";

describe("notifications isolation", () => {
  let A: World;
  let B: World;
  let noteA: string;

  beforeAll(async () => {
    A = await makeWorld("na");
    B = await makeWorld("nb");
    await notifications.emitIntents(
      {
        intents: [
          {
            category: "announcements",
            kind: "announcement",
            dedupeKey: "iso-1",
            recipientUserId: A.family.userID,
            title: "A only",
            body: "For A",
            data: { announcementId: "ann_x" },
          },
        ],
      },
      { authData: A.owner },
    );
    noteA = (await notifications.notifications({}, { authData: A.family })).items[0]!.id;
  });

  it("list: the same user id in tenant B sees none of A's notifications", async () => {
    const sameUserInB = { ...A.family, tenantID: B.tenantId };
    expect((await notifications.notifications({}, { authData: sameUserInB })).items).toEqual([]);
  });

  it("get / update: B acting on A's notification is not_found", async () => {
    await expect(
      notifications.actOnNotification(
        { idempotencyKey: idem(), id: noteA, action: "acknowledge" },
        { authData: B.family },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("delete (archive): B archiving A's notification changes nothing", async () => {
    const r = await notifications.markNotifications(
      { idempotencyKey: idem(), ids: [noteA], action: "archive" },
      { authData: B.family },
    );
    expect(r.updated).toBe(0);
  });

  it("delivery log: B's staff see none of A's deliveries", async () => {
    expect((await notifications.adminDeliveryLog({}, { authData: B.owner })).items).toEqual([]);
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const orm = await getOrm();
    const n = await withGlobal(orm, (em) =>
      em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM notifications`),
    );
    expect(n[0]!.n).toBe("0");
    expect(await withTenant(orm, A.owner, (em) => em.count(NotificationRow, {}))).toBeGreaterThan(
      0,
    );
  });

  it("email suppressions + WhatsApp contacts + SMS opt-outs: B and an unscoped query see none of A's rows", async () => {
    const orm = await getOrm();
    await withTenant(orm, A.owner, async (em) => {
      await em.execute(
        `INSERT INTO email_suppressions (tenant_id, to_hash, reason, at)
         VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, 'iso-hash', 'hard_bounce', now())`,
      );
      await em.execute(
        `INSERT INTO whatsapp_contacts (tenant_id, to_hash, last_outbound_at)
         VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, 'iso-hash', now())`,
      );
      await em.execute(
        `INSERT INTO sms_opt_outs (tenant_id, to_hash, opted_out_at)
         VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, 'iso-hash', now())`,
      );
    });
    const count = (em: EntityManager) =>
      em.execute<{ n: string }[]>(
        `SELECT ((SELECT COUNT(*) FROM email_suppressions) + (SELECT COUNT(*) FROM whatsapp_contacts) + (SELECT COUNT(*) FROM sms_opt_outs))::text AS n`,
      );
    expect((await withTenant(orm, B.owner, count))[0]!.n).toBe("0");
    expect((await withGlobal(orm, count))[0]!.n).toBe("0");
    expect((await withTenant(orm, A.owner, count))[0]!.n).toBe("3");
  });

  it("an ORM query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(NotificationRow, {})).rejects.toThrow(/tenant/);
  });

  // --- template overrides isolation -----------------------------------------------------------

  it("template overrides: B sees none of A's overrides", async () => {
    await withTenant(await getOrm(), A.owner, async (em) => {
      await em.execute(
        `INSERT INTO template_overrides (id, tenant_id, template_key, locale, published_version, created_at, updated_at)
         VALUES (gen_random_uuid(), NULLIF(current_setting('app.tenant_id', true), '')::uuid, 'payments.payment_due', 'en', NULL, now(), now())`,
      );
    });
    const orm = await getOrm();
    const rowsB = await withTenant(orm, B.owner, (em) =>
      em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM template_overrides`),
    );
    expect(rowsB[0]!.n).toBe("0");
    const rowsA = await withTenant(orm, A.owner, (em) =>
      em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM template_overrides`),
    );
    expect(Number(rowsA[0]!.n)).toBeGreaterThanOrEqual(1);
  });

  it("template overrides: unscoped query sees zero rows", async () => {
    const orm = await getOrm();
    const n = await withGlobal(orm, (em) =>
      em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM template_overrides`),
    );
    expect(n[0]!.n).toBe("0");
  });

  // --- background processes (durable workflow runs, backlog 14.15) -----------------------------

  it("background processes: B can't list, open, retry or cancel A's run; families can't at all", async () => {
    const { runId } = await workflowEngine.start(whatsappDelivery, {
      tenantId: A.tenantId,
      actor: { userId: null, name: "Notifications" },
      input: { deliveryId: newPublicId("delivery"), notificationId: newPublicId("notification") },
    });
    const listA = await notifications.workflowRuns({}, { authData: A.owner });
    expect(listA.items.map((r) => r.id)).toContain(runId);
    expect(listA.workflows.map((w) => w.name)).toContain("whatsapp-delivery");
    const listB = await notifications.workflowRuns({}, { authData: B.owner });
    expect(listB.items.map((r) => r.id)).not.toContain(runId);
    await expect(
      notifications.workflowRun({ id: runId }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      notifications.retryWorkflow({ id: runId, idempotencyKey: idem() }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      notifications.cancelWorkflow({ id: runId, idempotencyKey: idem() }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(notifications.workflowRuns({}, { authData: A.family })).rejects.toMatchObject({
      code: "permission_denied",
    });
    // A's run is untouched by all of that, and its owner can still cancel it.
    const detail = await notifications.workflowRun({ id: runId }, { authData: A.owner });
    expect(detail.run.state).toBe("waiting");
    expect(detail.canCancel).toBe(true);
    const cancelled = await notifications.cancelWorkflow(
      { id: runId, idempotencyKey: idem() },
      { authData: A.owner },
    );
    expect(cancelled.run.state).toBe("cancelled");
  });

  it("background processes: workflow tables answer zero rows outside withTenant", async () => {
    const orm = await getOrm();
    for (const t of ["workflow_runs", "workflow_steps", "workflow_outbox"]) {
      const n = await withGlobal(orm, (em) =>
        em.execute<{ n: number }[]>(`SELECT COUNT(*)::int AS n FROM ${t}`),
      );
      expect(n[0]!.n, t).toBe(0);
    }
  });
});
