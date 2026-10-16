import { newPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";

import { FakesRefusedError } from "../../lib/fakes";
import { fakeEmail } from "./providers/fake-email";
import { sendEmail } from "./channels";
import { getOrm } from "./orm";
import {
  clearOutbox,
  ensureSeedMarker,
  listOutbox,
  OUTBOX_CAP,
  PLATFORM_TENANT,
  recordOutbox,
  recordOutboxQuietly,
  seedPreviewSmsConfig,
} from "./test-outbox";

/*
 * The recorded inbox (test_outbox): records, lists and clears per academy, refuses to leak between
 * academies (isolation), and fails closed without a tenant (RLS). Runs in `encore test`, where
 * fakes are allowed.
 */

const sms = (tenantId: string | null, to: string, body: string) =>
  recordOutbox({ tenantId, channel: "sms", provider: "twilio", to, body });

describe("test_outbox", () => {
  const A = newPublicId("tenant");
  const B = newPublicId("tenant");

  beforeAll(async () => {
    await sms(A, "+97150000001", "A: your code is 123456");
    await sms(A, "+97150000002", "A: second");
    await sms(B, "+97150000001", "B: your code is 654321");
    await recordOutbox({
      tenantId: null,
      channel: "email",
      provider: "resend",
      to: "new@example.invalid",
      subject: "Sign in",
      body: "Code 111111",
    });
  });

  it("lists one academy's messages newest first, filtered by channel and recipient", async () => {
    const all = await listOutbox({ tenantId: A });
    expect(all.map((m) => m.body)).toEqual(["A: second", "A: your code is 123456"]);
    expect(all.every((m) => m.tenantId === A)).toBe(true);
    expect(await listOutbox({ tenantId: A, to: "+97150000001" })).toHaveLength(1);
    expect(await listOutbox({ tenantId: A, channel: "email" })).toEqual([]);
    expect((await listOutbox({ tenantId: A, limit: 1 })).map((m) => m.body)).toEqual(["A: second"]);
  });

  it("isolation: tenant B never sees tenant A's rows through any read, and the nil tenant is separate", async () => {
    const b = await listOutbox({ tenantId: B });
    expect(b.map((m) => m.body)).toEqual(["B: your code is 654321"]);
    const nil = await listOutbox({ tenantId: PLATFORM_TENANT });
    expect(nil.map((m) => m.body)).toEqual(["Code 111111"]);
    expect(nil[0]?.tenantId).toBeNull();
  });

  it("clear: one academy's clear leaves the other's rows", async () => {
    const C = newPublicId("tenant");
    const D = newPublicId("tenant");
    await sms(C, "+97150000003", "C");
    await sms(D, "+97150000003", "D");
    expect(await clearOutbox(C)).toBe(1);
    expect(await listOutbox({ tenantId: C })).toEqual([]);
    expect(await listOutbox({ tenantId: D })).toHaveLength(1);
    expect(await clearOutbox(D)).toBe(1);
  });

  it("RLS fail-closed: a query without a tenant sees zero rows; an insert under another tenant is refused", async () => {
    const orm = await getOrm();
    const n = await withGlobal(orm, (em) =>
      em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM test_outbox`),
    );
    expect(n[0]!.n).toBe("0");
    await expect(
      withTenant(orm, { tenantID: B }, (em) =>
        em.execute(
          `INSERT INTO test_outbox (id, tenant_id, channel, provider, recipient, body, recorded_at)
           VALUES (gen_random_uuid(), ?::uuid, 'sms', 'x', 'y', 'z', now())`,
          ["00000000-0000-0000-0000-0000000000aa"],
        ),
      ),
    ).rejects.toThrow();
  });

  it("keeps only the newest OUTBOX_CAP messages per academy", async () => {
    const E = newPublicId("tenant");
    const orm = await getOrm();
    await withTenant(orm, { tenantID: E }, (em) =>
      em.execute(
        `INSERT INTO test_outbox (id, tenant_id, channel, provider, recipient, body, recorded_at)
         SELECT gen_random_uuid(), tenant_id, 'sms', 'twilio', 'r', 'old ' || g,
                now() - (g || ' minutes')::interval
           FROM generate_series(1, ?) g, (SELECT current_setting('app.tenant_id')::uuid AS tenant_id) t`,
        [OUTBOX_CAP],
      ),
    );
    await sms(E, "r", "newest");
    const rows = await listOutbox({ tenantId: E, limit: OUTBOX_CAP });
    expect(rows).toHaveLength(OUTBOX_CAP);
    expect(rows[0]?.body).toBe("newest");
    await clearOutbox(E);
  });

  it("the seed marker is idempotent and per academy", async () => {
    const F = newPublicId("tenant");
    await ensureSeedMarker(F);
    await ensureSeedMarker(F);
    const rows = await listOutbox({ tenantId: F });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ provider: "seed", channel: "email" });
    await clearOutbox(F);
  });

  it("the preview SMS config is seeded only where the fake providers are selected (not `encore test`)", async () => {
    expect(await seedPreviewSmsConfig(newPublicId("tenant"))).toBe(false);
  });

  it("recordOutboxQuietly records where fakes may run and never throws", async () => {
    const G = newPublicId("tenant");
    await recordOutboxQuietly({
      tenantId: G,
      channel: "push",
      provider: "expo",
      to: "1 device",
      body: "x",
    });
    expect(await listOutbox({ tenantId: G })).toHaveLength(1);
    // A malformed tenant id is swallowed (the send must not fail because the inbox could not record).
    await expect(
      recordOutboxQuietly({
        tenantId: "not-a-tenant",
        channel: "sms",
        provider: "x",
        to: "y",
        body: "z",
      }),
    ).resolves.toBeUndefined();
    await clearOutbox(G);
  });

  it("a fake email is not recorded in the inbox (the inbox is the preview's provider, not the test seam)", async () => {
    const mail = fakeEmail();
    await sendEmail({
      to: "x@example.invalid",
      subject: "s",
      html: "h",
      text: "t",
      idempotencyKey: "i",
      tags: { tenant: B },
    });
    mail.assertSentCount(1);
    expect((await listOutbox({ tenantId: B })).some((m) => m.to === "x@example.invalid")).toBe(
      false,
    );
    mail.restore();
  });

  it("FakesRefusedError is the refusal type", () => {
    expect(
      new FakesRefusedError("x", { name: "staging", type: "production", cloud: "aws" }).message,
    ).toMatch(/staging/);
  });
});
