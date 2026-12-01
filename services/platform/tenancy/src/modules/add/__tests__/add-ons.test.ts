import { ERROR_CODE_FIELD } from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it, vi } from "vitest";
import { tenancy } from "~encore/clients";

import { testSlug } from "#lib/testing";
import { auditRecorded, type AuditRecordedV1 } from "../../../../../audit/src/infra/topics";
import { getOrm } from "../../../database/orm";

/*
 * The audit lines and the scheduled end of add-ons (add-ons.ts, follow-up Y12): the end line states
 * the end time the ROW holds (also on a retry) and is keyed by it, so a call that moves the end is
 * its own line and a same-end retry is not repeated; cancelling a scheduled end is audited with the
 * end it cancelled; a replay of the start that began the stretch leaves a scheduled end alone and a
 * renewal (a later `at`) cancels it. The idiom is the tenancy endpoint tests: real tenancy
 * endpoints, the published `audit.recorded` messages read off a spy.
 */

const DAY = 24 * 60 * 60 * 1000;
const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();

async function addOnAcademy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  /** The stored stretches of one add-on: start and end as the table holds them. */
  const rows = async (addOn: string) =>
    (
      await withTenant(await getOrm(), { tenantID: t.tenantId }, (em) =>
        em.execute<{ active_since: Date | string; ended_at: Date | string | null }[]>(
          `SELECT active_since, ended_at FROM tenant_add_ons WHERE add_on = ? ORDER BY active_since`,
          [addOn],
        ),
      )
    ).map((r) => ({
      // a raw read may hand a timestamp back as text: always a Date here
      active_since: new Date(r.active_since),
      ended_at: r.ended_at === null ? null : new Date(r.ended_at),
    }));
  return { tenantId: t.tenantId, rows };
}

/** What tenancy publishes for the add-on's `add_on.*` actions (the audit service records it later). */
const auditOf = (spy: { mock: { calls: unknown[][] } }, tenantId: string, action: string) =>
  spy.mock.calls
    .map(([m]) => m as AuditRecordedV1)
    .filter((m) => m.tenantId === tenantId && m.action === action);

const change = (m: AuditRecordedV1, field: string) => m.changes.find((c) => c.field === field)!;

describe("add-on end audit: the stored time and the key (Y12)", () => {
  it("a retry that passes no time repairs the line with the end the row holds, under the same key", async () => {
    const A = await addOnAcademy("aoendtime");
    await tenancy.startAddOn({ tenantId: A.tenantId, addOn: "own_domain", at: iso(-3 * DAY) });
    const at = iso(-1 * DAY);
    const spy = vi.spyOn(auditRecorded, "publish");
    try {
      await tenancy.endAddOn({ tenantId: A.tenantId, addOn: "own_domain", at });
      // The retry (the first publish may have been lost) passes no time: now is not the end.
      await tenancy.endAddOn({ tenantId: A.tenantId, addOn: "own_domain" });
      const lines = auditOf(spy, A.tenantId, "add_on.ended");
      expect(lines).toHaveLength(2);
      for (const l of lines) expect(change(l, "endsAt").after).toBe(new Date(at).toISOString());
      expect(new Set(lines.map((l) => l.dedupeKey)).size).toBe(1);
      expect((await A.rows("own_domain"))[0]!.ended_at?.toISOString()).toBe(
        new Date(at).toISOString(),
      );
    } finally {
      spy.mockRestore();
    }
  });

  it("a second end that changes the date is its own line, naming the end it replaced", async () => {
    const A = await addOnAcademy("aoendmoved");
    await tenancy.startAddOn({ tenantId: A.tenantId, addOn: "own_domain", at: iso(-3 * DAY) });
    const first = iso(10 * DAY);
    const sooner = iso(5 * DAY);
    const later = iso(20 * DAY);
    const spy = vi.spyOn(auditRecorded, "publish");
    try {
      await tenancy.endAddOn({ tenantId: A.tenantId, addOn: "own_domain", at: first });
      await tenancy.endAddOn({ tenantId: A.tenantId, addOn: "own_domain", at: sooner });
      // The same date again is a repeat, not a change.
      await tenancy.endAddOn({ tenantId: A.tenantId, addOn: "own_domain", at: sooner });
      await tenancy.endAddOn({ tenantId: A.tenantId, addOn: "own_domain", at: later });
      const lines = auditOf(spy, A.tenantId, "add_on.ended");
      expect(lines).toHaveLength(4);
      // first, sooner (= repeated), later: three distinct keys.
      expect(new Set(lines.map((l) => l.dedupeKey)).size).toBe(3);
      expect(lines[1]!.dedupeKey).toBe(lines[2]!.dedupeKey);
      expect(lines[1]!.dedupeKey).not.toBe(lines[0]!.dedupeKey);
      expect(change(lines[0]!, "endsAt")).toMatchObject({ before: null, after: first });
      expect(change(lines[1]!, "endsAt")).toMatchObject({ before: first, after: sooner });
      // Moving the paid-for end LATER is on the record too.
      expect(change(lines[3]!, "endsAt")).toMatchObject({ before: sooner, after: later });
      expect((await A.rows("own_domain"))[0]!.ended_at?.toISOString()).toBe(later);
    } finally {
      spy.mockRestore();
    }
  });

  it("bringing a scheduled end forward to now is audited with the time it stopped", async () => {
    const A = await addOnAcademy("aoendnow");
    await tenancy.startAddOn({ tenantId: A.tenantId, addOn: "branded_app", at: iso(-3 * DAY) });
    const scheduled = iso(10 * DAY);
    const spy = vi.spyOn(auditRecorded, "publish");
    try {
      await tenancy.endAddOn({ tenantId: A.tenantId, addOn: "branded_app", at: scheduled });
      await tenancy.endAddOn({ tenantId: A.tenantId, addOn: "branded_app" });
      const lines = auditOf(spy, A.tenantId, "add_on.ended");
      expect(lines).toHaveLength(2);
      expect(lines[1]!.dedupeKey).not.toBe(lines[0]!.dedupeKey);
      const stored = (await A.rows("branded_app"))[0]!.ended_at!.toISOString();
      expect(change(lines[1]!, "endsAt")).toMatchObject({ before: scheduled, after: stored });
    } finally {
      spy.mockRestore();
    }
  });
});

