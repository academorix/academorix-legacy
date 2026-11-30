import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";
import { marketing } from "~encore/clients";

import {
  CRM_LEAD_FIELDS,
  crmLeadFields,
  opportunityName,
  personBody,
  queueCrmLead,
  splitName,
  syncDueCrmLeads,
  syncLeadToTwenty,
  twentyConfigFrom,
  twentyPhone,
  type CrmLead,
  type FetchLike,
  type TwentyConfig,
} from "../actions/crm-twenty.action";
import { getOrm } from "../../../database/orm";
import { HANDOFF_EMAIL_LIMIT, leadPolicy } from "../actions/website-leads.action";

/*
 * Website leads → Twenty CRM. Twenty is never called: every sync here runs against an in-memory
 * fake of its REST API (people, opportunities, filters), and under `encore test` the secrets
 * read as unset, so the live path stores nothing.
 */

const CFG: TwentyConfig = { baseUrl: "https://crm.example.test", apiKey: "test-key" };

type Rec = Record<string, unknown> & { id: string };

/** A small fake of Twenty's REST API: list with `filter`, create, update; records every call. */
function fakeTwenty(
  opts: { refuse?: (method: string, path: string, body: unknown) => number } = {},
) {
  const people: Rec[] = [];
  const opportunities: Rec[] = [];
  const calls: { method: string; path: string; body?: unknown; auth?: string }[] = [];
  let n = 0;
  const table = (name: string) => (name === "people" ? people : opportunities);
  const answer = (status: number, body: unknown = {}) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
  const fetch: FetchLike = async (url, init) => {
    const u = new URL(url);
    expect(u.origin).toBe(CFG.baseUrl);
    const path = u.pathname.replace(/^\/rest/, "");
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method: init.method, path, body, auth: init.headers.authorization });
    const refused = opts.refuse?.(init.method, path, body);
    if (refused) return answer(refused);
    const [, name, id] = path.split("/");
    const rows = table(name!);
    if (init.method === "GET") {
      const filter = u.searchParams.get("filter") ?? "";
      const m = filter.match(/^([\w.]+)\[(eq|ilike)\]:"(.*)"$/);
      const get = (r: Rec, dotted: string) =>
        dotted.split(".").reduce<unknown>((v, k) => (v as Record<string, unknown>)?.[k], r);
      const hits = rows.filter((r) => {
        if (!m) return true;
        const v = String(get(r, m[1]!) ?? "");
        if (m[2] === "eq") return v === m[3];
        const needle = m[3]!.replace(/^%|%$/g, "").toLowerCase();
        return v.toLowerCase().includes(needle);
      });
      return answer(200, { data: { [name!]: hits.slice(0, 1) } });
    }
    if (init.method === "POST") {
      const rec = { ...body, id: `${name}-${++n}` } as Rec;
      rows.push(rec);
      return answer(201, { data: { [`create${name}`]: rec } });
    }
    if (init.method === "PATCH") {
      const rec = rows.find((r) => r.id === id);
      if (!rec) return answer(404);
      Object.assign(rec, body);
      return answer(200, { data: { [`update${name}`]: rec } });
    }
    return answer(405);
  };
  return { fetch, people, opportunities, calls };
}

const demo = (over: Partial<CrmLead> = {}): CrmLead => ({
  kind: "demo",
  ref: randomUUID(),
  email: "Coach@Falcons.example",
  fields: [
    { name: "name", value: "Sara Haddad" },
    { name: "phone", value: "+971 50 123 4567" },
    { name: "academy", value: "Falcons Academy" },
    { name: "role", value: "owner" },
    { name: "size", value: "50-150" },
    { name: "country", value: "United Arab Emirates" },
    { name: "sports", value: "football, swimming" },
    { name: "message", value: "My son Omar has asthma" },
  ],
  ...over,
});

