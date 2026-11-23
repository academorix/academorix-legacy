import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { notifications, tenancy } from "~encore/clients";

import { makeWorld, type World } from "../../money/commerce/test-world";
import { testSlug } from "../../lib/testing";
import { getOrm } from "./orm";
import { fakeEmail } from "./providers/fake-email";
import { emailHash } from "./suppressions";

/*
 * `sendFamilyEmail`: the one door for email to a family member with no intent behind it. It holds
 * mail for an academy in setup mode (not live) or sandbox and skips a suppressed address; the
 * staff / founder door (`sendTransactionalEmail`) is not held.
 */

let live: World;
beforeAll(async () => {
  live = await makeWorld("nfe");
});

const mail = (to: string) => ({
  to,
  subject: "Hello",
  html: "<p>Hello</p>",
  text: "Hello",
  idempotencyKey: `fam-${Math.random().toString(16).slice(2)}`,
});

describe("sendFamilyEmail", () => {
  it("sends for a live academy", async () => {
    const fake = fakeEmail();
    try {
      const r = await notifications.sendFamilyEmail({
        ...mail("mum@example.test"),
        tenantId: live.tenantId,
      });
      expect(r.status).toBe("sent");
      fake.assertSentCount(1);
      // Mail for an academy's family is academy class (sending subdomain), ACA-2163.
      expect(fake.sent()[0]!.sender).toBe("academy");
    } finally {
      fake.restore();
    }
  });

  it("sends nothing while the academy is in setup mode, but the founder door still sends", async () => {
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: "setup group",
      slug: testSlug("nfes"),
      name: "Setup academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: { onlinePayments: false },
      scopeConfig: { enabled: ["academy", "team"] },
      setupMode: true,
    });
    const fake = fakeEmail();
    try {
      const held = await notifications.sendFamilyEmail({
        ...mail("mum@example.test"),
        tenantId: t.tenantId,
      });
      expect(held.status).toBe("skipped");
      fake.assertNothingSent();
      const founder = await notifications.sendTransactionalEmail(mail("founder@example.test"));
      expect(founder.status).toBe("sent");
      fake.assertSentCount(1);
      // The founder / staff door stays account class (root domain): no sender, no academy name.
      expect(fake.sent()[0]!.sender).toBeUndefined();
      expect(fake.sent()[0]!.fromName).toBeUndefined();
    } finally {
      fake.restore();
    }
  });

  it("skips a suppressed address, only in the academy that suppressed it", async () => {
    const orm = await getOrm();
    await withTenant(orm, live.owner, (em) =>
      em.execute(
        `INSERT INTO email_suppressions (tenant_id, to_hash, reason, at)
         VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, 'hard_bounce', now())`,
        [emailHash("Gone@Example.test")],
      ),
    );
    const fake = fakeEmail();
    try {
      const r = await notifications.sendFamilyEmail({
        ...mail("gone@example.test"),
        tenantId: live.tenantId,
      });
      expect(r.status).toBe("skipped");
      fake.assertNothingSent();
    } finally {
      fake.restore();
    }
  });
});
