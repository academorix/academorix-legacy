import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import { emptyAudience } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { marketing, people } from "~encore/clients";

import { idem } from "../../lib/testing";
import { buildTestWorld, draft, type TestWorld } from "../../academy/people/testing";
import { db } from "./db";
import { getOrm } from "./orm";

/*
 * Tenant isolation, both layers: academy B gets not_found / zero rows for academy A's
 * campaigns, audiences, templates and a person's consent; one academy's opt-in never makes a
 * person (users are global) reachable for another academy; RLS is fail-closed (a query outside
 * `withTenant` sees no rows at all); and with RLS disabled the explicit `tenant_id` predicates
 * alone still hold (see the second describe).
 */

const TENANT_TABLES = [
  "campaigns",
  "audiences",
  "templates",
  "template_versions",
  "consent_records",
  "sends",
  "marketing_settings",
  "automations",
  "automation_enrolments",
  "campaign_conversions",
  "short_links",
  "short_link_scans",
  "site_documents",
  "site_live_documents",
  "referral_codes",
  "referrals",
  // the website tables of the sites revamp (all carry tenant_id, RLS enabled + forced)
  "site_images",
  "site_image_consents",
  "site_versions",
  "site_form_settings",
  "site_form_requests",
  "site_assistant_drafts",
  "site_publish_schedules",
  "site_news_posts",
  "site_widget_keys",
  "site_widget_counts",
  "site_widgets",
  "site_coach_asks",
  "site_coach_profiles",
  "site_quote_asks",
  "site_downloads",
  "site_branded_apps",
  "site_demo_marks",
  "site_staff_declarations",
];

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let A: TestWorld;
let B: TestWorld;
let campaignId: string;
let audienceId: string;
let templateId: string;
let automationId: string;
let guardianA: string;
/** A guardian in both academies (one global user): B has their email opt-in, A has none. */
let shared: string;

const content = { default: { en: { body: "Hello {{first_name}}" } } };

beforeAll(async () => {
  A = await buildTestWorld("mia");
  B = await buildTestWorld("mib");
  guardianA = (
    await people.createAthlete(draft(A.teams.u10.id) as never, { authData: A.frontDesk })
  ).guardians[0]!.userId;
  const inA = draft(A.teams.u10.id);
  shared = (await people.createAthlete(inA as never, { authData: A.frontDesk })).guardians[0]!
    .userId;
  const sharedInB = (
    await people.createAthlete(draft(B.teams.u10.id, { guardians: inA.guardians }) as never, {
      authData: B.frontDesk,
    })
  ).guardians[0]!.userId;
  // The same person in both academies (identity dedupes by email).
  if (sharedInB !== shared) throw new Error("expected one global user for the shared guardian");
  // Spec 052: staff-typed guardians claim their invite, so their links are active.
  await A.claim(guardianA);
  await A.claim(shared);
  await B.claim(shared);
  const sB = await marketing.marketingSettings({ authData: B.owner });
  await marketing.recordMarketingConsent(
    {
      idempotencyKey: idem(),
      userId: shared,
      channels: ["email"],
      value: "opt_in",
      source: "console_staff",
      textVersion: sB.consentTextVersion,
    },
    { authData: B.owner },
  );
  const s = await marketing.marketingSettings({ authData: A.owner });
  await marketing.recordMarketingConsent(
    {
      idempotencyKey: idem(),
      userId: guardianA,
      channels: ["email"],
      value: "opt_in",
      source: "console_staff",
      textVersion: s.consentTextVersion,
    },
    { authData: A.owner },
  );
  campaignId = (
    await marketing.createCampaign(
      {
        idempotencyKey: idem(),
        name: "A only",
        kind: "bulk",
        audience: emptyAudience(),
        channels: ["email"],
        content,
      },
      { authData: A.owner },
    )
  ).id;
  audienceId = (
    await marketing.createAudience(
      { idempotencyKey: idem(), name: "A families", filters: emptyAudience() },
      { authData: A.owner },
    )
  ).id;
  templateId = (
    await marketing.createMarketingTemplate(
      { idempotencyKey: idem(), name: "A template", channels: ["email"], content },
      { authData: A.owner },
    )
  ).id;
  automationId = (
    await marketing.createAutomation(
      {
        idempotencyKey: idem(),
        name: "A welcome",
        audienceId,
        channels: ["email"],
        content,
        delayDays: 0,
      },
      { authData: A.owner },
    )
  ).id;
});

