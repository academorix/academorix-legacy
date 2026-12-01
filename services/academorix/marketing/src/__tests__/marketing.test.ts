import type { IncomingMessage, ServerResponse } from "node:http";
import { emptyAudience, type AudienceFilters, type MarketingContent } from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { marketing, notifications, people, settings } from "~encore/clients";

import { authAs, grant, idem } from "#lib/testing";
import { runExportJob } from "../../../../platform/files/src/__tests__/export-testing";
import { sha256Hex } from "@academorix/backend-kit/token-crypto";
import {
  buildTestWorld,
  draft,
  recipientMarketingConsent,
  type TestWorld,
} from "../../../people/src/__tests__/testing";
import { unsubscribe, unsubscribeByToken } from "../modules/consent/actions/api-consent.action";
import { dispatchTenant } from "../modules/campaigns/services/campaigns.service";
import { getOrm } from "../database/orm";

/*
 * Marketing Phase 1 end to end through the real endpoints (synthetic AuthData, no secrets, no
 * network): audiences exclude minors (Property 2), consent gates every send in both layers
 * (Property 1), opt-outs are appended and effective (Property 3), one delivery per recipient ×
 * channel however often the dispatcher runs (Property 5), approval by another member
 * (Property 6), cancel before send, settings bounds, the personalisation allow-list
 * (Property 13), test sends to the requester only, and permissions.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const until = async <T>(fn: () => Promise<T>, ok: (v: T) => boolean, tries = 50): Promise<T> => {
  let v = await fn();
  for (let i = 0; i < tries && !ok(v); i++) {
    await new Promise((r) => setTimeout(r, 100));
    v = await fn();
  }
  return v;
};

const content: MarketingContent = {
  default: {
    en: {
      subject: "Open day, {{first_name}}",
      title: "Open day",
      body: "Join us at {{academy_name}} on Saturday.",
    },
    ar: {
      subject: "يوم مفتوح",
      title: "يوم مفتوح",
      body: "انضموا إلينا في {{academy_name}} يوم السبت.",
    },
  },
};

let W: TestWorld;
let guardian: string; // Mona — guardian of a U10 child (language ar, has a phone)
let guardian2: string; // a second guardian (U12)
let adult: string; // an athlete aged 20 with their own login
let minorLogin: string; // a 15-year-old athlete's own login
let coach: ReturnType<typeof authAs>;

const audience = (over: Partial<AudienceFilters> = {}): AudienceFilters => ({
  ...emptyAudience(),
  ...over,
});

/**
 * ACA-2584 (CTO ruling, FIG-88): an opt-in is the person's own (staff can't record one any more);
 * staff still record an opt-out the person asked for. Answers the staff view of the person.
 */
async function consent(userId: string, channels: string[], value: "opt_in" | "opt_out" = "opt_in") {
  if (value === "opt_in") {
    await recipientMarketingConsent(W, userId, channels);
    return marketing.personMarketingConsent({ userId }, { authData: W.owner });
  }
  const s = await marketing.marketingSettings({ authData: W.owner });
  return marketing.recordMarketingConsent(
    {
      idempotencyKey: idem(),
      userId,
      channels,
      value,
      source: "console_staff",
      textVersion: s.consentTextVersion,
      evidence: "Asked by phone",
    },
    { authData: W.owner },
  );
}

beforeAll(async () => {
  W = await buildTestWorld("mkt");
  const kid = await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.frontDesk });
  guardian = kid.guardians[0]!.userId;
  const kid2 = await people.createAthlete(
    draft(W.teams.u12.id, {
      athlete: {
        firstName: "Lina",
        lastName: "Saeed",
        dateOfBirth: "2015-01-05",
        gender: "female",
      },
    }) as never,
    {
      authData: W.frontDesk,
    },
  );
  guardian2 = kid2.guardians[0]!.userId;
  // Spec 052: staff-typed guardians claim their invite, so their links are active.
  await W.claim(guardian);
  await W.claim(guardian2);
  const grown = await people.createAthlete(
    draft(null, {
      athlete: { firstName: "Omar", lastName: "Khalid", dateOfBirth: "2006-02-01", gender: "male" },
      guardians: [],
    }) as never,
    { authData: W.frontDesk },
  );
  adult = newPublicId("user");
  await people.linkAthleteLogin(
    { athleteId: grown.athlete.id, userId: adult },
    { authData: W.owner },
  );
  const teen = await people.createAthlete(
    draft(W.teams.swim.id, {
      athlete: { firstName: "Sami", lastName: "Teen", dateOfBirth: "2011-06-01", gender: "male" },
    }) as never,
    { authData: W.frontDesk },
  );
  minorLogin = newPublicId("user");
  await people.linkAthleteLogin(
    { athleteId: teen.athlete.id, userId: minorLogin },
    { authData: W.owner },
  );
  coach = W.coach;
});

