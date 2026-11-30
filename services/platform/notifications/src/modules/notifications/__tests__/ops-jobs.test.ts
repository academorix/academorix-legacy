import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { notifications } from "~encore/clients";

import {
  BackgroundJobRow,
  DeliveryRow,
  NotificationRow,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { scrubOpsError } from "../actions/ops-health.action";

/* ACA-505 Technical ops: the cross-academy jobs / dead-letter view and the operator retry. */

describe("scrubOpsError", () => {
  it("drops emails, phone numbers and person ids, keeps the cause, caps the length", () => {
    expect(scrubOpsError("Twilio 21211: The 'To' number +971 50 123 4567 is not valid")).toBe(
      "Twilio 21211: The 'To' number [redacted] is not valid",
    );
    expect(scrubOpsError("550 mailbox reem@example.com unavailable for usr_abc123")).toBe(
      "550 mailbox [redacted] unavailable for [redacted]",
    );
    expect(scrubOpsError(null)).toBeNull();
    expect(scrubOpsError("x".repeat(500))).toHaveLength(120);
  });
});

describe("ops jobs view + dead-letter retry", () => {
  const tenantId = newPublicId("tenant");
  const user = newPublicId("user");

  async function seed(status: string, nextRetryAt: Date | null) {
    const nid = newPublicId("notification");
    const did = newPublicId("delivery");
    const now = new Date();
    await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
      em.create(NotificationRow, {
        id: nid as never,
        tenantId: tenantId as never,
        recipientUserId: user as never,
        category: "schedule",
        kind: "session.reminder",
        title: "Training for Layla at 6",
        body: "Bring water",
        athleteId: null,
        data: {},
        deepLink: null,
        actions: [],
        mandatory: false,
        inInbox: true,
        dedupeKey: `ops:${nid}`,
        createdAt: now,
      });
      await em.flush();
      em.create(DeliveryRow, {
        id: did as never,
        tenantId: tenantId as never,
        notificationId: nid as never,
        recipientUserId: user as never,
        channel: "sms",
        mode: "instant",
        status,
        attempts: Array.from({ length: 5 }, () => ({ at: now.toISOString(), status: "failed" })),
        providerRef: null,
        sendAt: now,
        nextRetryAt,
        lastError: "Twilio 21211: number +971501234567 is not valid",
        createdAt: now,
        updatedAt: now,
      });
      await em.flush();
    });
    return did;
  }

  it("lists exhausted deliveries and recent jobs with no recipient, title or label", async () => {
    const dead = await seed("failed", null);
    const retrying = await seed("failed", new Date(Date.now() + 60_000));
    const jobId = newPublicId("backgroundJob");
    const old = new Date(Date.now() - 20 * 60_000);
    await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
      em.create(BackgroundJobRow, {
        id: jobId as never,
        tenantId: tenantId as never,
        userId: user as never,
        kind: "athlete_import",
        label: "Import for Layla Hassan",
        status: "running",
        done: 3,
        total: 10,
        step: null,
        link: null,
        error: null,
        startedAt: old,
        updatedAt: old,
        finishedAt: null,
      });
      await em.flush();
    });

    const v = await notifications.opsJobsView();
    const row = v.deadLetters.find((d) => d.id === dead);
    expect(row).toMatchObject({
      tenantId,
      channel: "sms",
      kind: "session.reminder",
      category: "schedule",
      attempts: 5,
      error: "Twilio 21211: number [redacted] is not valid",
    });
    expect(v.deadLetters.some((d) => d.id === retrying)).toBe(false); // still in its retry cycle
    expect(v.jobs.find((j) => j.id === jobId)).toMatchObject({
      kind: "athlete_import",
      status: "failed", // silent for 20 minutes
    });
    const text = JSON.stringify(v);
    expect(text).not.toContain("Layla");
    expect(text).not.toContain(user);
  });

  it("retries a failed delivery; anything else is refused", async () => {
    const dead = await seed("failed", null);
    const r = await notifications.opsRetryDeadLetter({ id: dead });
    expect(r.tenantId).toBe(tenantId);
    expect(typeof r.status).toBe("string");

    const stillRetrying = await seed("failed", new Date(Date.now() + 60_000));
    await expect(notifications.opsRetryDeadLetter({ id: stillRetrying })).rejects.toMatchObject({
      code: "failed_precondition",
    });

    const sent = await seed("sent", null);
    await expect(notifications.opsRetryDeadLetter({ id: sent })).rejects.toMatchObject({
      code: "failed_precondition",
    });
    await expect(notifications.opsRetryDeadLetter({ id: "dlv_nope" })).rejects.toMatchObject({
      code: "not_found",
    });
  });
});
