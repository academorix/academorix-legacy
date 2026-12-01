import { PLAN_STATUS_FIELD, READ_ONLY_REASON } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { notifications } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { makeWorld, type World } from "../../../../academorix/money/commerce/src/__tests__/test-world";
import { authAs, grant, idem } from "#lib/testing";

/*
 * Owner rule (November 2026): emergency alerts are child safety. While the academy is read-only a
 * guardian or coach on a new phone still registers it for push (`safety-always`, platform/service-kit/read-only.ts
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

describe("a paused academy marks its child-safety notices read, nothing else", () => {
  /** A guardian with an emergency alert and a message in the inbox. */
  const inboxOfTwo = async () => {
    const u = authAs({ tenantID: W.tenantId, grants: [grant("guardian", W.rootPath)] });
    const at = new Date().toISOString();
    await notifications.emitIntents(
      {
        intents: [
          {
            category: "safeguarding",
            kind: "emergency_alert",
            dedupeKey: `emergency_alert:${idem()}`,
            recipientUserId: u.userID,
            athleteId: null,
            title: "Lightning",
            body: "x",
            createdAt: at,
            data: { broadcastId: "emb_y", requiresAck: true },
          },
          {
            category: "messages",
            kind: "message",
            dedupeKey: `message:${idem()}`,
            recipientUserId: u.userID,
            athleteId: null,
            title: "Coach wrote",
            body: "x",
            createdAt: at,
            data: { threadId: "thr_y" },
          },
        ],
      },
      { authData: u },
    );
    const items = (await notifications.notifications({}, { authData: u })).items;
    const id = (category: string) => items.find((n) => n.category === category)!.id;
    return { u, alert: id("safeguarding"), message: id("messages") };
  };
  const unread = async (u: AuthData) =>
    (await notifications.notifications({ folder: "unread" }, { authData: u })).items
      .map((n) => n.category)
      .sort();

  it("suspended: the alert is marked by id; a message is refused; 'all' marks safety only", async () => {
    const { u, alert, message } = await inboxOfTwo();
    const sus = { authData: { ...u, tenantStatus: "suspended" as const } };
    const one = await notifications.markNotifications(
      { idempotencyKey: idem(), ids: [alert], action: "read" },
      sus,
    );
    expect(one.updated).toBe(1);
    expect(await unread(u)).toEqual(["messages"]);
    const e = await notifications
      .markNotifications({ idempotencyKey: idem(), ids: [message], action: "read" }, sus)
      .catch((x: unknown) => x);
    expect(e).toMatchObject({ code: "failed_precondition" });
    expect(fields(e)).toContainEqual({ field: "tenant_status", message: "academy_suspended" });
    await notifications.markNotifications(
      { idempotencyKey: idem(), ids: [alert], action: "unread" },
      sus,
    );
    const all = await notifications.markNotifications(
      { idempotencyKey: idem(), ids: "all", action: "read" },
      sus,
    );
    expect(all.updated).toBe(1);
    expect(await unread(u)).toEqual(["messages"]);
  });

  it("read-only: the same; a message keeps today's read-only refusal", async () => {
    const { u, alert, message } = await inboxOfTwo();
    expect(
      (
        await notifications.markNotifications(
          { idempotencyKey: idem(), ids: "all", action: "read" },
          ro(u),
        )
      ).updated,
    ).toBe(1);
    expect(await unread(u)).toEqual(["messages"]);
    const e = await notifications
      .markNotifications(
        { idempotencyKey: idem(), ids: [alert, message], action: "archive" },
        ro(u),
      )
      .catch((x: unknown) => x);
    expect(e).toMatchObject({ code: "failed_precondition", message: READ_ONLY_REASON });
    // Nothing was archived by the refused call.
    expect(
      (await notifications.notifications({ folder: "archived" }, { authData: u })).items,
    ).toEqual([]);
  });
});