describe("CRM lead shaping (pure)", () => {
  it("keeps only business contact fields: never the free-text message", () => {
    const out = crmLeadFields([
      ...demo().fields,
      { name: "assistants", value: "x" },
      { name: "platforms", value: "ios" },
      { name: "name", value: "duplicate" },
      { name: "plan", value: "  " },
    ]);
    for (const f of out) expect(CRM_LEAD_FIELDS).toContain(f.name);
    expect(out.map((f) => f.name)).toEqual(["name", "phone", "academy", "role", "size", "country"]);
    expect(JSON.stringify(out)).not.toContain("Omar");
  });

  it("builds the Person: split name, lower-case email, role as words, structured GCC phone", () => {
    const lead = { ...demo(), fields: crmLeadFields(demo().fields) };
    expect(personBody(lead)).toEqual({
      name: { firstName: "Sara", lastName: "Haddad" },
      emails: { primaryEmail: "coach@falcons.example" },
      jobTitle: "Owner or director",
      phones: {
        primaryPhoneNumber: "501234567",
        primaryPhoneCountryCode: "AE",
        primaryPhoneCallingCode: "+971",
      },
    });
    expect(personBody(lead, false)).not.toHaveProperty("phones");
    expect(splitName("  Ada  ")).toEqual({ firstName: "Ada", lastName: "" });
  });

  it("phones: local GCC numbers take the country; others keep their digits; junk is dropped", () => {
    expect(twentyPhone("050 123 4567", "Saudi Arabia")).toEqual({
      primaryPhoneNumber: "501234567",
      primaryPhoneCountryCode: "SA",
      primaryPhoneCallingCode: "+966",
    });
    expect(twentyPhone("+44 20 7946 0000", "Somewhere else")).toEqual({
      primaryPhoneNumber: "+442079460000",
    });
    expect(twentyPhone("", "Bahrain")).toBeNull();
    expect(twentyPhone("12", "Bahrain")).toBeNull();
  });

  it("the Opportunity name says what and who, and ends with the full reference", () => {
    const ref = "abcd1234-0000-4000-8000-000000000000";
    expect(opportunityName(demo({ ref }))).toBe(
      `Demo request: Falcons Academy, 50-150 athletes, United Arab Emirates [ref ${ref}]`,
    );
    const long = opportunityName({
      kind: "dpa",
      ref: "FFFF0000-1111-4222-8333-444455556666",
      email: "a@b.example",
      fields: [{ name: "organisation", value: "O".repeat(400) }],
    });
    expect(long.endsWith("[ref ffff0000-1111-4222-8333-444455556666]")).toBe(true);
  });

  it("only our own landing's hand-off and fallback reach the CRM (the edge proof)", () => {
    expect(leadPolicy({ emailed: true, trusted: false })).toEqual({
      keepForEmail: false,
      crm: false,
    });
    expect(leadPolicy({ emailed: true, trusted: true })).toEqual({
      keepForEmail: false,
      crm: true,
    });
    expect(leadPolicy({ emailed: false, trusted: false })).toEqual({
      keepForEmail: true,
      crm: false,
    });
  });

  it("config needs an https origin and a key", () => {
    expect(twentyConfigFrom("https://crm.academorix.com/", " k ")).toEqual({
      baseUrl: "https://crm.academorix.com",
      apiKey: "k",
    });
    expect(twentyConfigFrom("http://crm.academorix.com", "k")).toBeNull();
    expect(twentyConfigFrom("https://crm.academorix.com/rest", "k")).toBeNull();
    expect(twentyConfigFrom("https://crm.academorix.com", "")).toBeNull();
    expect(twentyConfigFrom(undefined, "k")).toBeNull();
  });
});

