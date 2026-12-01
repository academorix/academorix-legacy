import { NOTIFICATION_CATEGORIES } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, notifications } from "~encore/clients";

import {
  buildTestWorld,
  type TestWorld,
} from "../../../../academorix/people/src/__tests__/testing";
import { authAs, idem } from "#lib/testing";
import { gate } from "../modules/notifications/actions/gate";

/*
 * Review 2026-11-12, F5 (server side): a category whose module is off for the caller's academy
 * (the community) is not listed by the preference views or the academy's defaults. Back on, it
 * is listed again.
 *
 * The answer is the shared module gate's (ACA-2890), which keeps each member's answer for 30
 * seconds (services/platform/service-kit/module-gate.ts). An operator's switch reaches it once that answer is
 * dropped: each switch here drops the academy's cached answers (`forgetTenant`, the gate's own
 * hook for "just switched off"), never the store's last-known answers, so the next listing reads
 * config again. Without it, the second case would read the first case's ON (22d r5b).
 */

const operator = { ...authAs({ tenantID: null, operator: true }), secondFactor: "totp" as const };

let W: TestWorld;

async function setCommunity(value: false | null) {
  await config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId: W.tenantId,
      key: "community",
      value,
      reason: "notification categories module test",
    },
    { authData: operator },
  );
  gate.forgetTenant(W.tenantId);
}

const listed = async () => {
  const prefs = await notifications.notificationPreferences({ authData: W.owner });
  const admin = await notifications.adminNotificationSettings({ authData: W.owner });
  return {
    preferences: prefs.categories.map((c) => c.category),
    defaults: admin.categories.map((c) => c.category),
  };
};

beforeAll(async () => {
  W = await buildTestWorld("nmc");
});

afterAll(async () => {
  await setCommunity(null);
});

describe("notification categories and the community module", () => {
  it("lists the community category while the community is on", async () => {
    await setCommunity(null);
    const l = await listed();
    expect(l.preferences).toEqual([...NOTIFICATION_CATEGORIES]);
    expect(l.defaults).toEqual([...NOTIFICATION_CATEGORIES]);
  });

  it("leaves it out of preferences and the academy's defaults while the community is off", async () => {
    await setCommunity(false);
    const l = await listed();
    const rest = NOTIFICATION_CATEGORIES.filter((c) => c !== "community");
    expect(l.preferences).toEqual(rest);
    expect(l.defaults).toEqual(rest);
    // A save answers with the same filtered list.
    const saved = await notifications.updateNotificationPreferences(
      {
        idempotencyKey: idem(),
        patch: { quietHours: { enabled: false, start: "22:00", end: "07:00" } },
      },
      { authData: W.owner },
    );
    expect(saved.categories.map((c) => c.category)).toEqual(rest);
  });

  it("lists it again once the community is back on", async () => {
    await setCommunity(null);
    const l = await listed();
    expect(l.preferences).toContain("community");
    expect(l.defaults).toContain("community");
  });
});