describe("a scheduled end and a start (Y12)", () => {
  it("a renewal (a later start) cancels the scheduled end and the cancel is audited", async () => {
    const A = await addOnAcademy("aocancel");
    const by = newPublicId("user");
    await tenancy.startAddOn({
      tenantId: A.tenantId,
      addOn: "white_label",
      source: "operator",
      by,
      at: iso(-3 * DAY),
    });
    const scheduled = iso(10 * DAY);
    await tenancy.endAddOn({ tenantId: A.tenantId, addOn: "white_label", at: scheduled });
    // The wire says so: it still runs, and its end is scheduled (ACA-962).
    const listed = async () =>
      (await tenancy.academyAddOnsInternal({ tenantId: A.tenantId })).addOns.find(
        (x) => x.id === "white_label",
      )!;
    expect(await listed()).toMatchObject({ active: true, endsAt: scheduled });
    const spy = vi.spyOn(auditRecorded, "publish");
    try {
      const started = await tenancy.startAddOn({
        tenantId: A.tenantId,
        addOn: "white_label",
        source: "operator",
        by,
        at: iso(-1 * DAY),
      });
      // The purchase is not a silent no-op: the answer shows the end gone.
      expect(started.addOn).toMatchObject({ active: true, endsAt: null });
      expect(await listed()).toMatchObject({ active: true, endsAt: null });
      const rows = await A.rows("white_label");
      expect(rows).toHaveLength(1);
      expect(rows[0]!.ended_at).toBeNull();
      const lines = auditOf(spy, A.tenantId, "add_on.ended");
      expect(lines).toHaveLength(1);
      expect(change(lines[0]!, "endsAt")).toMatchObject({ before: scheduled, after: null });
      expect(change(lines[0]!, "operator").after).toBe(by);
      // Its key names the stretch and the end it cancelled, so it is not the end line's key.
      expect(lines[0]!.dedupeKey).toContain(scheduled);
      expect(lines[0]!.dedupeKey).toContain("end_cancelled");
    } finally {
      spy.mockRestore();
    }
  });

  it("end, cancel, the same end again, cancel again: every step is its own line", async () => {
    const A = await addOnAcademy("aoseq");
    await tenancy.startAddOn({ tenantId: A.tenantId, addOn: "own_domain", at: iso(-3 * DAY) });
    const T = iso(10 * DAY);
    const spy = vi.spyOn(auditRecorded, "publish");
    try {
      await tenancy.endAddOn({ tenantId: A.tenantId, addOn: "own_domain", at: T });
      await tenancy.startAddOn({ tenantId: A.tenantId, addOn: "own_domain", at: iso(-1 * DAY) });
      await tenancy.endAddOn({ tenantId: A.tenantId, addOn: "own_domain", at: T });
      await tenancy.startAddOn({ tenantId: A.tenantId, addOn: "own_domain", at: iso(-1 * DAY) });
      const lines = auditOf(spy, A.tenantId, "add_on.ended");
      // end(T), cancel(T), end(T), cancel(T): four lines, four keys, none dropped as a repeat.
      expect(lines).toHaveLength(4);
      expect(new Set(lines.map((l) => l.dedupeKey)).size).toBe(4);
      expect(change(lines[1]!, "endsAt")).toMatchObject({ before: T, after: null });
      expect(change(lines[2]!, "endsAt")).toMatchObject({ before: null, after: T });
      expect(change(lines[3]!, "endsAt")).toMatchObject({ before: T, after: null });
      expect((await A.rows("own_domain"))[0]!.ended_at).toBeNull();
      // The same end sent twice with nothing in between is still one key (a retry).
      await tenancy.endAddOn({ tenantId: A.tenantId, addOn: "own_domain", at: T });
      await tenancy.endAddOn({ tenantId: A.tenantId, addOn: "own_domain", at: T });
      const again = auditOf(spy, A.tenantId, "add_on.ended").slice(4);
      expect(again).toHaveLength(2);
      expect(again[0]!.dedupeKey).toBe(again[1]!.dedupeKey);
    } finally {
      spy.mockRestore();
    }
  });

  it("a replay of the start that began the stretch leaves the scheduled end alone", async () => {
    const A = await addOnAcademy("aoreplay");
    const at = iso(-3 * DAY);
    await tenancy.startAddOn({ tenantId: A.tenantId, addOn: "own_domain", at });
    const scheduled = iso(10 * DAY);
    await tenancy.endAddOn({ tenantId: A.tenantId, addOn: "own_domain", at: scheduled });
    const spy = vi.spyOn(auditRecorded, "publish");
    try {
      // The same call again (a retry of the purchase), and one that is even earlier.
      await tenancy.startAddOn({ tenantId: A.tenantId, addOn: "own_domain", at });
      await tenancy.startAddOn({ tenantId: A.tenantId, addOn: "own_domain", at: iso(-4 * DAY) });
      const rows = await A.rows("own_domain");
      expect(rows).toHaveLength(1);
      expect(rows[0]!.ended_at?.toISOString()).toBe(scheduled);
      expect(rows[0]!.active_since.toISOString()).toBe(at);
      // Nothing was cancelled, so no cancel line; the start line is the stretch's own (same key).
      expect(auditOf(spy, A.tenantId, "add_on.ended")).toHaveLength(0);
      const starts = auditOf(spy, A.tenantId, "add_on.started").map((m) => m.dedupeKey);
      expect(new Set(starts).size).toBe(1);
    } finally {
      spy.mockRestore();
    }
  });
});

