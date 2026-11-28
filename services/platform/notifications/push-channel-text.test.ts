import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { emergencyAlertIntents } from "@academorix/domain";
import type { EmailLocale } from "@academorix/emails";
import { beforeAll, describe, expect, it } from "vitest";

import { makeWorld, type World } from "../../money/commerce/test-world";
import type { CopyContext } from "./copy";
import { channelText } from "./core";
import { getOrm } from "./orm";
import { at, guardians, LEAK, namedNotices, type NamedNotice } from "./push-privacy-samples";

/*
 * Spec 050 Requirement 15.2 through the real render path: `channelText(…, "push", …)` is what
 * `attemptOn` hands `sendPush`. Each safeguarding, attendance, document and progress producer runs
 * with a named child and collector in its title, body and data; the push carries none of them,
 * also when the academy published its own push wording that places the producer's slots.
 */

let W: World;

beforeAll(async () => {
  W = await makeWorld("push-text");
});

const LOCALES: EmailLocale[] = ["en", "ar", "ru"];

type Flat = Record<string, string | number | boolean | null>;

/** The notice's data as the inbox row stores it (plain values only). */
const flat = (d: object | undefined): Flat => {
  const out: Flat = {};
  for (const [k, v] of Object.entries(d ?? {}))
    if (v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean")
      out[k] = v;
  return out;
};

const context = (locale: EmailLocale) => async (): Promise<CopyContext> => ({
  locale,
  academyName: "Riverside",
  timeZone: "Asia/Dubai",
});

const pushOf = async (n: NamedNotice, locale: EmailLocale) =>
  withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
    channelText(em, { ...n, data: flat(n.data) }, "push", context(locale)),
  );

describe("push text names no child (channelText)", () => {
  it("no producer's child, collector, document or time reaches the push", async () => {
    for (const locale of LOCALES)
      for (const n of namedNotices()) {
        const push = await pushOf(n, locale);
        expect(push.title, `${n.category}.${n.kind} ${locale}`).not.toMatch(LEAK);
        expect(push.body, `${n.category}.${n.kind} ${locale}`).not.toMatch(LEAK);
      }
  });

  it("the pickup push reads 'Pickup recorded', never who collected whom", async () => {
    const [pickup] = namedNotices();
    if (!pickup) throw new Error("no pickup sample");
    expect(`${pickup.title} ${pickup.body}`).toMatch(/Layla/);
    expect(await pushOf(pickup, "en")).toEqual({
      title: "Pickup recorded",
      body: "A pickup was recorded. Open the app for details.",
      overridden: false,
    });
  });

  it("an academy's own push wording gets the kind-only words, never the notice's data", async () => {
    const orm = await getOrm();
    const actor = fromPublicId("user", newPublicId("user"));
    await withTenant(orm, { tenantID: W.tenantId }, (em) =>
      em.execute(
        `INSERT INTO notification_template_overrides (tenant_id, key, channel, locale, status, subject, body, version, updated_by, updated_at)
         VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, 'safeguarding.pickup_notice', 'push', 'en', 'published', ?, ?, 1, ?, now())
         ON CONFLICT DO NOTHING`,
        [
          "{{defaultTitle}} {{athleteFirstName}} {{pickupBy}}",
          "{{academyName}}: {{defaultBody}} {{athleteFirstName}} {{pickupBy}} {{localTime}}",
          actor,
        ],
      ),
    );
    try {
      const [pickup] = namedNotices();
      if (!pickup) throw new Error("no pickup sample");
      const push = await pushOf(pickup, "en");
      expect(push.overridden).toBe(true);
      expect(push.title).toContain("Pickup recorded");
      expect(push.body).toContain("Riverside: A pickup was recorded.");
      expect(push.title).not.toMatch(LEAK);
      expect(push.body).not.toMatch(LEAK);
    } finally {
      await withTenant(orm, { tenantID: W.tenantId }, (em) =>
        em.execute(
          `DELETE FROM notification_template_overrides WHERE key = 'safeguarding.pickup_notice' AND channel = 'push'`,
        ),
      );
    }
  });

  it("an emergency alert keeps the academy's broadcast words", async () => {
    const [alert] = emergencyAlertIntents({
      broadcastId: "bc_1",
      title: "Lightning",
      message: "Everyone off the pitches now.",
      recipientUserIds: guardians,
      at,
    });
    if (!alert) throw new Error("no alert");
    expect(await pushOf(alert, "en")).toEqual({
      title: "Lightning",
      body: "Everyone off the pitches now.",
      overridden: false,
    });
  });

  it("another category's push keeps its producer's words (a staff-free schedule notice)", async () => {
    const push = await pushOf(
      {
        category: "schedule",
        kind: "coach_session_reminder",
        title: "U12 Training at 17:00",
        body: "Pitch 2",
      },
      "en",
    );
    expect(push).toEqual({ title: "U12 Training at 17:00", body: "Pitch 2", overridden: false });
  });
});
