import { newPublicId } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { describe, expect, it } from "vitest";
import { notifications } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../../lib/testing";

/*
 * ACA-2006: the inbox, push-device, preference and job-retry writes are listed under "own" in
 * tools/scripts/data/write-permissions.json: each reads its row with the caller as recipient or owner, so
 * no staff permission names them. This pins that a notification outside the caller's own inbox answers
 * not_found; notifications.test.ts and background-jobs.test.ts run the caller's own rows.
 */

const outcome = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as { code?: string; details?: unknown };
    return `${err.code}/${errorCodeOf(err.details) ?? "-"}`;
  }
};

describe("notifications own writes (ACA-2006)", () => {
  it("acting on a notification outside the caller's own inbox answers not_found", async () => {
    const root = testSlug("now");
    const a = authAs({
      tenantID: newPublicId("tenant"),
      grants: [grant("owner", root)],
      name: "Ola Owner",
    });
    const req = {
      idempotencyKey: idem(),
      id: newPublicId("notification"),
      action: "open",
    } as never;
    expect(await outcome(notifications.actOnNotification(req, { authData: a }))).toBe(
      "not_found/notifications_notification_not_found",
    );
  });
});