/** What a refused call answered: the status code and the stable code, read without a cast. */
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
async function refusalOf(p: Promise<unknown>): Promise<{ code: string; stable: unknown } | null> {
  try {
    await p;
    return null;
  } catch (e: unknown) {
    if (!isObj(e)) return { code: String(e), stable: undefined };
    const details = isObj(e.details) ? e.details : {};
    const fields: unknown[] = Array.isArray(details.fields) ? details.fields : [];
    const field = fields.find((f) => isObj(f) && f.field === ERROR_CODE_FIELD);
    return {
      code: typeof e.code === "string" ? e.code : String(e),
      stable: isObj(field) ? field.message : undefined,
    };
  }
}

describe("an add-on that is off sale (Coming: the Ads connector, CTO 28 Nov)", () => {
  const REFUSED = { code: "failed_precondition", stable: "tenancy_add_on_not_launched" };

  it("is never started for an academy that does not hold it, whatever the source", async () => {
    const A = await addOnAcademy("aocoming");
    const by = newPublicId("user");
    for (const req of [
      { tenantId: A.tenantId, addOn: "ads_connector" },
      { tenantId: A.tenantId, addOn: "ads_connector", source: "purchase" },
      { tenantId: A.tenantId, addOn: "ads_connector", source: "trial" },
      { tenantId: A.tenantId, addOn: "ads_connector", source: "operator", by },
      { tenantId: A.tenantId, addOn: "ads_connector", source: "contract", by },
      { tenantId: A.tenantId, addOn: "ads_connector", source: "purchase", at: iso(-DAY) },
    ])
      expect(await refusalOf(tenancy.startAddOn(req))).toEqual(REFUSED);
    // Nothing was stored and nothing runs.
    expect(await A.rows("ads_connector")).toEqual([]);
    const { addOns } = await tenancy.academyAddOnsInternal({ tenantId: A.tenantId });
    expect(addOns.find((a) => a.id === "ads_connector")).toMatchObject({
      active: false,
      since: null,
    });
  });

  it("an add-on on sale still starts as before", async () => {
    const A = await addOnAcademy("aoonsale");
    const { addOn } = await tenancy.startAddOn({ tenantId: A.tenantId, addOn: "own_domain" });
    expect(addOn.active).toBe(true);
  });

  it("an academy that already holds it keeps it: listed active, a replay answers, it can still end", async () => {
    const A = await addOnAcademy("aoheld");
    const since = new Date(Date.now() - 30 * DAY);
    // The stretch an academy had before the add-on went off sale (written as the table holds it).
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        `INSERT INTO tenant_add_ons (tenant_id, add_on, source, active_since)
         VALUES (?::uuid, 'ads_connector', 'purchase', ?)`,
        [fromPublicId("tenant", A.tenantId), since],
      ),
    );
    const listed = await tenancy.academyAddOnsInternal({ tenantId: A.tenantId });
    expect(listed.addOns.find((a) => a.id === "ads_connector")).toMatchObject({
      active: true,
      source: "purchase",
      since: since.toISOString(),
    });
    // A replay of the purchase that began it is not refused and keeps the stretch's date.
    const again = await tenancy.startAddOn({
      tenantId: A.tenantId,
      addOn: "ads_connector",
      at: since.toISOString(),
    });
    expect(again.addOn).toMatchObject({ active: true, since: since.toISOString() });
    expect(await A.rows("ads_connector")).toHaveLength(1);
    // Scheduling its end and renewing before then still work for the holder (it was paid for).
    await tenancy.endAddOn({ tenantId: A.tenantId, addOn: "ads_connector", at: iso(10 * DAY) });
    const renewed = await tenancy.startAddOn({ tenantId: A.tenantId, addOn: "ads_connector" });
    expect(renewed.addOn).toMatchObject({ active: true, endsAt: null });
    // Once it has ended, it is not started again while it is off sale.
    await tenancy.endAddOn({ tenantId: A.tenantId, addOn: "ads_connector" });
    expect(
      await refusalOf(tenancy.startAddOn({ tenantId: A.tenantId, addOn: "ads_connector" })),
    ).toEqual(REFUSED);
  });
});

