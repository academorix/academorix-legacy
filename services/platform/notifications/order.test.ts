import { newPublicId } from "@academorix/db";
import { ERROR_CODE_FIELD } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it, vi, type MockInstance } from "vitest";
import { notifications } from "~encore/clients";

import { idem } from "../../lib/testing";
import { makeWorld, type World } from "../../money/commerce/test-world";
import { auditRecorded } from "../audit/events";
import { recordChanged } from "../live/events";

/*
 * The order of the endpoints the generator wraps (service.declaration.ts), pinned through what a
 * caller, the audit topic and the live-notice topic can see. Written against the hand-written
 * endpoints before they were generated, and meant to stay green without an edit afterwards:
 *
 *   write  permission -> input checks (prepare) -> key check and replay lookup
 *          -> one transaction -> audit -> finish -> answer
 *   read   permission -> input checks (prepare) -> the transaction -> finish
 *
 * Only what the generated wrapper decides is pinned here: the order of the checks, that a replay
 * runs nothing again, and that a refusal stores nothing. What each endpoint does is covered in
 * notifications.test.ts, copy-api.test.ts, short-links.test.ts, sms.test.ts and the other tests of
 * this service.
 */

interface Stable {
  code: string;
  message: string;
  /** The stable catalogue code carried in `details` ("missing_permission", ...), if any. */
  stable: string | undefined;
}

const failure = async (p: Promise<unknown>): Promise<Stable | "ok"> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as {
      code?: string;
      message?: string;
      details?: { fields?: { field: string; message: string }[] };
    };
    return {
      code: err.code ?? String(e),
      message: err.message ?? "",
      stable: err.details?.fields?.find((f) => f.field === ERROR_CODE_FIELD)?.message,
    };
  }
};

// The header is optional on the wire; the typed client wants it, so a missing key is cast.
// An empty key (the header present, its value empty): a missing header is refused by Encore
// while decoding the request, before any code of ours runs, so it cannot show our order.
const noKey = "";
const MISSING_KEY = {
  code: "invalid_argument",
  message: "Idempotency-Key header is required",
  stable: "idempotency_key_required",
};

let w: World;
beforeAll(async () => {
  w = await makeWorld("ntf-order");
});

describe("order of saveTemplateCopy (generated write)", () => {
  const KEY = "schedule.session_changed";
  const base = { key: KEY, locale: "en", channel: "sms", status: "published" as const };

  it("N1 permission, then the target, then the copy, then the key", async () => {
    // A family caller is told about the permission, whatever else is wrong.
    expect(
      await failure(
        notifications.saveTemplateCopy(
          { ...base, key: "no.such_key", idempotencyKey: noKey, body: "Hi" },
          { authData: w.family },
        ),
      ),
    ).toMatchObject({ code: "permission_denied" });

    // The owner with an unknown template is told it was not found.
    expect(
      await failure(
        notifications.saveTemplateCopy(
          { ...base, key: "no.such_key", idempotencyKey: noKey, body: "Hi" },
          { authData: w.owner },
        ),
      ),
    ).toMatchObject({ code: "not_found" });

    // A variable the key does not list is refused before the missing key is noticed.
    expect(
      await failure(
        notifications.saveTemplateCopy(
          { ...base, idempotencyKey: noKey, body: "Hi {{guardianPhone}}" },
          { authData: w.owner },
        ),
      ),
    ).toMatchObject({ code: "invalid_argument" });

    // A good copy with no key is told about the key.
    expect(
      await failure(
        notifications.saveTemplateCopy(
          { ...base, idempotencyKey: noKey, body: "Session changed" },
          { authData: w.owner },
        ),
      ),
    ).toEqual(MISSING_KEY);
  });
});

describe("order of createShortLink and revokeShortLink (generated writes)", () => {
  const target = "https://app.academorix.com/x";

  it("N2 permission, then the channel, then the expiry, then the key", async () => {
    expect(
      await failure(
        notifications.createShortLink(
          { idempotencyKey: noKey, target, channel: "email" },
          { authData: w.family },
        ),
      ),
    ).toMatchObject({ code: "permission_denied", message: "missing permission marketing.manage" });

    expect(
      await failure(
        notifications.createShortLink(
          { idempotencyKey: noKey, target, channel: "email" },
          { authData: w.owner },
        ),
      ),
    ).toMatchObject({ code: "invalid_argument" });

    expect(
      await failure(
        notifications.createShortLink(
          { idempotencyKey: noKey, target, channel: "sms", expiresAt: "2020-01-01T00:00:00Z" },
          { authData: w.owner },
        ),
      ),
    ).toMatchObject({ code: "invalid_argument" });

    expect(
      await failure(
        notifications.createShortLink(
          { idempotencyKey: noKey, target, channel: "sms" },
          { authData: w.owner },
        ),
      ),
    ).toEqual(MISSING_KEY);
  });

  it("N3 a code that cannot be one is not found, after the permission and before the key", async () => {
    expect(
      await failure(
        notifications.revokeShortLink({ idempotencyKey: noKey, code: "!" }, { authData: w.family }),
      ),
    ).toMatchObject({ code: "permission_denied" });
    expect(
      await failure(
        notifications.revokeShortLink({ idempotencyKey: noKey, code: "!" }, { authData: w.owner }),
      ),
    ).toMatchObject({ code: "not_found" });
  });
});