describe("audiences (Property 2, 2.2)", () => {
  it("resolves guardians and adult athletes only — never a minor's own login", async () => {
    const p = await marketing.previewMarketingAudience(
      { filters: audience(), channels: ["in_app", "email"] },
      { authData: W.owner },
    );
    expect(p.byPersona.adult_athlete).toBeGreaterThanOrEqual(1);
    expect(p.byPersona.guardian).toBeGreaterThanOrEqual(2);
    // Nobody consented yet: everyone is excluded for missing consent, nobody is reachable.
    expect(p.reachable.in_app ?? 0).toBe(0);
    expect(p.excludedNoConsent.in_app).toBe(p.recipients);
    const single = await marketing.previewMarketingAudience(
      { filters: audience({ userIds: [minorLogin] }), channels: ["in_app"] },
      { authData: W.owner },
    );
    expect(single.recipients).toBe(0);
  });

  it("filters by team and persona", async () => {
    const p = await marketing.previewMarketingAudience(
      {
        filters: audience({ teamIds: [W.teams.u12.id], personas: ["guardian"] }),
        channels: ["in_app"],
      },
      { authData: W.owner },
    );
    expect(p.recipients).toBe(1);
    expect(p.description).toContain("U12 Girls");
  });

  it("saves a named audience with its count", async () => {
    const a = await marketing.createAudience(
      {
        idempotencyKey: idem(),
        name: "U10 families",
        filters: audience({ teamIds: [W.teams.u10.id] }),
      },
      { authData: W.owner },
    );
    expect(a.lastCount).toBe(1);
    const list = await marketing.audiences({ authData: W.owner });
    expect(list.items.map((x) => x.id)).toContain(a.id);
  });
});

