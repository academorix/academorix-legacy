import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";
import { marketing } from "~encore/clients";

import { getOrm } from "./orm";
import { EMAIL_LIMIT } from "./website-leads";

/*
 * The landing's form fallback: a submission is kept until emailed (in `encore test` there is no
 * ResendApiKey, so every attempt is "skipped" and the row stays queued), a repeated ref is a
 * no-op, a filled honeypot stores nothing, and the job retries due rows and purges old ones.
 */

const conn = async () => (await getOrm()).em.fork().getConnection();
const rowsFor = async (ref: string) =>
  (await conn()).execute<{ attempts: number; last_error: string | null }[]>(
    `SELECT attempts, last_error FROM website_leads WHERE ref = ?`,
    [ref],
  );

const lead = (ref: string, extra: Record<string, unknown> = {}) => ({
  kind: "beta" as const,
  ref,
  email: `visitor-${ref.slice(0, 8)}@example.com`,
  fields: [
    { name: "name", value: "Visitor" },
    { name: "platforms", value: "ios" },
  ],
  ...extra,
});

describe("website leads", () => {
  it("keeps an undelivered submission queued, once per ref", async () => {
    const ref = randomUUID();
    const first = await marketing.submitWebsiteLead(lead(ref));
    expect(first).toEqual({ ok: true, delivered: false });
    expect(await rowsFor(ref)).toEqual([{ attempts: 1, last_error: "skipped" }]);

    await marketing.submitWebsiteLead(lead(ref));
    expect(await rowsFor(ref)).toHaveLength(1);
  });

  it("drops a filled honeypot without storing it", async () => {
    const ref = randomUUID();
    expect(await marketing.submitWebsiteLead(lead(ref, { website: "spam.example" }))).toEqual({
      ok: true,
      delivered: false,
    });
    expect(await rowsFor(ref)).toHaveLength(0);
  });

  it("rejects an invalid email at the boundary", async () => {
    await expect(
      marketing.submitWebsiteLead(lead(randomUUID(), { email: "not-an-email" })),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("retries due rows and purges rows past retention", async () => {
    const due = randomUUID();
    const old = randomUUID();
    await marketing.submitWebsiteLead(lead(due));
    await marketing.submitWebsiteLead(lead(old));
    const db = await conn();
    await db.execute(
      `UPDATE website_leads SET next_attempt_at = now() - interval '1 minute' WHERE ref = ?`,
      [due],
    );
    await db.execute(
      `UPDATE website_leads SET created_at = now() - interval '31 days' WHERE ref = ?`,
      [old],
    );

    const res = await marketing.retryWebsiteLeads();
    expect(res.purged).toBeGreaterThanOrEqual(1);
    expect(await rowsFor(due)).toEqual([{ attempts: 2, last_error: "skipped" }]);
    expect(await rowsFor(old)).toHaveLength(0);
  });

  it("limits submissions per email (L.6), whatever the ref or network", async () => {
    const email = `flood-${randomUUID().slice(0, 8)}@example.com`;
    for (let i = 0; i < EMAIL_LIMIT.max; i++)
      await marketing.submitWebsiteLead(lead(randomUUID(), { email }));
    await expect(
      marketing.submitWebsiteLead(lead(randomUUID(), { email: email.toUpperCase() })),
    ).rejects.toMatchObject({ code: "resource_exhausted" });
  });
});