describe("order of the SMS provider settings (generated)", () => {
  it("N4 the read is refused to a caller with neither right, with the service's own stable code", async () => {
    expect(await failure(notifications.smsProviderConfig({ authData: w.family }))).toEqual({
      code: "permission_denied",
      message: "missing permission marketing.view",
      stable: "notifications_missing_permission_marketing_view",
    });
    expect(await failure(notifications.messagingUsage({ authData: w.family }))).toEqual({
      code: "permission_denied",
      message: "missing permission marketing.view",
      stable: "notifications_missing_permission_marketing_view",
    });
    expect(await failure(notifications.smsProviderConfig({ authData: w.owner }))).toBe("ok");
  });

  it("N5 the write checks the permission, then the provider, then the key", async () => {
    const body = { version: 0, provider: "nope", accountModel: "managed", sender: "ACADEMY" };
    expect(
      await failure(
        notifications.updateSmsProviderConfig(
          { ...body, idempotencyKey: noKey },
          { authData: w.family },
        ),
      ),
    ).toMatchObject({ code: "permission_denied" });
    expect(
      await failure(
        notifications.updateSmsProviderConfig(
          { ...body, idempotencyKey: noKey },
          { authData: w.owner },
        ),
      ),
    ).toMatchObject({ code: "invalid_argument", message: "Pick Unifonic or Twilio" });
  });
});

describe("replay of the generated writes", () => {
  // The spies are made in a hook, once Encore's runtime has set its topics up (see the other
  // order tests).
  let audits: MockInstance<typeof auditRecorded.publish>;
  let live: MockInstance<typeof recordChanged.publish>;
  beforeAll(() => {
    audits = vi.spyOn(auditRecorded, "publish").mockResolvedValue("msg");
    live = vi.spyOn(recordChanged, "publish").mockResolvedValue("msg");
  });
  afterAll(() => {
    audits.mockRestore();
    live.mockRestore();
  });

  it("N6 updateNotificationDefaults: a replay returns the first answer and records one audit line", async () => {
    const key = idem();
    const first = await notifications.updateNotificationDefaults(
      { idempotencyKey: key, digestAt: "08:00" },
      { authData: w.owner },
    );
    const again = await notifications.updateNotificationDefaults(
      { idempotencyKey: key, digestAt: "08:00" },
      { authData: w.owner },
    );
    expect(again).toEqual(first);
    const mine = audits.mock.calls
      .map(([m]) => m)
      .filter((m) => m.tenantId === w.tenantId && m.idempotencyKey === key);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      action: "settings.updated",
      target: { type: "settings", id: "notifications" },
    });
  });

  it("N7 updateNotificationDefaults: a refusal stores nothing and records no line", async () => {
    const key = idem();
    const before = audits.mock.calls.length;
    expect(
      await failure(
        notifications.updateNotificationDefaults(
          { idempotencyKey: key, digestAt: "8am" },
          { authData: w.owner },
        ),
      ),
    ).toMatchObject({ code: "invalid_argument" });
    expect(audits.mock.calls.length).toBe(before);
  });

  it("N8 markNotifications: the live notice is published after the commit, once per answer, never on a replay", async () => {
    await notifications.emitIntents(
      {
        intents: [
          {
            category: "announcements",
            kind: "announcement",
            dedupeKey: `order-${idem()}`,
            recipientUserId: w.family.userID,
            title: "Order",
            body: "Order test",
            // a well-formed id: emitIntents refuses a malformed one before anything is stored
            data: { announcementId: newPublicId("announcement") },
          },
        ],
      },
      { authData: w.owner },
    );
    const key = idem();
    const mine = () =>
      live.mock.calls
        .map(([m]) => m)
        .filter((m) => m.tenantId === w.tenantId && m.userId === w.family.userID);
    const before = mine().length;
    const first = await notifications.markNotifications(
      { idempotencyKey: key, ids: "all", action: "read" },
      { authData: w.family },
    );
    expect(first.updated).toBeGreaterThan(0);
    expect(mine().length).toBe(before + 1);
    expect(mine().at(-1)).toMatchObject({ resource: "notification", op: "update" });

    const again = await notifications.markNotifications(
      { idempotencyKey: key, ids: "all", action: "read" },
      { authData: w.family },
    );
    expect(again).toEqual(first);
    expect(mine().length).toBe(before + 1);
  });
});
