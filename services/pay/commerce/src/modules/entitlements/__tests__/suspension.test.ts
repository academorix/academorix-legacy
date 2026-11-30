import { randomUUID } from "node:crypto";

import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";

import { MembershipRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { makeWorld, type World } from "../../../__tests__/test-world";
import { recentSuspensions } from "../listeners/consumption.listener";
import { announceSuspensions } from "../services/suspension.service";

/*
 * Notification gaps audit, item 9 (producer side): the payer of a membership dunning suspended is
 * told once — the notice is an outbox event staged in a write op keyed by membership + invoice —
 * with the number of booked sessions that were cancelled, and only for that academy's own
 * memberships.
 */

const day = new Date().toISOString().slice(0, 10);

describe("suspension notices", () => {
  let A: World;
  let B: World;

  const sql = async <R = Record<string, unknown>>(w: World, q: string, params: unknown[] = []) =>
    withTenant(await getOrm(), w.owner, (em) => em.execute<R[]>(q, params));

  /** A membership paused by dunning (`pausedAt` null) or by the family, with an invoice of it. */
  const suspended = async (
    w: World,
    opts: { pausedAt?: Date | null; stepDaysAgo?: number | null } = {},
  ) => {
    const membershipId = newPublicId("membership");
    const invoiceId = newPublicId("invoice");
    const payerUserId = newPublicId("user");
    const athleteId = newPublicId("athlete");
    await withTenant(await getOrm(), w.owner, async (em) => {
      em.create(MembershipRow, {
        id: membershipId,
        tenantId: w.tenantId,
        scopeId: w.dubai.id,
        scopePath: w.dubai.path,
        athleteId,
        payerUserId,
        planName: "Monthly",
        priceMinor: 45_000,
        currency: "AED",
        cadence: "monthly",
        status: "paused",
        currentPeriodStart: day,
        currentPeriodEnd: day,
        nextBillOn: null,
        siblingDiscountBps: 0,
        planId: null,
        cancelAtPeriodEnd: false,
        pausedAt: opts.pausedAt ?? null,
        pendingPlanId: null,
        sourceKey: `susp-${randomUUID()}`,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as never);
      await em.flush();
    });
    await sql(
      w,
      `INSERT INTO invoices (id, tenant_id, scope_id, scope_path, number, payer_user_id, athlete_id,
                             membership_id, status, currency, lines, subtotal_minor, discount_minor,
                             tax_minor, total_minor, rate_bps, issued_on, due_on, created_at, updated_at)
       VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?::ltree, ?, ?, ?, ?,
               'overdue', 'AED', '[]'::jsonb, 45000, 0, 0, 45000, 0, current_date, current_date,
               now(), now())`,
      [
        fromPublicId("invoice", invoiceId),
        fromPublicId("scope", w.dubai.id),
        w.dubai.path,
        `SUSP-${randomUUID().slice(0, 8)}`,
        fromPublicId("user", payerUserId),
        fromPublicId("athlete", athleteId),
        fromPublicId("membership", membershipId),
      ],
    );
    if (opts.stepDaysAgo !== null)
      await sql(
        w,
        `INSERT INTO dunning_steps (tenant_id, invoice_id, action, day_offset, taken_on)
         VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, 'suspend', 14,
                 current_date - ?::int)`,
        [fromPublicId("invoice", invoiceId), opts.stepDaysAgo ?? 0],
      );
    return { membershipId, invoiceId, payerUserId, athleteId };
  };

  const found = async (w: World) =>
    withTenant(await getOrm(), w.owner, (em) => recentSuspensions(em, day));

  const staged = async (w: World, membershipId: string) =>
    (
      await sql<{ message: { bookingsCancelled: number; payerUserId: string; tenantId: string } }>(
        w,
        `SELECT payload AS message FROM event_outbox
          WHERE topic = 'membership-suspended' AND payload->>'membershipId' = ?`,
        [membershipId],
      )
    ).map((r) => r.message);

  beforeAll(async () => {
    A = await makeWorld("susp-a");
    B = await makeWorld("susp-b");
  });

  it("finds a dunning suspension with its payer, athlete and invoice; not a family pause or an old step", async () => {
    const dunning = await suspended(A);
    const familyPause = await suspended(A, { pausedAt: new Date() });
    const old = await suspended(A, { stepDaysAgo: 10 });
    const noStep = await suspended(A, { stepDaysAgo: null });
    const ids = (await found(A)).map((s) => s.membershipId);
    expect(ids).toContain(dunning.membershipId);
    expect(ids).not.toContain(familyPause.membershipId);
    expect(ids).not.toContain(old.membershipId);
    expect(ids).not.toContain(noStep.membershipId);
    expect((await found(A)).find((s) => s.membershipId === dunning.membershipId)).toEqual({
      membershipId: dunning.membershipId,
      athleteId: dunning.athleteId,
      payerUserId: dunning.payerUserId,
      invoiceId: toPublicId("invoice", fromPublicId("invoice", dunning.invoiceId)),
    });
  });

  it("another academy's memberships are never found", async () => {
    const mine = await suspended(A);
    expect((await found(B)).map((s) => s.membershipId)).not.toContain(mine.membershipId);
  });

  it("stages one notice per suspension with the cancelled count, and a rerun stages nothing", async () => {
    const s = await suspended(A);
    const list = (await found(A)).filter((x) => x.membershipId === s.membershipId);
    await announceSuspensions(A.tenantId, list, new Map([[s.membershipId, 3]]));
    // The next day's run sees the same suspension, with no sessions left to cancel.
    await announceSuspensions(A.tenantId, list, new Map());
    const rows = await staged(A, s.membershipId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      bookingsCancelled: 3,
      payerUserId: s.payerUserId,
      tenantId: A.tenantId,
    });
  });

  it("a suspension with no booked sessions is still announced, with a count of zero", async () => {
    const s = await suspended(A);
    const list = (await found(A)).filter((x) => x.membershipId === s.membershipId);
    await announceSuspensions(A.tenantId, list, new Map());
    expect((await staged(A, s.membershipId))[0]).toMatchObject({ bookingsCancelled: 0 });
  });

  it("one invoice covering several memberships stages one notice, with the count and the total", async () => {
    const payerUserId = newPublicId("user");
    const invoiceId = newPublicId("invoice");
    const memberships = [newPublicId("membership"), newPublicId("membership")];
    const list = memberships.map((membershipId) => ({
      membershipId,
      athleteId: newPublicId("athlete"),
      payerUserId,
      invoiceId,
    }));
    const counts = new Map([
      [memberships[0]!, 2],
      [memberships[1]!, 1],
    ]);
    await announceSuspensions(A.tenantId, list, counts);
    await announceSuspensions(A.tenantId, list, new Map()); // next day's run
    const rows = (
      await sql<{ message: { bookingsCancelled: number; membershipCount: number } }>(
        A,
        `SELECT payload AS message FROM event_outbox
          WHERE topic = 'membership-suspended' AND payload->>'invoiceId' = ?`,
        [invoiceId],
      )
    ).map((r) => r.message);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ bookingsCancelled: 3, membershipCount: 2 });
  });

  it("a notice is staged in its own academy only", async () => {
    const s = await suspended(A);
    await announceSuspensions(A.tenantId, await found(A), new Map());
    expect(await staged(B, s.membershipId)).toHaveLength(0);
  });
});