describe("consent ledger (Property 1, 3; 6.6, 6.7)", () => {
  it("records the person's own opt-in with source, text version and actor; refuses minors", async () => {
    // ACA-2584 (CTO ruling, FIG-88): this test used to record the opt-in as staff capture
    // (`console_staff`); staff can't give marketing consent any more, so the person opts in.
    const v = await consent(guardian, ["in_app", "email", "sms"]);
    expect(v.channels.find((c) => c.channel === "in_app")?.value).toBe("opt_in");
    expect(v.history[0]).toMatchObject({ source: "mobile_self", value: "opt_in" });
    expect(v.history[0]!.actorName).toBeTruthy();
    expect(v.history[0]!.textVersion).toBeTruthy();
    expect(await code(consent(minorLogin, ["email"]))).toBe("failed_precondition");
  });

  it("staff can't record an opt-in for anyone; a stop request they record is kept (ACA-2584)", async () => {
    const s = await marketing.marketingSettings({ authData: W.owner });
    expect(
      await code(
        marketing.recordMarketingConsent(
          {
            idempotencyKey: idem(),
            userId: guardian2,
            channels: ["email"],
            value: "opt_in",
            source: "console_staff",
            textVersion: s.consentTextVersion,
          },
          { authData: W.owner },
        ),
      ),
    ).toBe("permission_denied");
    const out = await consent(guardian2, ["email"], "opt_out");
    expect(out.history[0]).toMatchObject({ source: "console_staff", value: "opt_out" });
  });

  it("is append-only (the database refuses UPDATE and DELETE)", async () => {
    const orm = await getOrm();
    const err = await code(
      withTenant(orm, { tenantID: W.tenantId }, (em) =>
        em.execute(`UPDATE consent_records SET value = 'opt_in'`),
      ),
    );
    expect(err).toBe("P0001"); // raise_exception from the append-only trigger
    const del = await code(
      withTenant(orm, { tenantID: W.tenantId }, (em) => em.execute(`DELETE FROM consent_records`)),
    );
    expect(del).toBe("P0001");
    const n = await withTenant(orm, { tenantID: W.tenantId }, (em) =>
      em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM consent_records`),
    );
    expect(n[0]!.n).toBeGreaterThan(0);
  });

  it("refuses an opt-in against an outdated consent text", async () => {
    // ACA-2584: the opt-in is the person's own now (staff capture was this test's path before).
    expect(
      await code(
        marketing.setMyMarketingConsent(
          { idempotencyKey: idem(), channel: "email", value: "opt_in", textVersion: "1999-01-v0" },
          { authData: W.guardianAuth(guardian2) },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("lets a recipient manage their own consent; a minor can't opt in", async () => {
    const mine = await marketing.myMarketingConsent({
      authData: W.guardianAuth(guardian2, "Lina's mum"),
    });
    const after = await marketing.setMyMarketingConsent(
      {
        idempotencyKey: idem(),
        channel: "in_app",
        value: "opt_in",
        textVersion: mine.consentText.version,
      },
      { authData: W.guardianAuth(guardian2, "Lina's mum") },
    );
    expect(after.channels.find((c) => c.channel === "in_app")?.value).toBe("opt_in");
    expect(
      await code(
        marketing.setMyMarketingConsent(
          {
            idempotencyKey: idem(),
            channel: "in_app",
            value: "opt_in",
            textVersion: mine.consentText.version,
          },
          {
            authData: authAs({
              tenantID: W.tenantId,
              grants: [grant("athlete", W.rootPath)],
              userID: minorLogin,
            }),
          },
        ),
      ),
    ).toBe("failed_precondition");
  });
});

describe("templates and settings (Property 13; 6.5, 7.1)", () => {
  it("refuses a template with a field outside the allow-list", async () => {
    expect(
      await code(
        marketing.createMarketingTemplate(
          {
            idempotencyKey: idem(),
            name: "Birthday",
            channels: ["email"],
            content: { default: { en: { body: "Happy birthday {{child_first_name}}" } } },
          },
          { authData: W.owner },
        ),
      ),
    ).toBe("invalid_argument");
    const t = await marketing.createMarketingTemplate(
      { idempotencyKey: idem(), name: "Open day", channels: ["email", "in_app"], content },
      { authData: W.owner },
    );
    expect(t.name).toBe("Open day");
  });

  it("keeps quiet hours and the cap inside legal bounds", async () => {
    const s = await marketing.marketingSettings({ authData: W.owner });
    expect(s.quietHours).toEqual({ start: "21:00", end: "08:00" });
    expect(s.frequencyCap).toBe(3);
    expect(
      await code(
        marketing.updateMarketingSettings(
          {
            idempotencyKey: idem(),
            version: s.version,
            quietHours: { start: "23:00", end: "06:00" },
          },
          { authData: W.owner },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        marketing.updateMarketingSettings(
          { idempotencyKey: idem(), version: s.version, frequencyCap: 9 },
          { authData: W.owner },
        ),
      ),
    ).toBe("invalid_argument");
  });

  it("refuses the consent and delivery keys through the generic settings write", async () => {
    for (const [key, value] of [
      ["marketing.consentText", { en: "Changed", ar: "تغيّر" }],
      ["marketing.consentTextVersion", "forged"],
      ["marketing.frequencyCap", 1000],
    ] as const)
      expect(
        await code(
          settings.putValue(
            { idempotencyKey: idem(), scope: "tenant", key, value },
            { authData: W.owner },
          ),
        ),
      ).toBe("permission_denied");
  });

  it("stores settings in the Settings Service and moves a former marketing_settings row (S.73)", async () => {
    const s = await marketing.marketingSettings({ authData: W.owner });
    const saved = await marketing.updateMarketingSettings(
      { idempotencyKey: idem(), version: s.version, emailFromName: "Elite Academy" },
      { authData: W.owner },
    );
    expect(saved.emailFromName).toBe("Elite Academy");
    expect(saved.version).toBeGreaterThan(s.version);
    const stored = await settings.effectiveValue(
      { key: "marketing.emailFromName", scope: "tenant" },
      { authData: W.owner },
    );
    expect(stored).toMatchObject({ value: "Elite Academy", source: "tenant" });

    // A row written before the move: read once, it lands in Setting Values and is gone here.
    const orm = await getOrm();
    await withTenant(orm, { tenantID: W.tenantId }, (em) =>
      em.execute(
        `INSERT INTO marketing_settings (tenant_id, "values", version, updated_by, updated_at)
         VALUES (?::uuid, ?::jsonb, 4, NULL, now())`,
        [fromPublicId("tenant", W.tenantId), JSON.stringify({ frequencyCap: 2 })],
      ),
    );
    const moved = await marketing.marketingSettings({ authData: W.owner });
    expect(moved.frequencyCap).toBe(2);
    expect(moved.emailFromName).toBe("Elite Academy");
    const left = await withTenant(orm, { tenantID: W.tenantId }, (em) =>
      em.execute<{ n: string }[]>(
        `SELECT count(*)::text AS n FROM marketing_settings WHERE tenant_id = ?::uuid`,
        [fromPublicId("tenant", W.tenantId)],
      ),
    );
    expect(left[0]!.n).toBe("0");
    await marketing.updateMarketingSettings(
      { idempotencyKey: idem(), version: moved.version, frequencyCap: 3 },
      { authData: W.owner },
    );
  });
});

/** Quiet hours off for the send tests: a window that excludes nothing near "now" is not legal,
 * so tests dispatch with an explicit time outside 21:00–08:00 Dubai. */
const DAYTIME = () => {
  const d = new Date();
  d.setUTCHours(8, 0, 0, 0); // 12:00 Dubai
  if (d.getTime() < Date.now()) d.setUTCDate(d.getUTCDate() + 1);
  return d;
};

describe("campaigns (Property 1, 5, 6; 2.4–2.8)", () => {
  it("sends only to consented recipients, once per recipient × channel", async () => {
    const c = await marketing.createCampaign(
      {
        idempotencyKey: idem(),
        name: "Open day",
        kind: "bulk",
        audience: audience(),
        channels: ["in_app", "push"],
        content,
      },
      { authData: W.owner },
    );
    expect(c.state).toBe("draft");
    const at = DAYTIME();
    const s = await marketing.scheduleCampaign(
      {
        idempotencyKey: idem(),
        campaignId: c.id,
        version: c.version,
        schedule: { kind: "at", at: at.toISOString() },
      },
      { authData: W.owner },
    );
    expect(s.state).toBe("scheduled");
    // guardian (staff capture) + guardian2 (self) consented to in_app; push consent only for guardian.
    expect(s.recipients).toBe(2);
    const later = new Date(at.getTime() + 60_000);
    await dispatchTenant(W.tenantId, later);
    await dispatchTenant(W.tenantId, later); // re-run: no second send
    const r = await until(
      () => marketing.campaignResults({ campaignId: c.id }, { authData: W.owner }),
      (x) => (x.results.byChannel.in_app?.delivered ?? 0) >= 2,
    );
    expect(r.results.byChannel.in_app?.delivered).toBe(2);
    const inbox = await notifications.notifications({}, { authData: W.guardianAuth(guardian2) });
    const mine = inbox.items.filter((n) => n.category === "marketing");
    expect(mine).toHaveLength(1);
    // In the recipient's language (the guardian chose Arabic), with the preference line (6.2).
    expect(mine[0]!.body).toContain("انضموا إلينا في mkt academy");
    expect(mine[0]!.body).toContain("إعدادات الإشعارات");
    const done = await marketing.campaign({ campaignId: c.id }, { authData: W.owner });
    expect(done.state).toBe("sent");
    // The send ran as the sender's background job, closed once it finished (20.14).
    const jobs = await notifications.backgroundJobs({ authData: W.owner });
    const job = jobs.items.find((j) => j.kind === "bulk_send" && j.label === "Open day");
    expect(job?.status).toBe("done");
    // The adult athlete never consented: no row for them at all.
    expect(r.recent.some((x) => x.recipientName === "Omar Khalid")).toBe(false);
  });

  it("holds a campaign above the threshold for another member's approval (Property 6)", async () => {
    const s = await marketing.marketingSettings({ authData: W.owner });
    await marketing.updateMarketingSettings(
      { idempotencyKey: idem(), version: s.version, approvalThreshold: 1 },
      { authData: W.owner },
    );
    const c = await marketing.createCampaign(
      {
        idempotencyKey: idem(),
        name: "Camp",
        kind: "bulk",
        audience: audience(),
        channels: ["in_app"],
        content,
      },
      { authData: W.owner },
    );
    const at = DAYTIME();
    const held = await marketing.scheduleCampaign(
      {
        idempotencyKey: idem(),
        campaignId: c.id,
        version: c.version,
        schedule: { kind: "at", at: at.toISOString() },
      },
      { authData: W.owner },
    );
    expect(held.state).toBe("awaiting_approval");
    await dispatchTenant(W.tenantId, new Date(at.getTime() + 60_000));
    expect(
      (await marketing.campaignResults({ campaignId: c.id }, { authData: W.owner })).results.sent,
    ).toBe(0);
    expect(
      await code(
        marketing.approveCampaign(
          { idempotencyKey: idem(), campaignId: c.id, version: held.version },
          { authData: W.owner },
        ),
      ),
    ).toBe("permission_denied");
    expect(held.can.approve).toBe(false);
    const ok = await marketing.approveCampaign(
      { idempotencyKey: idem(), campaignId: c.id, version: held.version },
      { authData: W.admin },
    );
    expect(ok.state).toBe("scheduled");
    expect(ok.approvedByName).toBeTruthy();
    const s2 = await marketing.marketingSettings({ authData: W.owner });
    await marketing.updateMarketingSettings(
      { idempotencyKey: idem(), version: s2.version, approvalThreshold: 200 },
      { authData: W.owner },
    );
  });

  it("sends nothing for a campaign cancelled before its send time (2.8)", async () => {
    const c = await marketing.createCampaign(
      {
        idempotencyKey: idem(),
        name: "Later",
        kind: "bulk",
        audience: audience(),
        channels: ["in_app"],
        content,
      },
      { authData: W.owner },
    );
    const at = new Date(DAYTIME().getTime() + 2 * 86_400_000);
    const s = await marketing.scheduleCampaign(
      {
        idempotencyKey: idem(),
        campaignId: c.id,
        version: c.version,
        schedule: { kind: "at", at: at.toISOString() },
      },
      { authData: W.owner },
    );
    const x = await marketing.cancelCampaign(
      { idempotencyKey: idem(), campaignId: c.id, version: s.version },
      { authData: W.owner },
    );
    expect(x.state).toBe("cancelled");
    await dispatchTenant(W.tenantId, new Date(at.getTime() + 60_000));
    expect(
      (await marketing.campaignResults({ campaignId: c.id }, { authData: W.owner })).results
        .recipients,
    ).toBe(0);
  });

  it("a single send reaches the named household only, still consent-checked (2.9)", async () => {
    const c = await marketing.createCampaign(
      {
        idempotencyKey: idem(),
        name: "Just Mona",
        kind: "single",
        audience: audience({ userIds: [guardian, adult] }),
        channels: ["in_app"],
        content,
      },
      { authData: W.owner },
    );
    const at = DAYTIME();
    const s = await marketing.scheduleCampaign(
      {
        idempotencyKey: idem(),
        campaignId: c.id,
        version: c.version,
        schedule: { kind: "at", at: at.toISOString() },
      },
      { authData: W.owner },
    );
    expect(s.recipients).toBe(1); // the adult has no consent
    expect(s.audienceLabel).toBe("Household");
  });

  it("test sends go to the requester only (2.4)", async () => {
    const c = await marketing.createCampaign(
      {
        idempotencyKey: idem(),
        name: "Test me",
        kind: "bulk",
        audience: audience(),
        channels: ["in_app"],
        content,
      },
      { authData: W.owner },
    );
    const t = await marketing.testSendCampaign(
      { idempotencyKey: idem(), campaignId: c.id, channels: ["in_app", "sms"], locale: "en" },
      { authData: W.owner },
    );
    expect(t.results.find((r) => r.channel === "in_app")?.status).toBe("sent");
    expect(t.results.find((r) => r.channel === "sms")?.status).toBe("skipped");
    const ownerInbox = await notifications.notifications({}, { authData: W.owner });
    expect(ownerInbox.items.some((n) => n.title.startsWith("[Test]"))).toBe(true);
    const familyInbox = await notifications.notifications(
      {},
      { authData: W.guardianAuth(guardian) },
    );
    expect(familyInbox.items.some((n) => n.title.startsWith("[Test]"))).toBe(false);
  });
});

/** Calls a raw endpoint's handler with a bodiless request and collects the status and body. */
async function rawCall(
  handler: (req: IncomingMessage, resp: ServerResponse) => unknown,
  method: string,
  url: string,
) {
  const req = Object.assign((async function* () {})(), {
    method,
    url,
    headers: { host: "api.test" },
  }) as unknown as IncomingMessage;
  const out = { status: 0, body: "" };
  const resp = {
    statusCode: 0,
    setHeader() {
      return resp;
    },
    end(body?: string) {
      out.status = resp.statusCode;
      out.body = body ?? "";
    },
  } as unknown as ServerResponse & { statusCode: number };
  await handler(req, resp);
  return out;
}

describe("unsubscribe (Property 3; 6.3)", () => {
  it("a one-click link appends an opt-out that the next evaluation honours", async () => {
    const c = await marketing.createCampaign(
      {
        idempotencyKey: idem(),
        name: "Email news",
        kind: "bulk",
        audience: audience({ userIds: [guardian] }),
        channels: ["email"],
        content,
      },
      { authData: W.owner },
    );
    const at = DAYTIME();
    await marketing.scheduleCampaign(
      {
        idempotencyKey: idem(),
        campaignId: c.id,
        version: c.version,
        schedule: { kind: "at", at: at.toISOString() },
      },
      { authData: W.owner },
    );
    await dispatchTenant(W.tenantId, new Date(at.getTime() + 60_000));
    // The emailed token is only stored hashed; plant a known one on the send to follow the link.
    const token = `${W.tenantId}.${newPublicId("event")}`;
    await withTenant(await getOrm(), { tenantID: W.tenantId }, (em) =>
      em.execute(`UPDATE sends SET unsubscribe_hash = ? WHERE campaign_id = ?`, [
        sha256Hex(token),
        fromPublicId("campaign", c.id),
      ]),
    );
    // ACA-2199: a mail scanner's GET (twice) and a link preview's HEAD change nothing; other methods are refused.
    for (const method of ["GET", "GET", "HEAD", "PUT", "DELETE"]) {
      const r = await rawCall(unsubscribe, method, `/marketing/unsubscribe/${token}`);
      expect(r.status).toBe(method === "GET" ? 200 : 405);
      expect(method !== "GET" || r.body.includes(`<form method="post">`)).toBe(true);
    }
    const before = await marketing.personMarketingConsent(
      { userId: guardian },
      { authData: W.owner },
    );
    expect(before.channels.find((x) => x.channel === "email")?.value).not.toBe("opt_out");
    // The page's button (and the List-Unsubscribe one-click) is the POST: that one opts out.
    expect((await rawCall(unsubscribe, "POST", `/marketing/unsubscribe/${token}`)).status).toBe(
      200,
    );
    expect(await unsubscribeByToken(token)).toBe("done");
    expect(await unsubscribeByToken(`${W.tenantId}.nope`)).toBe("unknown");
    const v = await marketing.personMarketingConsent({ userId: guardian }, { authData: W.owner });
    expect(v.channels.find((x) => x.channel === "email")?.value).toBe("opt_out");
    expect(v.history[0]).toMatchObject({ source: "link", value: "opt_out", actorName: null });
    const p = await marketing.previewMarketingAudience(
      { filters: audience({ userIds: [guardian] }), channels: ["email"] },
      { authData: W.owner },
    );
    expect(p.reachable.email ?? 0).toBe(0);
  });
});

const welcome: MarketingContent = {
  default: {
    en: { subject: "Welcome", title: "Welcome", body: "Welcome to {{academy_name}}." },
    ar: { subject: "أهلاً بكم", title: "أهلاً بكم", body: "أهلاً بكم في {{academy_name}}." },
  },
};

describe("automations (S.2: joins audience → wait → message)", () => {
  it("messages only people who join after it is switched on, once, after the wait", async () => {
    const aud = await marketing.createAudience(
      {
        idempotencyKey: idem(),
        name: "All guardians",
        filters: audience({ personas: ["guardian"] }),
      },
      { authData: W.owner },
    );
    const draftA = await marketing.createAutomation(
      {
        idempotencyKey: idem(),
        name: "Welcome new families",
        audienceId: aud.id,
        channels: ["in_app"],
        content: welcome,
        delayDays: 1,
      },
      { authData: W.owner },
    );
    expect(draftA.status).toBe("draft");
    expect(draftA.can.activate).toBe(true);
    expect(
      await code(
        marketing.setAutomationStatus(
          { idempotencyKey: idem(), automationId: draftA.id, status: "paused" },
          { authData: W.owner },
        ),
      ),
    ).toBe("failed_precondition");

    const t0 = DAYTIME();
    await dispatchTenant(W.tenantId, t0); // a draft enrols nobody
    const on = await marketing.setAutomationStatus(
      { idempotencyKey: idem(), automationId: draftA.id, status: "active" },
      { authData: W.owner },
    );
    expect(on.status).toBe("active");
    expect(on.enrolled).toBe(0);
    // First look: everyone already in the audience is recorded, never messaged.
    await dispatchTenant(W.tenantId, t0);

    // A new family (a fresh guardian email) joins the audience.
    const kid = await people.createAthlete(draft(W.teams.u10.id) as never, {
      authData: W.frontDesk,
    });
    const joiner = kid.guardians[0]!.userId;
    await W.claim(joiner);
    await consent(joiner, ["in_app"]);

    const t1 = new Date(t0.getTime() + 6 * 60_000);
    await dispatchTenant(W.tenantId, t1); // the joiner is enrolled, due in a day
    const waiting = (await marketing.automations({ authData: W.owner })).items.find(
      (x) => x.id === draftA.id,
    )!;
    expect(waiting.enrolled).toBe(1);
    expect(waiting.waiting).toBe(1);

    // A longer wait re-times people still waiting: a day later nothing has gone out.
    await marketing.updateAutomation(
      { idempotencyKey: idem(), automationId: draftA.id, delayDays: 2 },
      { authData: W.owner },
    );
    await dispatchTenant(W.tenantId, new Date(t1.getTime() + 86_400_000 + 60_000));
    const stillWaiting = (await marketing.automations({ authData: W.owner })).items.find(
      (x) => x.id === draftA.id,
    )!;
    expect(stillWaiting.waiting).toBe(1);

    const t2 = new Date(t1.getTime() + 2 * 86_400_000 + 60_000);
    await dispatchTenant(W.tenantId, t2);
    await dispatchTenant(W.tenantId, t2); // re-run: no second message
    const done = await until(
      async () =>
        (await marketing.automations({ authData: W.owner })).items.find((x) => x.id === draftA.id)!,
      (x) => (x.results.byChannel.in_app?.delivered ?? 0) >= 1,
    );
    expect(done.waiting).toBe(0);
    expect(done.results.recipients).toBe(1);
    expect(done.results.byChannel.in_app?.delivered).toBe(1);
    const inbox = await notifications.notifications({}, { authData: W.guardianAuth(joiner) });
    expect(inbox.items.filter((n) => n.category === "marketing")).toHaveLength(1);
    expect(inbox.items.find((n) => n.category === "marketing")!.body).toContain("أهلاً بكم");
    // A guardian who was already in the audience got nothing from the automation.
    const old = await notifications.notifications({}, { authData: W.guardianAuth(guardian2) });
    expect(old.items.some((n) => n.body.includes("أهلاً بكم"))).toBe(false);

    const paused = await marketing.setAutomationStatus(
      { idempotencyKey: idem(), automationId: draftA.id, status: "paused" },
      { authData: W.owner },
    );
    expect(paused.status).toBe("paused");
    expect(paused.can.activate).toBe(true);
    const archived = await marketing.setAutomationStatus(
      { idempotencyKey: idem(), automationId: draftA.id, status: "archived" },
      { authData: W.owner },
    );
    expect(archived.can.edit).toBe(false);
    expect(
      (await marketing.automations({ authData: W.owner })).items.map((x) => x.id),
    ).not.toContain(draftA.id);
  });

  it("refuses bad input and members without marketing.manage", async () => {
    const aud = (await marketing.audiences({ authData: W.owner })).items[0]!;
    const base = {
      idempotencyKey: idem(),
      name: "Bad",
      audienceId: aud.id,
      channels: ["in_app"],
      content,
      delayDays: 1,
    };
    expect(
      await code(marketing.createAutomation({ ...base, delayDays: 91 }, { authData: W.owner })),
    ).toBe("invalid_argument");
    expect(
      await code(
        marketing.createAutomation(
          { ...base, idempotencyKey: idem(), audienceId: newPublicId("audience") },
          { authData: W.owner },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        marketing.createAutomation(
          {
            ...base,
            idempotencyKey: idem(),
            content: { default: { en: { body: "Hi {{child_name}}" } } },
          },
          { authData: W.owner },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        marketing.createAutomation({ ...base, idempotencyKey: idem() }, { authData: W.frontDesk }),
      ),
    ).toBe("permission_denied");
    expect(await code(marketing.automations({ authData: coach }))).toBe("permission_denied");
  });
});

describe("permissions (1.4)", () => {
  it("a member without marketing.view can't read or write marketing", async () => {
    expect(await code(marketing.campaigns({}, { authData: coach }))).toBe("permission_denied");
    expect(await code(marketing.marketingOverview({ authData: coach }))).toBe("permission_denied");
    expect(
      await code(
        marketing.createCampaign(
          {
            idempotencyKey: idem(),
            name: "x",
            kind: "bulk",
            audience: audience(),
            channels: ["email"],
            content,
          },
          { authData: W.frontDesk },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("reports aggregate by month and channel and export CSV without personal data", async () => {
    // The campaigns above were scheduled at DAYTIME(): tomorrow 08:00 UTC once that hour has passed,
    // which on a month's last day is next month. The range runs to that month so it holds them.
    const period = { to: DAYTIME().toISOString().slice(0, 7) };
    const r = await marketing.marketingReport(period, { authData: W.owner });
    expect(r.rows.some((x) => x.channel === "in_app" && x.delivered >= 2)).toBe(true);
    // Row 20.14: the request answers a job; its worker builds the file for the starter.
    const queued = await marketing.marketingReportCsv(period, { authData: W.owner });
    const csv = await runExportJob(W.owner, queued.jobId, () =>
      marketing.runMarketingJob({ jobId: queued.jobId }, { authData: W.owner }),
    );
    if (!csv) throw new Error("the export job made no file");
    expect(csv.content.split("\n")[0]).toBe(
      "month,channel,campaigns,sent,delivered,failed,opened,clicked,unsubscribed,units",
    );
    expect(csv.content).not.toContain("@");
  });
});

describe("the consent ledger list (R1-96)", () => {
  it("lists this academy's recipients newest first, never a minor, and refuses staff without marketing.view", async () => {
    await consent(guardian, ["email"]);
    // A minor's own login may opt out (always allowed): the record exists, the list hides it.
    await marketing.setMyMarketingConsent(
      { idempotencyKey: idem(), channel: "email", value: "opt_out", textVersion: "" },
      {
        authData: authAs({
          tenantID: W.tenantId,
          grants: [grant("athlete", W.rootPath)],
          userID: minorLogin,
        }),
      },
    );
    const page = await marketing.marketingConsentLedger({ limit: 200 }, { authData: W.owner });
    expect(page.items.some((r) => r.userId === guardian)).toBe(true);
    expect(page.items.some((r) => r.userId === minorLogin)).toBe(false);
    const times = page.items.map((r) => r.at);
    expect([...times].sort().reverse()).toEqual(times);
    expect(JSON.stringify(page)).not.toContain("Paper form");
    const one = await marketing.marketingConsentLedger(
      { channel: "email", value: "opt_in", limit: 1 },
      { authData: W.owner },
    );
    expect(one.items.every((r) => r.channel === "email" && r.value === "opt_in")).toBe(true);
    expect(
      await code(marketing.marketingConsentLedger({ channel: "fax" }, { authData: W.owner })),
    ).toBe("invalid_argument");
    for (const raw of [
      "2026-01-01T00:00:00.000Z|x'::uuid); --",
      "not-a-time|00000000-0000-0000-0000-000000000000",
      "2026-01-01T00:00:00.000Z|",
    ]) {
      expect(
        await code(
          marketing.marketingConsentLedger(
            { cursor: Buffer.from(raw).toString("base64url") },
            { authData: W.owner },
          ),
        ),
      ).toBe("invalid_argument");
    }
    expect(await code(marketing.marketingConsentLedger({}, { authData: coach }))).toBe(
      "permission_denied",
    );
  });
});