/** B: A's automation is absent from the list and not found for update / switch on. */
async function expectAutomationHidden() {
  expect((await marketing.automations({ authData: B.owner })).items.map((x) => x.id)).not.toContain(
    automationId,
  );
  expect(
    await code(
      marketing.updateAutomation(
        { idempotencyKey: idem(), automationId, name: "Hijack" },
        { authData: B.owner },
      ),
    ),
  ).toBe("not_found");
  expect(
    await code(
      marketing.setAutomationStatus(
        { idempotencyKey: idem(), automationId, status: "active" },
        { authData: B.owner },
      ),
    ),
  ).toBe("not_found");
  // B can't point its own automation at A's audience either.
  expect(
    await code(
      marketing.createAutomation(
        {
          idempotencyKey: idem(),
          name: "B on A",
          audienceId,
          channels: ["email"],
          content,
          delayDays: 0,
        },
        { authData: B.owner },
      ),
    ),
  ).toBe("invalid_argument");
}

describe("marketing isolation", () => {
  it("list: B sees none of A's campaigns, audiences or templates", async () => {
    expect((await marketing.campaigns({}, { authData: A.owner })).items.map((c) => c.id)).toContain(
      campaignId,
    );
    expect(
      (await marketing.campaigns({}, { authData: B.owner })).items.map((c) => c.id),
    ).not.toContain(campaignId);
    expect((await marketing.audiences({ authData: B.owner })).items.map((x) => x.id)).not.toContain(
      audienceId,
    );
    expect(
      (await marketing.marketingTemplates({ authData: B.owner })).items.map((x) => x.id),
    ).not.toContain(templateId);
  });

  it("get / update / cancel: A's campaign is not found for B", async () => {
    expect(await code(marketing.campaign({ campaignId }, { authData: B.owner }))).toBe("not_found");
    expect(
      await code(
        marketing.updateCampaign(
          { idempotencyKey: idem(), campaignId, version: 1, name: "Hijack" },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        marketing.cancelCampaign(
          { idempotencyKey: idem(), campaignId, version: 1 },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        marketing.updateAudience(
          { idempotencyKey: idem(), audienceId, name: "Hijack" },
          { authData: B.owner },
        ),
      ),
    ).toBe("not_found");
  });

  it("automations: A's automation is invisible and not found for B", async () => {
    expect((await marketing.automations({ authData: A.owner })).items.map((x) => x.id)).toContain(
      automationId,
    );
    await expectAutomationHidden();
  });

  it("consent: A's guardian is not found in B, and B's audiences never include them", async () => {
    expect(
      await code(marketing.personMarketingConsent({ userId: guardianA }, { authData: B.owner })),
    ).toBe("not_found");
    const p = await marketing.previewMarketingAudience(
      { filters: { ...emptyAudience(), userIds: [guardianA] }, channels: ["email"] },
      { authData: B.owner },
    );
    expect(p.recipients).toBe(0);
  });

  it("consent: B's opt-in never makes a person eligible for A's campaign", async () => {
    expect.hasAssertions();
    await expectNotEligibleInA();
  });

  it("RLS is fail-closed: a query without withTenant sees no rows", async () => {
    const orm = await getOrm();
    for (const t of TENANT_TABLES) {
      const rows = await withGlobal(orm, (em) =>
        em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${t}`),
      );
      expect(rows[0]!.n, t).toBe(0);
    }
  });
});

/*
 * The website tables of the sites revamp that no endpoint test reaches from a second academy: the
 * staff asks and profiles, the branded app listing and the demo marks. Academy A has a row in each;
 * B reads none of them, changes none (zero rows touched), and can't write a row naming A (the policy's
 * WITH CHECK refuses it). The SQL is what the service runs, through `withTenant` (RLS on).
 */
describe("marketing isolation, the revamp's website tables", () => {
  const userA = fromPublicId("user", "usr_01m7d83xkseyprz5gv30ym0v24");
  const rows: { table: string; insert: string; params: (t: string) => unknown[]; touch: string }[] =
    [
      {
        table: "site_coach_asks",
        insert: `INSERT INTO site_coach_asks (tenant_id, user_id, staff_ref, asked_by) VALUES (?::uuid, ?::uuid, 'stf_abcdef12', ?::uuid)`,
        params: (t) => [t, userA, userA],
        touch: `UPDATE site_coach_asks SET times = 9`,
      },
      {
        table: "site_coach_profiles",
        insert: `INSERT INTO site_coach_profiles (tenant_id, user_id, bio) VALUES (?::uuid, ?::uuid, 'A bio')`,
        params: (t) => [t, userA],
        touch: `UPDATE site_coach_profiles SET bio = 'Hijacked'`,
      },
      {
        table: "site_staff_declarations",
        insert: `INSERT INTO site_staff_declarations (tenant_id, confirmed_by) VALUES (?::uuid, ?::uuid)`,
        params: (t) => [t, userA],
        touch: `UPDATE site_staff_declarations SET times = 9`,
      },
      {
        table: "site_branded_apps",
        insert: `INSERT INTO site_branded_apps (tenant_id, status, name, updated_at) VALUES (?::uuid, 'in_review', 'A app', now())`,
        params: (t) => [t],
        touch: `UPDATE site_branded_apps SET name = 'Hijacked'`,
      },
      {
        table: "site_demo_marks",
        insert: `INSERT INTO site_demo_marks (tenant_id, subject, verified, updated_at) VALUES (?::uuid, 'academy', true, now())`,
        params: (t) => [t],
        touch: `UPDATE site_demo_marks SET verified = false`,
      },
    ];

  it("B reads none of A's rows, changes none, deletes none and can't write one naming A", async () => {
    const orm = await getOrm();
    const a = fromPublicId("tenant", A.tenantId);
    for (const r of rows) {
      await withTenant(orm, { tenantID: A.tenantId }, (em) => em.execute(r.insert, r.params(a)));
      const count = (tenant: string) =>
        withTenant(orm, { tenantID: tenant }, async (em) => {
          const [c] = await em.execute<{ n: number }[]>(
            `SELECT count(*)::int AS n FROM ${r.table}`,
          );
          return c!.n;
        });
      expect(await count(A.tenantId), `${r.table} (A)`).toBe(1);
      expect(await count(B.tenantId), `${r.table} (B)`).toBe(0);
      const touched = await withTenant(orm, { tenantID: B.tenantId }, async (em) => {
        const u = (await em.execute(r.touch)) as unknown as { affectedRows?: number };
        const d = (await em.execute(`DELETE FROM ${r.table}`)) as unknown as {
          affectedRows?: number;
        };
        return (u.affectedRows ?? 0) + (d.affectedRows ?? 0);
      });
      expect(touched, `${r.table} (B writes)`).toBe(0);
      // A row naming A, written from B's transaction: refused by the policy.
      await expect(
        withTenant(orm, { tenantID: B.tenantId }, (em) => em.execute(r.insert, r.params(a))),
        `${r.table} (B inserts for A)`,
      ).rejects.toThrow();
      expect(await count(A.tenantId), `${r.table} (A still)`).toBe(1);
      await withTenant(orm, { tenantID: A.tenantId }, (em) => em.execute(`DELETE FROM ${r.table}`));
    }
  });
});

/** The shared guardian is a recipient in A, but A has no opt-in of theirs: nothing reachable. */
async function expectNotEligibleInA() {
  const filters = { ...emptyAudience(), userIds: [shared] };
  // Control: in B (where they opted in) the same person is reachable by email.
  const inB = await marketing.previewMarketingAudience(
    { filters, channels: ["email"] },
    { authData: B.owner },
  );
  expect(inB.reachable.email ?? 0).toBe(1);

  const inA = await marketing.previewMarketingAudience(
    { filters, channels: ["email"] },
    { authData: A.owner },
  );
  expect(inA.recipients).toBe(1);
  expect(inA.reachable.email ?? 0).toBe(0);
  expect(inA.excludedNoConsent.email ?? 0).toBe(1);

  const view = await marketing.personMarketingConsent({ userId: shared }, { authData: A.owner });
  expect(view.channels.find((c) => c.channel === "email")!.value).not.toBe("opt_in");
  expect(view.history).toEqual([]);

  // Scheduling a single send to them in A is refused: no one reachable (the dispatcher's
  // evaluation is the same `evaluate`).
  const c = await marketing.createCampaign(
    {
      idempotencyKey: idem(),
      name: "A to shared",
      kind: "single",
      audience: filters,
      channels: ["email"],
      content,
    },
    { authData: A.owner },
  );
  expect(
    await code(
      marketing.scheduleCampaign(
        {
          idempotencyKey: idem(),
          campaignId: c.id,
          version: c.version,
          schedule: { kind: "now" },
        },
        { authData: A.owner },
      ),
    ),
  ).toBe("failed_precondition");

  const overview = await marketing.marketingOverview({ authData: A.owner });
  expect(overview.consentedRecipients.email ?? 0).toBe(1); // guardianA only, never `shared`
}

/*
 * The application layer on its own (the settings pattern, PR #8). Encore's build cluster
 * connects as a superuser, where RLS is skipped unless the session is confined; this proves
 * isolation does not rest on RLS alone. For the duration of the test RLS is DISABLED on
 * marketing's tenant tables (as the owning role, through Encore's own pool), so only the
 * explicit `tenant_id` predicates stand between A and B. Test files run one at a time
 * (`fileParallelism: false`); RLS is restored in `finally`.
 *
 * Disabling RLS needs the table owner or a superuser: it runs in Encore's build cluster; local
 * `encore test` connects as a non-owner service role, so it is skipped locally — the source
 * guard always runs.
 */
describe("marketing isolation, application layer alone (RLS disabled)", () => {
  const notOwner = (e: unknown) => /must be owner|42501/.test(String((e as Error)?.message ?? e));

  /** false when this connection may not disable RLS (nothing was changed). */
  async function withoutRls(fn: () => Promise<void>): Promise<boolean> {
    try {
      await db.rawExec(`ALTER TABLE ${TENANT_TABLES[0]} DISABLE ROW LEVEL SECURITY`);
    } catch (e) {
      if (notOwner(e)) return false;
      throw e;
    }
    try {
      for (const t of TENANT_TABLES.slice(1))
        await db.rawExec(`ALTER TABLE ${t} DISABLE ROW LEVEL SECURITY`);
      await fn();
    } finally {
      for (const t of TENANT_TABLES) await db.rawExec(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY`);
    }
    return true;
  }

  it("source guard: every statement on a tenant table binds tenant_id", () => {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const files = readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
    const offenders: string[] = [];
    let statements = 0;
    for (const f of files) {
      const src = readFileSync(path.join(dir, f), "utf8");
      // Every SQL literal (template strings) that reads or writes a tenant table.
      for (const m of src.matchAll(/`([^`]*)`/g)) {
        const sql = m[1]!;
        if (!/\b(SELECT|INSERT|UPDATE|DELETE)\b/i.test(sql)) continue;
        const hit = TENANT_TABLES.find((t) =>
          new RegExp(`\\b(FROM|JOIN|INTO|UPDATE)\\s+${t}\\b`, "i").test(sql),
        );
        if (!hit) continue;
        statements++;
        const line = `${f}: ${sql.replace(/\s+/g, " ").slice(0, 100)}`;
        // The value is bound from AuthData / the job's tenant, never read back from the session.
        if (/current_setting/.test(sql)) offenders.push(line);
        // template_versions is isolated via template_id FK, not direct tenant_id
        else if (hit === "template_versions") continue;
        else if (
          /^\s*INSERT\b/i.test(sql) ? !/\btenant_id\b/.test(sql) : !/tenant_id\s*=\s*\?/.test(sql)
        )
          offenders.push(line);
      }
    }
    expect(offenders).toEqual([]);
    expect(statements).toBeGreaterThan(40); // the scan found the service's SQL
  });

  it("B still gets none of A's rows, and B's opt-in still counts for nothing in A", async (ctx) => {
    const ran = await withoutRls(async () => {
      const orm = await getOrm();
      // The control: with RLS off, an unfiltered read in B's tenant does see A's rows.
      const [all] = await withTenant(orm, { tenantID: B.tenantId }, (em) =>
        em.execute<{ n: string }[]>(`SELECT count(*)::text AS n FROM consent_records`),
      );
      const [own] = await withTenant(orm, { tenantID: B.tenantId }, (em) =>
        em.execute<{ n: string }[]>(
          `SELECT count(*)::text AS n FROM consent_records WHERE tenant_id = ?::uuid`,
          [fromPublicId("tenant", B.tenantId)],
        ),
      );
      expect(Number(all!.n)).toBeGreaterThan(Number(own!.n));

      expect(
        (await marketing.campaigns({}, { authData: B.owner })).items.map((c) => c.id),
      ).not.toContain(campaignId);
      expect(
        (await marketing.audiences({ authData: B.owner })).items.map((x) => x.id),
      ).not.toContain(audienceId);
      expect(
        (await marketing.marketingTemplates({ authData: B.owner })).items.map((x) => x.id),
      ).not.toContain(templateId);
      expect(await code(marketing.campaign({ campaignId }, { authData: B.owner }))).toBe(
        "not_found",
      );
      expect(
        await code(
          marketing.updateCampaign(
            { idempotencyKey: idem(), campaignId, version: 1, name: "Hijack" },
            { authData: B.owner },
          ),
        ),
      ).toBe("not_found");
      expect(
        await code(
          marketing.updateAudience(
            { idempotencyKey: idem(), audienceId, name: "Hijack" },
            { authData: B.owner },
          ),
        ),
      ).toBe("not_found");
      const bOverview = await marketing.marketingOverview({ authData: B.owner });
      expect(bOverview.latest.map((c) => c.id)).not.toContain(campaignId);
      await expectAutomationHidden();

      await expectNotEligibleInA();
    });
    if (!ran) ctx.skip(); // this connection can't disable RLS (not the owner; see above)
  });
});