/*
 * ACA-2971 (CTO 1 Dec 2026): never sell what this environment can't deliver. `encore test` runs on
 * env-config's sandbox, which has no WhatsApp phone number id, exactly like production today: Own
 * WhatsApp number is not configured here, so it stands for production's case. (Staging's case, Meta's
 * test number, is the pure suites': add-on-sale-rule.test.ts and the domain's.)
 */
describe("an add-on this environment is not configured to run (Own WhatsApp number, ACA-2971)", () => {
  const NOT_AVAILABLE = { code: "failed_precondition", stable: "tenancy_add_on_not_available" };

  it("is never started for an academy that does not hold it, whatever the source: no row", async () => {
    const A = await addOnAcademy("aonotcfg");
    const by = newPublicId("user");
    for (const req of [
      { tenantId: A.tenantId, addOn: "whatsapp_number" },
      { tenantId: A.tenantId, addOn: "whatsapp_number", source: "purchase" },
      { tenantId: A.tenantId, addOn: "whatsapp_number", source: "trial" },
      { tenantId: A.tenantId, addOn: "whatsapp_number", source: "operator", by },
      { tenantId: A.tenantId, addOn: "whatsapp_number", source: "contract", by },
      { tenantId: A.tenantId, addOn: "whatsapp_number", source: "purchase", at: iso(-DAY) },
    ])
      expect(await refusalOf(tenancy.startAddOn(req))).toEqual(NOT_AVAILABLE);
    expect(await A.rows("whatsapp_number")).toEqual([]);
  });

  it("case and alias tricks on the key are unknown add-ons, never another way in", async () => {
    const A = await addOnAcademy("aonotcfgkey");
    for (const addOn of [
      "WHATSAPP_NUMBER",
      "Whatsapp_Number",
      "whatsapp-number",
      "whatsapp_number ",
    ])
      await expect(tenancy.startAddOn({ tenantId: A.tenantId, addOn })).rejects.toMatchObject({
        code: "invalid_argument",
      });
    expect(await A.rows("whatsapp_number")).toEqual([]);
  });

  it("an academy that already holds it keeps it: a replay and a renewal still answer", async () => {
    const A = await addOnAcademy("aonotcfgheld");
    const since = new Date(Date.now() - 30 * DAY);
    await withTenant(await getOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(
        `INSERT INTO tenant_add_ons (tenant_id, add_on, source, active_since)
         VALUES (?::uuid, 'whatsapp_number', 'purchase', ?)`,
        [fromPublicId("tenant", A.tenantId), since],
      ),
    );
    const again = await tenancy.startAddOn({
      tenantId: A.tenantId,
      addOn: "whatsapp_number",
      at: since.toISOString(),
    });
    expect(again.addOn).toMatchObject({ active: true, since: since.toISOString() });
    // Once it has ended, it is not started again here.
    await tenancy.endAddOn({ tenantId: A.tenantId, addOn: "whatsapp_number" });
    expect(
      await refusalOf(tenancy.startAddOn({ tenantId: A.tenantId, addOn: "whatsapp_number" })),
    ).toEqual(NOT_AVAILABLE);
  });

  it("a Live add-on that needs no configuration still starts here", async () => {
    const A = await addOnAcademy("aonotcfglive");
    const { addOn } = await tenancy.startAddOn({ tenantId: A.tenantId, addOn: "own_domain" });
    expect(addOn.active).toBe(true);
  });
});