describe("syncLeadToTwenty (fake Twenty)", () => {
  it("creates a Person and an Opportunity pointing at it, with the API key as a bearer", async () => {
    const t = fakeTwenty();
    const lead = { ...demo(), fields: crmLeadFields(demo().fields) };
    const r = await syncLeadToTwenty(lead, { config: CFG, fetch: t.fetch });
    expect(t.people).toHaveLength(1);
    expect(t.opportunities).toEqual([
      {
        id: r.opportunityId,
        name: opportunityName(lead),
        stage: "NEW",
        pointOfContactId: r.personId,
      },
    ]);
    expect(t.calls.every((c) => c.auth === "Bearer test-key")).toBe(true);
    expect(JSON.stringify(t.calls)).not.toContain("asthma");
  });

  it("upserts by email: a second lead reuses the Person; the same ref never makes a second Opportunity", async () => {
    const t = fakeTwenty();
    const first = demo();
    await syncLeadToTwenty(first, { config: CFG, fetch: t.fetch });
    await syncLeadToTwenty(first, { config: CFG, fetch: t.fetch });
    await syncLeadToTwenty(demo({ email: "coach@falcons.example" }), {
      config: CFG,
      fetch: t.fetch,
    });
    expect(t.people).toHaveLength(1);
    expect(t.opportunities).toHaveLength(2);
  });

  it("an existing Person is never changed by a lead (a form is unverified)", async () => {
    const t = fakeTwenty();
    const known = {
      id: "people-known",
      name: { firstName: "Sarah", lastName: "H." },
      emails: { primaryEmail: "coach@falcons.example" },
      jobTitle: "Founder",
    };
    t.people.push({ ...known });
    const r = await syncLeadToTwenty(demo(), { config: CFG, fetch: t.fetch });
    expect(r.personId).toBe("people-known");
    expect(t.people).toEqual([known]);
    expect(t.calls.filter((c) => c.method !== "GET").map((c) => c.path)).toEqual([
      "/opportunities",
    ]);
  });

  it("resumes from its checkpoint: a failed Opportunity step never repeats the Person", async () => {
    let fail = true;
    const t = fakeTwenty({
      refuse: (m, p) => (fail && m === "POST" && p === "/opportunities" ? 503 : 0),
    });
    const saved: unknown[] = [];
    const lead = demo();
    await expect(
      syncLeadToTwenty(lead, {
        config: CFG,
        fetch: t.fetch,
        save: async (c) => void saved.push({ ...c }),
      }),
    ).rejects.toMatchObject({ name: "TwentyError", status: 503 });
    const checkpoint = saved.at(-1) as { personId: string; opportunityId: null };
    expect(checkpoint.personId).toBeTruthy();
    fail = false;
    await syncLeadToTwenty(lead, { config: CFG, fetch: t.fetch, done: checkpoint });
    expect(t.calls.filter((c) => c.method === "POST" && c.path === "/people")).toHaveLength(1);
    expect(t.opportunities).toHaveLength(1);
  });

  it("a phone Twenty refuses does not hold the lead back", async () => {
    const t = fakeTwenty({
      refuse: (m, p, b) =>
        m === "POST" && p === "/people" && (b as Record<string, unknown>).phones ? 400 : 0,
    });
    await syncLeadToTwenty(demo(), { config: CFG, fetch: t.fetch });
    expect(t.people).toHaveLength(1);
    expect(t.people[0]).not.toHaveProperty("phones");
    expect(t.opportunities).toHaveLength(1);
  });
});

const conn = async () => (await getOrm()).em.fork().getConnection();
const crmRows = async (ref: string) =>
  (await conn()).execute<
    {
      fields: { name: string; value: string }[];
      attempts: number;
      last_error: string | null;
      person_id: string | null;
    }[]
  >(`SELECT fields, attempts, last_error, person_id FROM crm_leads WHERE ref = ?`, [ref]);

