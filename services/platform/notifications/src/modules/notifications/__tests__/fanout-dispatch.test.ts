import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { tenancy } from "~encore/clients";

import { testSlug } from "#lib/testing";
import type * as Channels from "../services/channels.service";
import { dispatchDue } from "../services/core.service";
import { deliverIntents } from "../services/fanout.service";
import { getOrm } from "../../../database/orm";

/*
 * The fan-out's dispatch on today's sending claim (option b replayed onto train/batch-6b): a group
 * of notifications is one claim, a producer's retry sends what its duplicates still have due (and
 * nothing twice), and an empty group never turns into the cron's unscoped run. Push only, the
 * test provider: no real send. `probe` counts pushes handed to the provider, one per recipient,
 * whether one at a time (`sendPush`) or a group's together (`sendPushBatch`, ACA-2249 w2).
 */

const probe: { calls: number } = { calls: 0 };
vi.mock("../services/channels.service", async (orig) => {
  const m = await orig<typeof Channels>();
  return {
    ...m,
    sendPush: vi.fn(async (...args: Parameters<typeof m.sendPush>) => {
      probe.calls++;
      return m.sendPush(...args);
    }),
    // A group's pushes go to the provider together (ACA-2249, w2): one push per recipient each.
    sendPushBatch: vi.fn(async (...args: Parameters<typeof m.sendPushBatch>) => {
      probe.calls += args[0].length;
      return m.sendPushBatch(...args);
    }),
  };
});

let tenantId = "";
const NOW = new Date("2026-11-26T10:00:00.000Z");

async function sql<T = unknown>(text: string, params: unknown[] = []) {
  return withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute(text, params),
  ) as Promise<T[]>;
}

/** A recipient with one live push device, so the plan has a push to send now. */
async function withDevice(): Promise<string> {
  const user = newPublicId("user");
  await sql(
    `INSERT INTO push_devices (id, tenant_id, user_id, platform, token, created_at, revoked_at)
     VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, 'ios', ?, now(), NULL)`,
    [
      fromPublicId("pushDevice", newPublicId("pushDevice")),
      fromPublicId("user", user),
      `ExponentPushToken[${user}]`,
    ],
  );
  return user;
}

const invoice = (user: string, key: string) =>
  ({
    category: "payments",
    kind: "invoice_issued",
    dedupeKey: key,
    recipientUserId: user,
    title: "Invoice issued",
    body: "A fixed body",
    data: {},
    createdAt: NOW.toISOString(),
  }) as never;

async function pushOf(notificationId: string): Promise<{ id: string; status: string }> {
  const rows = await sql<{ id: string; status: string }>(
    `SELECT id::text AS id, status FROM deliveries WHERE notification_id = ?::uuid AND channel = 'push'`,
    [fromPublicId("notification", notificationId)],
  );
  return rows[0]!;
}

beforeAll(async () => {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: "fan-out dispatch group",
    slug: testSlug("fodisp"),
    name: "fan-out dispatch academy",
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  tenantId = t.tenantId;
}, 120_000);

afterAll(() => {
  probe.calls = 0;
});

describe("the fan-out's dispatch on the sending claim", () => {
  it("every recipient of a request gets its push once, none left queued or sending", async () => {
    const users = await Promise.all(Array.from({ length: 12 }, () => withDevice()));
    probe.calls = 0;
    const results = await deliverIntents(
      tenantId,
      users.map((u, i) => invoice(u, `group:${i}`)),
      NOW,
    );
    expect(results.every((r) => r && !r.duplicate && r.notificationId)).toBe(true);
    expect(probe.calls).toBe(users.length);
    for (const r of results) {
      const push = await pushOf(r.notificationId!);
      expect(["queued", "sending"]).not.toContain(push.status);
    }
  }, 120_000);

  it("a producer's retry dispatches the duplicate's deliveries still due, and nothing twice", async () => {
    const user = await withDevice();
    const intent = invoice(user, "retry:invoice-1");
    probe.calls = 0;
    const [first] = await deliverIntents(tenantId, [intent], NOW);
    expect(first!.duplicate).toBe(false);
    expect(probe.calls).toBe(1);
    // The earlier call stopped before its push was dispatched: the row is still queued.
    const push = await pushOf(first!.notificationId!);
    await sql(
      `UPDATE deliveries SET status = 'queued', attempts = '[]'::jsonb WHERE id = ?::uuid`,
      [push.id],
    );
    // The producer retries the same intent: a duplicate, and its queued push goes out now.
    const [again] = await deliverIntents(tenantId, [intent], NOW);
    expect(again!.duplicate).toBe(true);
    expect(probe.calls).toBe(2);
    expect(["queued", "sending"]).not.toContain((await pushOf(first!.notificationId!)).status);
    // A third retry finds nothing due: no second send of a row already sent.
    await deliverIntents(tenantId, [intent], NOW);
    expect(probe.calls).toBe(2);
  }, 120_000);

  it("an empty group sends nothing, even with a delivery due in the academy", async () => {
    const user = await withDevice();
    const [r] = await deliverIntents(tenantId, [invoice(user, "empty:1")], NOW);
    const push = await pushOf(r!.notificationId!);
    await sql(
      `UPDATE deliveries SET status = 'queued', attempts = '[]'::jsonb WHERE id = ?::uuid`,
      [push.id],
    );
    probe.calls = 0;
    expect(await dispatchDue(tenantId, { notificationIds: [], now: NOW })).toBe(0);
    expect(probe.calls).toBe(0);
    expect((await pushOf(r!.notificationId!)).status).toBe("queued");
  }, 120_000);
});
