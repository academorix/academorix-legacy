import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { postgresStore } from "@academorix/workflows";
import type { EntityManager } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, accounts as identity, notifications } from "~encore/clients";

import { makeWorld, type World } from "../../../../../../academorix/money/commerce/src/__tests__/test-world";
import { authAs, idem, testSlug } from "#lib/testing";
import { NotificationRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { DELIVERY_WAIT, fallbackRunId } from "../services/workflows.service";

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

  it("email suppressions, WhatsApp and SMS contacts, contact links, erasure marks: B and an unscoped query see none of A's rows", async () => {
    const orm = await getOrm();
    const member = fromPublicId("user", A.family.userID);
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
        `INSERT INTO sms_contacts (tenant_id, to_hash, opted_out_at)
         VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, 'iso-hash', now())`,
      );
      await em.execute(
        `INSERT INTO contact_members (tenant_id, channel, to_hash, user_id)
         VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, 'sms', 'iso-hash', ?::uuid)`,
        [member],
      );
      await em.execute(
        `INSERT INTO erased_members (tenant_id, user_id, erased_at)
         VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?::uuid, now())`,
        [fromPublicId("user", newPublicId("user"))],
      );
    });
    const count = (em: EntityManager) =>
      em.execute<{ n: string }[]>(
        `SELECT ((SELECT COUNT(*) FROM email_suppressions) + (SELECT COUNT(*) FROM whatsapp_contacts)
                 + (SELECT COUNT(*) FROM sms_contacts) + (SELECT COUNT(*) FROM contact_members)
                 + (SELECT COUNT(*) FROM erased_members))::text AS n`,
      );
    expect((await withTenant(orm, B.owner, count))[0]!.n).toBe("0");
    expect((await withGlobal(orm, count))[0]!.n).toBe("0");
    expect((await withTenant(orm, A.owner, count))[0]!.n).toBe("5");
  });

  it("email suppressions, contacts, contact links, erasure marks: B can't update or delete A's rows", async () => {
    const orm = await getOrm();
    // ACA-2211: writes, not only reads. B's context updating or deleting by A's hash touches nothing.
    const touched = await withTenant(orm, B.owner, async (em) => {
      const rows: unknown[] = [];
      for (const sql of [
        `UPDATE email_suppressions SET reason = 'complaint' WHERE to_hash = 'iso-hash' RETURNING 1`,
        `UPDATE whatsapp_contacts SET opted_out_at = now() WHERE to_hash = 'iso-hash' RETURNING 1`,
        `UPDATE sms_contacts SET opted_out_at = NULL WHERE to_hash = 'iso-hash' RETURNING 1`,
        `UPDATE contact_members SET last_at = now() WHERE to_hash = 'iso-hash' RETURNING 1`,
        `UPDATE erased_members SET erased_at = now() RETURNING 1`,
        `DELETE FROM email_suppressions WHERE to_hash = 'iso-hash' RETURNING 1`,
        `DELETE FROM whatsapp_contacts WHERE to_hash = 'iso-hash' RETURNING 1`,
        `DELETE FROM sms_contacts WHERE to_hash = 'iso-hash' RETURNING 1`,
        `DELETE FROM contact_members WHERE to_hash = 'iso-hash' RETURNING 1`,
        `DELETE FROM erased_members RETURNING 1`,
      ])
        rows.push(...(await em.execute<unknown[]>(sql)));
      return rows;
    });
    expect(touched).toEqual([]);
    const a = await withTenant(orm, A.owner, (em) =>
      em.execute<
        { reason: string; wa_stop: boolean; sms_stop: boolean; links: number; marks: number }[]
      >(
        `SELECT (SELECT reason FROM email_suppressions WHERE to_hash = 'iso-hash') AS reason,
                (SELECT opted_out_at IS NOT NULL FROM whatsapp_contacts WHERE to_hash = 'iso-hash') AS wa_stop,
                (SELECT opted_out_at IS NOT NULL FROM sms_contacts WHERE to_hash = 'iso-hash') AS sms_stop,
                (SELECT count(*)::int FROM contact_members WHERE to_hash = 'iso-hash') AS links,
                (SELECT count(*)::int FROM erased_members) AS marks`,
      ),
    );
    expect(a[0]).toEqual({
      reason: "hard_bounce",
      wa_stop: false,
      sms_stop: true,
      links: 1,
      marks: 1,
    });
    // A row naming A's academy can't be written from B's context.
    await expect(
      withTenant(orm, B.owner, (em) =>
        em.execute(
          `INSERT INTO sms_contacts (tenant_id, to_hash, opted_out_at) VALUES (?::uuid, 'forged', NULL)`,
          [fromPublicId("tenant", A.tenantId)],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("an ORM query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(NotificationRow, {})).rejects.toThrow(/tenant/);
  });

  it("announcement_reads: B can't mark, count or see A's receipts", async () => {
    await identity.addMembership({
      userId: A.family.userID,
      tenantId: A.tenantId,
      personas: ["family"],
      requireVerified: false,
    });
    await iam.createGrant(
      {
        idempotencyKey: idem(),
        subjectUserId: A.family.userID,
        role: "guardian",
        scopeId: A.rootScopeId,
      },
      { authData: A.owner },
    );
    const sent = await notifications.sendAnnouncement(
      {
        idempotencyKey: idem(),
        audience: { scopeIds: [], teamIds: [], personas: ["guardian"] },
        channels: ["in_app"],
        title: "Reads isolation",
        body: "Only A",
        translations: {},
        sendAt: null,
      },
      { authData: A.owner },
    );
    const mark = await notifications.markAnnouncementRead(
      { announcementId: sent.announcementId },
      { authData: A.family },
    );
    expect(mark.recorded).toBe(true);

    // Tenant B (even its owner, who may send) can't see that A's announcement exists.
    for (const authData of [B.family, B.owner])
      await expect(
        notifications.markAnnouncementRead({ announcementId: sent.announcementId }, { authData }),
      ).rejects.toMatchObject({ code: "not_found" });

    const since = new Date(Date.now() - 86_400_000).toISOString();
    const a = await notifications.engagementForReports({ tenantId: A.tenantId, since });
    expect(a.announcements.reduce((n, x) => n + x.readers, 0)).toBeGreaterThan(0);
    const b = await notifications.engagementForReports({ tenantId: B.tenantId, since });
    expect(b.announcements).toEqual([]);

    const orm = await getOrm();
    const count = (em: EntityManager) =>
      em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM announcement_reads`);
    expect((await withTenant(orm, B.owner, count))[0]!.n).toBe("0");
    expect((await withGlobal(orm, count))[0]!.n).toBe("0");
    expect((await withTenant(orm, A.owner, count))[0]!.n).toBe("1");
  });
});

/*
 * Workflow runs (BL 14.15, migration 12): `workflow_runs`, `workflow_steps` and
 * `workflow_outbox` are tenant-owned with system rows behind their own policy. Each academy gets
 * a `message-fallback` run parked on its WhatsApp receipt (a run, its step and an outbox row,
 * written through the library's own store; no queue row, so no tick moves it). Tenant B can't
 * list, read, cancel, update or delete A's; a member's `system` flag is not_found; an unwrapped
 * query sees nothing.
 */
describe("notifications isolation — workflow runs", () => {
  let A: World;
  let B: World;
  let runA: string;
  let runB: string;

  async function parkedRun(w: World): Promise<string> {
    const runId = fallbackRunId(`dlv_iso${testSlug("d")}`);
    const at = new Date();
    await postgresStore(await getOrm()).inTenant(w.tenantId, async (tx) => {
      await tx.insertRun({
        id: runId,
        workflow: "message-fallback",
        tenantId: w.tenantId,
        parentRunId: null,
        actor: "system",
        state: "waiting",
        input: { deliveryId: runId.slice("msg-fallback:".length) },
        result: null,
        error: null,
        createdAt: at,
        updatedAt: at,
      });
      await tx.upsertStep({
        runId,
        tenantId: w.tenantId,
        step: DELIVERY_WAIT,
        idx: 0,
        state: "waiting",
        attempt: 1,
        output: null,
        compensateInput: null,
        error: null,
        updatedAt: at,
      });
      await tx.insertOutbox({
        id: newPublicId("event"),
        runId,
        tenantId: w.tenantId,
        topic: "iso.check",
        payload: { runId },
        createdAt: at,
        publishedAt: null,
      });
    });
    return runId;
  }

  beforeAll(async () => {
    A = await makeWorld("wfa");
    B = await makeWorld("wfb");
    runA = await parkedRun(A);
    runB = await parkedRun(B);
  });

  it("each academy's owner reads its own run and step", async () => {
    const d = await notifications.workflowRun({ id: runA }, { authData: A.owner });
    expect(d.run).toMatchObject({
      id: runA,
      service: "notifications",
      workflow: "message-fallback",
      state: "waiting",
      system: false,
    });
    expect(d.steps.map((s) => [s.step, s.state])).toEqual([[DELIVERY_WAIT, "waiting"]]);
    const mine = await notifications.workflowRuns({ view: "recent" }, { authData: B.owner });
    expect(mine.items.map((r) => r.id)).toContain(runB);
  });

  it("list: B's runs view holds none of A's runs", async () => {
    for (const view of ["recent", "stuck"] as const) {
      const r = await notifications.workflowRuns({ view }, { authData: B.owner });
      expect(r.items.map((x) => x.id)).not.toContain(runA);
    }
  });

  it("get: B reading A's run is not_found", async () => {
    await expect(
      notifications.workflowRun({ id: runA }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("cancel: B cancelling A's open run is not_found and A's run keeps waiting", async () => {
    await expect(
      notifications.cancelWorkflowRun({ idempotencyKey: idem(), id: runA }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    const d = await notifications.workflowRun({ id: runA }, { authData: A.owner });
    expect(d.run.state).toBe("waiting");
  });

  it("update / delete: B's database context changes none of A's run, step or event", async () => {
    const orm = await getOrm();
    const touched = await withTenant(orm, B.owner, async (em) => [
      ...(await em.execute<{ id: string }[]>(
        "UPDATE workflow_runs SET state = 'cancelled' WHERE id = ? RETURNING id",
        [runA],
      )),
      ...(await em.execute<{ id: string }[]>(
        "DELETE FROM workflow_steps WHERE run_id = ? RETURNING run_id AS id",
        [runA],
      )),
      ...(await em.execute<{ id: string }[]>(
        "DELETE FROM workflow_outbox WHERE run_id = ? RETURNING id",
        [runA],
      )),
    ]);
    expect(touched).toEqual([]);
    const counts = await withTenant(orm, A.owner, (em) =>
      em.execute<{ runs: number; steps: number; events: number }[]>(
        `SELECT (SELECT count(*)::int FROM workflow_runs WHERE id = ? AND state = 'waiting') AS runs,
                (SELECT count(*)::int FROM workflow_steps WHERE run_id = ?) AS steps,
                (SELECT count(*)::int FROM workflow_outbox WHERE run_id = ?) AS events`,
        [runA, runA, runA],
      ),
    );
    expect(counts[0]).toEqual({ runs: 1, steps: 1, events: 1 });
  });

  it("a row naming another tenant can't be written from B's context", async () => {
    const orm = await getOrm();
    await expect(
      withTenant(orm, B.owner, (em) =>
        em.execute(
          `INSERT INTO workflow_steps (run_id, tenant_id, step, idx, state, updated_at)
           VALUES (?, ?::uuid, 'forged', 9, 'due', now())`,
          [runA, fromPublicId("tenant", A.tenantId)],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("system flag: a member asking for system runs is not_found, as is an operator for A's run", async () => {
    await expect(
      notifications.workflowRuns({ view: "recent", system: true }, { authData: A.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
    const operator = {
      ...authAs({ tenantID: null, operator: true }),
      secondFactor: "totp" as const,
    };
    const sys = await notifications.workflowRuns(
      { view: "recent", system: true },
      { authData: operator },
    );
    expect(sys.items.map((r) => r.id)).not.toContain(runA);
    expect(sys.items.every((r) => r.system)).toBe(true);
    await expect(
      notifications.workflowRun({ id: runA, system: true }, { authData: operator }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("authorisation: a family member can't see or cancel the academy's runs", async () => {
    await expect(notifications.workflowRuns({}, { authData: A.family })).rejects.toMatchObject({
      code: "permission_denied",
    });
    await expect(
      notifications.cancelWorkflowRun({ idempotencyKey: idem(), id: runA }, { authData: A.family }),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("RLS fail-closed: unwrapped queries see zero runs, steps and events", async () => {
    const orm = await getOrm();
    const n = await withGlobal(orm, (em) =>
      em.execute<{ n: string }[]>(
        `SELECT ((SELECT COUNT(*) FROM workflow_runs) + (SELECT COUNT(*) FROM workflow_steps)
                 + (SELECT COUNT(*) FROM workflow_outbox))::text AS n`,
      ),
    );
    expect(n[0]!.n).toBe("0");
  });
});