describe("CRM queue and job", () => {
  it("stores nothing while the flag is off / Twenty is not configured (the default)", async () => {
    const lead = demo();
    expect(await queueCrmLead(lead)).toBe(false);
    expect(await crmRows(lead.ref)).toHaveLength(0);
  });

  it("never queues a beta sign-up, an AI waitlist entry or a reference that is not a UUID", async () => {
    const yes = async () => true;
    for (const lead of [
      demo({ kind: "beta" }),
      demo({ kind: "waitlist" }),
      demo({ ref: "not-a-uuid-at-all" }),
    ]) {
      expect(await queueCrmLead(lead, yes)).toBe(false);
      expect(await crmRows(lead.ref)).toHaveLength(0);
    }
    const dpa = demo({ kind: "dpa" });
    expect(await queueCrmLead(dpa, yes)).toBe(true);
    await (await conn()).execute(`DELETE FROM crm_leads WHERE ref = ?`, [dpa.ref]);
  });

  it("queues allow-listed fields once per ref; the job syncs and deletes the row", async () => {
    const lead = demo();
    expect(await queueCrmLead(lead, async () => true)).toBe(true);
    expect(await queueCrmLead(lead, async () => true)).toBe(true);
    const [row, ...more] = await crmRows(lead.ref);
    expect(more).toHaveLength(0);
    expect(row!.fields.map((f) => f.name)).not.toContain("message");

    const t = fakeTwenty();
    const r = await syncDueCrmLeads({ config: CFG, fetch: t.fetch });
    expect(r.synced).toBeGreaterThanOrEqual(1);
    expect(await crmRows(lead.ref)).toHaveLength(0);
    expect(t.opportunities.some((o) => String(o.name).includes(lead.ref.slice(0, 8)))).toBe(true);
  });

  it("a failure keeps the row with its checkpoint and backs off; no config sends nothing", async () => {
    const lead = demo();
    await queueCrmLead(lead, async () => true);
    const down = fakeTwenty({
      refuse: (m, p) => (m === "POST" && p === "/opportunities" ? 502 : 0),
    });
    await syncDueCrmLeads({ config: CFG, fetch: down.fetch });
    const [row] = await crmRows(lead.ref);
    expect(row).toMatchObject({ attempts: 1, last_error: "create opportunity: 502" });
    expect(row!.person_id).toBeTruthy();
    // Not due yet: a second run leaves it alone; without config nothing is sent at all.
    await syncDueCrmLeads({ config: CFG, fetch: down.fetch });
    expect((await crmRows(lead.ref))[0]!.attempts).toBe(1);
    await (
      await conn()
    ).execute(`UPDATE crm_leads SET next_attempt_at = now() WHERE ref = ?`, [lead.ref]);
    await syncDueCrmLeads(null);
    expect((await crmRows(lead.ref))[0]!.attempts).toBe(1);
    // Back up: the retry finishes the Opportunity on the Person it already made.
    const up = fakeTwenty();
    await syncDueCrmLeads({ config: CFG, fetch: up.fetch });
    expect(await crmRows(lead.ref)).toHaveLength(0);
    expect(up.calls.some((c) => c.method === "POST" && c.path === "/people")).toBe(false);
  });

  it("an `emailed` hand-off without the edge proof is dropped: not kept for email, not queued", async () => {
    const ref = randomUUID();
    const res = await marketing.submitWebsiteLead({
      kind: "demo",
      ref,
      email: `lead-${ref.slice(0, 8)}@example.com`,
      fields: [{ name: "name", value: "Lead" }],
      emailed: true,
    });
    expect(res).toEqual({ ok: true, delivered: true });
    // Dropped before any counting: more unproven hand-offs for one email than its bucket allows
    // (HANDOFF_EMAIL_LIMIT) are all answered the same, so they cannot block the landing's own.
    for (let i = 0; i <= HANDOFF_EMAIL_LIMIT.max + 1; i++)
      expect(
        await marketing.submitWebsiteLead({
          kind: "demo",
          ref: randomUUID(),
          email: `lead-${ref.slice(0, 8)}@example.com`,
          fields: [{ name: "name", value: "Lead" }],
          emailed: true,
        }),
      ).toEqual({ ok: true, delivered: true });
    const db = await conn();
    expect(await db.execute(`SELECT 1 FROM website_leads WHERE ref = ?`, [ref])).toHaveLength(0);
    expect(await crmRows(ref)).toHaveLength(0);
  });
});