describe("an end limited to some sources (ACA-2501: Ops ends only its own grants)", () => {
  const OPERATOR = newPublicId("user");

  it("a purchase is refused when the end is limited to Ops grants, and nothing is written", async () => {
    const A = await addOnAcademy("aosrcbuy");
    await tenancy.startAddOn({ tenantId: A.tenantId, addOn: "own_domain", source: "purchase" });
    const spy = vi.spyOn(auditRecorded, "publish");
    try {
      await expect(
        tenancy.endAddOn({
          tenantId: A.tenantId,
          addOn: "own_domain",
          sources: ["operator", "contract"],
        }),
      ).rejects.toMatchObject({ code: "failed_precondition" });
      const rows = await A.rows("own_domain");
      expect(rows).toHaveLength(1);
      expect(rows[0]?.ended_at).toBeNull();
      expect(auditOf(spy, A.tenantId, "add_on.ended")).toHaveLength(0);
    } finally {
      spy.mockRestore();
    }
  });

  it("an Ops grant ends when its source is one of them, now or on a date", async () => {
    const A = await addOnAcademy("aosrcops");
    await tenancy.startAddOn({
      tenantId: A.tenantId,
      addOn: "own_domain",
      source: "operator",
      by: OPERATOR,
    });
    const scheduled = iso(30 * DAY);
    const r = await tenancy.endAddOn({
      tenantId: A.tenantId,
      addOn: "own_domain",
      at: scheduled,
      sources: ["operator", "contract"],
    });
    expect(r).toEqual({ ended: true });
    expect((await A.rows("own_domain"))[0]?.ended_at?.toISOString()).toBe(scheduled);
    await tenancy.endAddOn({
      tenantId: A.tenantId,
      addOn: "own_domain",
      sources: ["operator"],
    });
    const { addOns } = await tenancy.academyAddOnsInternal({ tenantId: A.tenantId });
    expect(addOns.find((x) => x.id === "own_domain")).toMatchObject({ active: false });
  });

  it("nothing running is still a no-op, and an unknown or empty source list is refused", async () => {
    const A = await addOnAcademy("aosrcnone");
    expect(
      await tenancy.endAddOn({ tenantId: A.tenantId, addOn: "own_domain", sources: ["operator"] }),
    ).toEqual({ ended: false });
    for (const sources of [[], ["someone"]])
      await expect(
        tenancy.endAddOn({ tenantId: A.tenantId, addOn: "own_domain", sources }),
      ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
