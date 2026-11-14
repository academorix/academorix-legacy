import { PLAN_STATUS_FIELD, READ_ONLY_REASON } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { notifications } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { makeWorld, type World } from "../../money/commerce/test-world";
import { authAs, grant, idem } from "../../lib/testing";

/*
 * Owner rule (November 2026): emergency alerts are child safety. While the academy is read-only a
 * guardian or coach on a new phone still registers it for push (`safety-always`, lib/read-only.ts
 * SAFETY_ALWAYS) and can remove it; other notification writes (preferences) stay refused with
 * today's error. Another academy's member never touches this academy's devices.
 */

let W: World;
let B: World;
beforeAll(async () => {
  W = await makeWorld("ropush");
  B = await makeWorld("ropushb");
});

const ro = (a: AuthData) => ({ authData: { ...a, tenantReadOnly: true } });
const fields = (e: unknown) =>
  (e as { details?: { fields?: { field: string; message: string }[] } }).details?.fields ?? [];

describe("read-only academy: a phone still registers for emergency pushes", () => {
  it("register and unregister work; preferences stay refused with the read-only error", async () => {
    const u = authAs({ tenantID: W.tenantId, grants: [grant("guardian", W.rootPath)] });
    const token = "ExponentPushToken[readonlyphone0001]";
    const on = await notifications.registerPushDevice(
      { idempotencyKey: idem(), platform: "ios", token },
      ro(u),
    );
    expect(on.devices).toBe(1);

    // Tenant B (read-only too) can't remove A's device.
    const other = authAs({ tenantID: B.tenantId, grants: [grant("guardian", B.rootPath)] });
    expect((await notifications.unregisterPushDevice({ token }, ro(other))).devices).toBe(0);
    const second = await notifications.registerPushDevice(
      { idempotencyKey: idem(), platform: "ios", token: "ExponentPushToken[readonlyphone0002]" },
      ro(u),
    );
    expect(second.devices).toBe(2);

    const off = await notifications.unregisterPushDevice({ token }, ro(u));
    expect(off.devices).toBe(1);

    const e = await notifications
      .updateNotificationPreferences(
        {
          idempotencyKey: idem(),
          patch: { quietHours: { enabled: false, start: "22:00", end: "07:00" } },
        },
        ro(u),
      )
      .catch((x: unknown) => x);
    expect(e).toMatchObject({ code: "failed_precondition", message: READ_ONLY_REASON });
    expect(fields(e)).toEqual([
      { field: PLAN_STATUS_FIELD, message: "read_only" },
      { field: "code", message: "academy_read_only" },
    ]);
  });
});

describe("a suspended academy's inbox shows the child-safety notices only (M1)", () => {
  it("safeguarding notices are listed and counted; messages and billing are not", async () => {
    const u = authAs({ tenantID: W.tenantId, grants: [grant("guardian", W.rootPath)] });
    const at = new Date().toISOString();
    const intent = (
      category: string,
      kind: string,
      title: string,
      data: Record<string, string | number | boolean | null>,
    ) => ({
      category,
      kind,
      dedupeKey: `${kind}:${idem()}`,
      recipientUserId: u.userID,
      athleteId: null,
      title,
      body: "x",
      createdAt: at,
      data,
    });
    await notifications.emitIntents(
      {
        intents: [
          intent("safeguarding", "emergency_alert", "Lightning", {
            broadcastId: "emb_x",
            requiresAck: true,
          }),
          intent("messages", "message", "Coach wrote", { threadId: "thr_x" }),
          intent("payments", "invoice_issued", "Invoice", {
            invoiceId: "inv_x",
            amountMinor: 100,
            currency: "AED",
            dueOn: "2026-12-01",
          }),
        ],
      },
      { authData: u },
    );
    const suspended = { authData: { ...u, tenantStatus: "suspended" as const } };
    const inbox = await notifications.notifications({}, suspended);
    expect(inbox.items.map((n) => n.category)).toEqual(["safeguarding"]);
    expect(inbox.counts.unread).toBe(1);
    const counts = await notifications.notificationCounts(suspended);
    expect(counts.unread).toBe(1);
    expect(counts.unreadByCategory.messages).toBe(0);
    expect(counts.unreadByCategory.payments).toBe(0);
    // Asking for another category while suspended still gives nothing outside safety.
    expect((await notifications.notifications({ category: "messages" }, suspended)).items).toEqual(
      [],
    );
    // The same member in an active academy sees all three.
    expect((await notifications.notifications({}, { authData: u })).items).toHaveLength(3);
  });
});
