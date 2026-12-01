import { emptyAudience, type InAppSpec, type MarketingContent } from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { marketing, notifications, people, tenancy } from "~encore/clients";

import { authAs, grant, idem } from "#lib/testing";
import {
  buildTestWorld,
  draft,
  recipientMarketingConsent,
  type TestWorld,
} from "../../../../../people/src/__tests__/testing";
import { dispatchTenant } from "../services/campaigns.service";
import { getOrm } from "../../../database/orm";

/*
 * In-app messages (row R1-100, ACA-899) through the real endpoints: an in-app campaign is a bulk
 * send on the in-app channel only; a banner reaches a guardian or adult athlete with an in-app
 * opt-in in both layers (never a minor, never staff by default), re-checked at every read, in
 * their language with their own first name — never a child's; the member marks only their own
 * send; staff read counts, never a person; the website bar is public, carries no field and no
 * person, and shows only on a site open to the visitor (the visibility gate: a hidden site is
 * `not_found`, the same answer as a host that isn't a site); another academy sees nothing of it.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

/** The error a call rejects with, as a visitor sees it: code, message and details (null if it resolves). */
const failure = async (p: Promise<unknown>) => {
  try {
    await p;
    return null;
  } catch (e) {
    if (!(e instanceof Error)) return { code: undefined, message: String(e), details: undefined };
    const c = "code" in e ? e.code : undefined;
    const details = "details" in e ? e.details : undefined;
    return { code: c, message: e.message, details };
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

/** Outside quiet hours (21:00–08:00 Dubai): 12:00 Dubai, today or tomorrow. */
const DAYTIME = () => {
  const d = new Date();
  d.setUTCHours(8, 0, 0, 0);
  if (d.getTime() < Date.now()) d.setUTCDate(d.getUTCDate() + 1);
  return d;
};

const WEEK = 7 * 86_400_000;

const bannerCopy: MarketingContent = {
  default: {
    en: { title: "Open day", body: "Hi {{first_name}}, join us at {{academy_name}} on Saturday" },
    ar: {
      title: "يوم مفتوح",
      body: "مرحبًا {{first_name}}، انضموا إلينا في {{academy_name}} يوم السبت",
    },
  },
};

const spec = (over: Partial<InAppSpec> = {}): InAppSpec => ({
  format: "banner",
  startsAt: null,
  endsAt: new Date(Date.now() + 2 * WEEK).toISOString(),
  cta: { label: { en: "Book a place", ar: "احجز مكانًا" }, url: "/schedule" },
  dismissible: true,
  ...over,
});

let W: TestWorld;
let B: TestWorld; // another academy
let guardian: string;
let childFirst: string;
let childLast: string;
let adult: string;
let minorLogin: string;
let academyName: string;
let host: string;

/** ACA-2584 (CTO ruling, FIG-88): an opt-in is the person's own; staff record only an opt-out. */
async function consent(userId: string, value: "opt_in" | "opt_out" = "opt_in") {
  if (value === "opt_in") return recipientMarketingConsent(W, userId, ["in_app"]);
  const s = await marketing.marketingSettings({ authData: W.owner });
  return marketing.recordMarketingConsent(
    {
      idempotencyKey: idem(),
      userId,
      channels: ["in_app"],
      value,
      source: "console_staff",
      textVersion: s.consentTextVersion,
      evidence: "Asked by phone",
    },
    { authData: W.owner },
  );
}

const minorAuth = () =>
  authAs({ tenantID: W.tenantId, grants: [grant("athlete", W.rootPath)], userID: minorLogin });
const adultAuth = () =>
  authAs({ tenantID: W.tenantId, grants: [grant("athlete", W.rootPath)], userID: adult });

/** Create, schedule (12:00 Dubai) and dispatch an in-app campaign; its id. */
async function sendInApp(name: string, inApp: InAppSpec, content: MarketingContent = bannerCopy) {
  const c = await marketing.createCampaign(
    {
      idempotencyKey: idem(),
      name,
      kind: "bulk",
      audience: emptyAudience(),
      channels: ["in_app"],
      content,
      inApp,
    },
    { authData: W.owner },
  );
  expect(c.inApp?.format).toBe(inApp.format);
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
  await dispatchTenant(W.tenantId, new Date(at.getTime() + 60_000));
  return c.id;
}

beforeAll(async () => {
  W = await buildTestWorld("mkia");
  B = await buildTestWorld("mkib");
  const kid = await people.createAthlete(draft(W.teams.u10.id) as never, { authData: W.frontDesk });
  guardian = kid.guardians[0]!.userId;
  childFirst = kid.athlete.firstName;
  childLast = kid.athlete.lastName;
  await W.claim(guardian);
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
  await consent(guardian);
  await consent(adult);
  const { academy } = await tenancy.academyProfile({ tenantId: W.tenantId });
  academyName = academy!.name;
  host = `${academy!.slug}.sites.academorix.test`;
});

describe("in-app campaigns: what may be saved (R1-100)", () => {
  it("is the in-app channel only, a bulk send, never an A/B test, and checks the format", async () => {
    const base = {
      idempotencyKey: idem(),
      name: "Bad",
      kind: "bulk" as const,
      audience: emptyAudience(),
      channels: ["in_app"],
      content: bannerCopy,
      inApp: spec(),
    };
    expect(
      await code(
        marketing.createCampaign(
          { ...base, idempotencyKey: idem(), channels: ["in_app", "email"] },
          { authData: W.owner },
        ),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        marketing.createCampaign(
          {
            ...base,
            idempotencyKey: idem(),
            kind: "single",
            audience: { ...emptyAudience(), userIds: [guardian] },
          },
          { authData: W.owner },
        ),
      ),
    ).toBe("invalid_argument");
    // No end, an unsafe button link, a pop-up without a title.
    for (const inApp of [
      spec({ endsAt: null }),
      spec({ cta: { label: { en: "Go" }, url: "javascript:alert(1)" } }),
    ])
      expect(
        await code(
          marketing.createCampaign(
            { ...base, idempotencyKey: idem(), inApp },
            { authData: W.owner },
          ),
        ),
      ).toBe("invalid_argument");
    expect(
      await code(
        marketing.createCampaign(
          {
            ...base,
            idempotencyKey: idem(),
            inApp: spec({ format: "popup" }),
            content: { default: { en: { body: "No title" } } },
          },
          { authData: W.owner },
        ),
      ),
    ).toBe("invalid_argument");
    // A coach can't build one (marketing.manage).
    expect(
      await code(
        marketing.createCampaign({ ...base, idempotencyKey: idem() }, { authData: W.coach }),
      ),
    ).toBe("permission_denied");
  });

  it("refuses any field outside the allow-list (a child's name can never be filled in)", async () => {
    for (const body of ["Well done {{child_name}}!", "{{athlete_first_name}} trains on Monday"])
      expect(
        await code(
          marketing.createCampaign(
            {
              idempotencyKey: idem(),
              name: "Child field",
              kind: "bulk",
              audience: emptyAudience(),
              channels: ["in_app"],
              content: { default: { en: { title: "Hi", body } } },
              inApp: spec(),
            },
            { authData: W.owner },
          ),
        ),
      ).toBe("invalid_argument");
  });

  it("keeps the public website bar free of every personalisation field", async () => {
    expect(
      await code(
        marketing.createCampaign(
          {
            idempotencyKey: idem(),
            name: "Bar with a field",
            kind: "bulk",
            audience: emptyAudience(),
            channels: ["in_app"],
            content: { default: { en: { body: "Hello {{first_name}}" } } },
            inApp: spec({ format: "website_bar" }),
          },
          { authData: W.owner },
        ),
      ),
    ).toBe("invalid_argument");
  });
});

describe("a banner for signed-in members (R1-100)", () => {
  let campaignId: string;
  let sendId: string;

  beforeAll(async () => {
    campaignId = await sendInApp("Open day banner", spec());
  });

  it("reaches a consented guardian in their language with their own first name, never a child's", async () => {
    const got = await until(
      () => marketing.myInAppMessage({}, { authData: W.guardianAuth(guardian) }),
      (r) => r.message !== null,
    );
    const m = got.message!;
    sendId = m.sendId;
    expect(m.format).toBe("banner");
    expect(m.locale).toBe("ar"); // the guardian chose Arabic
    expect(m.body).toContain(academyName);
    expect(m.body).not.toContain("{{");
    expect(m.cta).toEqual({ label: "احجز مكانًا", url: "/schedule" });
    expect(m.footnote).toBeTruthy();
    // Nothing about the child anywhere in what the member's app receives.
    const wire = JSON.stringify(got);
    expect(wire).not.toContain(childFirst);
    expect(wire).not.toContain(childLast);
    // Drawn by the app, never turned into an inbox notice.
    const inbox = await notifications.notifications({}, { authData: W.guardianAuth(guardian) });
    expect(inbox.items.filter((n) => n.category === "marketing")).toHaveLength(0);
    // The pop-up slot is empty: only a banner was sent.
    expect(
      (await marketing.myInAppMessage({ format: "popup" }, { authData: W.guardianAuth(guardian) }))
        .message,
    ).toBeNull();
  });

  it("reaches a consented adult athlete; never a minor, a coach or another academy's member", async () => {
    const a = await until(
      () => marketing.myInAppMessage({}, { authData: adultAuth() }),
      (r) => r.message !== null,
    );
    expect(a.message?.locale).toBe("en");
    expect(a.message?.body).toContain("Omar");
    expect((await marketing.myInAppMessage({}, { authData: minorAuth() })).message).toBeNull();
    expect((await marketing.myInAppMessage({}, { authData: W.coach })).message).toBeNull();
    expect((await marketing.myInAppMessage({}, { authData: B.owner })).message).toBeNull();
    expect(
      await code(marketing.myInAppMessage({ format: "website_bar" }, { authData: adultAuth() })),
    ).toBe("invalid_argument");
  });

  it("records the member's own marks; anyone else's send is not found", async () => {
    const me = { authData: W.guardianAuth(guardian) };
    for (const kind of ["seen", "seen", "clicked"])
      expect(
        (await marketing.recordInAppEvent({ idempotencyKey: idem(), sendId, kind }, me)).recorded,
      ).toBe(true);
    expect(
      await code(marketing.recordInAppEvent({ idempotencyKey: idem(), sendId, kind: "liked" }, me)),
    ).toBe("invalid_argument");
    // The adult, staff and another academy can't mark the guardian's send.
    for (const authData of [adultAuth(), W.owner, B.owner])
      expect(
        await code(
          marketing.recordInAppEvent(
            { idempotencyKey: idem(), sendId, kind: "dismissed" },
            { authData },
          ),
        ),
      ).toBe("not_found");
    const r = await marketing.inAppResults({ campaignId }, { authData: W.owner });
    expect(r).toMatchObject({
      format: "banner",
      delivered: 2,
      seen: 1,
      impressions: 2,
      clicked: 1,
    });
    expect(r.dismissed).toBe(0);
    expect(r.countsVisitors).toBe(false);
  });

  it("hides at once on an opt-out and comes back on an opt-in; a dismissal hides it for good", async () => {
    const me = { authData: W.guardianAuth(guardian) };
    await consent(guardian, "opt_out");
    expect((await marketing.myInAppMessage({}, me)).message).toBeNull();
    await consent(guardian, "opt_in");
    expect((await marketing.myInAppMessage({}, me)).message?.sendId).toBe(sendId);
    await marketing.recordInAppEvent({ idempotencyKey: idem(), sendId, kind: "dismissed" }, me);
    expect((await marketing.myInAppMessage({}, me)).message).toBeNull();
    expect((await marketing.inAppResults({ campaignId }, { authData: W.owner })).dismissed).toBe(1);
  });

  it("gives staff counts per format and per campaign, never a person", async () => {
    const list = await marketing.inAppCampaigns({ authData: W.owner });
    const row = list.items.find((i) => i.id === campaignId);
    expect(row?.format).toBe("banner");
    expect(row?.live).toBe(true);
    expect(list.formats.find((f) => f.format === "banner")?.live).toBeGreaterThanOrEqual(1);
    const r = await marketing.inAppResults({ campaignId }, { authData: W.owner });
    const wire = JSON.stringify([list, r]);
    for (const name of [childFirst, childLast, "Omar", "Khalid"]) expect(wire).not.toContain(name);
    // A coach doesn't hold marketing.view; another academy doesn't see the campaign at all.
    expect(await code(marketing.inAppCampaigns({ authData: W.coach }))).toBe("permission_denied");
    expect(await code(marketing.inAppResults({ campaignId }, { authData: B.owner }))).toBe(
      "not_found",
    );
    expect(
      (await marketing.inAppCampaigns({ authData: B.owner })).items.some(
        (i) => i.id === campaignId,
      ),
    ).toBe(false);
  });

  it("refuses to close a banner the academy made non-dismissible", async () => {
    await sendInApp("Fixed banner", spec({ dismissible: false, cta: null }));
    const me = { authData: adultAuth() };
    const m = await until(
      () => marketing.myInAppMessage({}, me),
      (r) => r.message?.dismissible === false,
    );
    expect(
      await code(
        marketing.recordInAppEvent(
          { idempotencyKey: idem(), sendId: m.message!.sendId, kind: "dismissed" },
          me,
        ),
      ),
    ).toBe("failed_precondition");
  });
});

describe("the academy website's bar (public, R1-100)", () => {
  let campaignId: string;

  beforeAll(async () => {
    // The bar shows only on a live (published) website.
    const orm = await getOrm();
    await withTenant(orm, { tenantID: W.tenantId }, (em) =>
      em.execute(
        `INSERT INTO site_documents (tenant_id, draft, published, version, updated_by, updated_at)
         VALUES (?::uuid, '{}'::jsonb, '{}'::jsonb, 1, ?, now())
         ON CONFLICT (tenant_id) DO UPDATE SET published = COALESCE(site_documents.published, '{}'::jsonb)`,
        [fromPublicId("tenant", W.tenantId), fromPublicId("user", W.owner.userID)],
      ),
    );
    campaignId = await sendInApp(
      "Summer camp bar",
      spec({
        format: "website_bar",
        cta: { label: { en: "Register", ar: "سجّل" }, url: "https://example.com/camp" },
      }),
      {
        default: {
          en: { body: "Summer camp registration is open" },
          ar: { body: "التسجيل في المخيم الصيفي مفتوح" },
        },
      },
    );
  });

  it("serves the campaign's own words in the asked language, no field and no person", async () => {
    const r = await until(
      () => marketing.websiteBar({ host, locale: "ar" }),
      (x) => x.bar !== null,
    );
    expect(r.bar).toMatchObject({
      body: "التسجيل في المخيم الصيفي مفتوح",
      cta: { label: "سجّل", url: "https://example.com/camp" },
      dismissible: true,
      locale: "ar",
      dir: "rtl",
    });
    const en = await marketing.websiteBar({ host, locale: "xx" });
    expect(en.bar?.body).toBe("Summer camp registration is open");
    const wire = JSON.stringify(r);
    for (const name of [childFirst, childLast, "Omar"]) expect(wire).not.toContain(name);
  });

  it("counts no visitor, sends to nobody, and stays inside its academy", async () => {
    const res = await marketing.inAppResults({ campaignId }, { authData: W.owner });
    expect(res).toMatchObject({
      format: "website_bar",
      recipients: 0,
      delivered: 0,
      countsVisitors: false,
    });
    // A signed-in member never gets the website bar as an in-app message.
    expect(
      (await marketing.myInAppMessage({}, { authData: adultAuth() })).message?.format,
    ).not.toBe("website_bar");
    // Another academy's site shows nothing of it; a host that isn't an academy is not found.
    const other = await tenancy.academyProfile({ tenantId: B.tenantId });
    const bHost = `${other.academy!.slug}.sites.academorix.test`;
    expect(await code(marketing.websiteBar({ host: bHost }))).toMatch(/^(ok|not_found)$/);
    const b = await marketing.websiteBar({ host: bHost }).catch(() => ({ bar: null }));
    expect(b.bar).toBeNull();
    expect(await code(marketing.websiteBar({ host: "nobody.example.org" }))).toBe("not_found");
  });

  it("asks the site's visibility gate: a hidden site is not found, like an unknown host", async () => {
    const owner = { authData: W.owner };
    const shown = await until(
      () => marketing.websiteBar({ host }),
      (x) => x.bar !== null,
    );
    expect(shown.bar?.body).toBe("Summer camp registration is open");
    // What a host that isn't an academy site answers; a hidden site must answer exactly this.
    const unknown = await failure(marketing.websiteBar({ host: "nobody.example.org" }));
    expect(unknown?.code).toBe("not_found");
    const hidden = (siteAccess?: string) => failure(marketing.websiteBar({ host, siteAccess }));
    try {
      // Password: not found without the visitor's access value (or with a forged one), the bar with it.
      const password = "Summer-camp-preview-2026";
      await marketing.saveSiteVisibility(
        { idempotencyKey: idem(), mode: "password", password },
        owner,
      );
      expect(await hidden()).toEqual(unknown);
      expect(await hidden("1.forged")).toEqual(unknown);
      const unlocked = await marketing.siteAccess({ host, password });
      expect(unlocked.outcome).toBe("ok");
      const open = await marketing.websiteBar({ host, siteAccess: unlocked.token ?? undefined });
      expect(open.bar?.body).toBe("Summer camp registration is open");
      // Maintenance and coming soon: not found for everyone, even with a valid access value.
      const until30 = new Date(Date.now() + 86_400_000).toISOString();
      await marketing.saveSiteVisibility(
        { idempotencyKey: idem(), mode: "maintenance", maintenanceUntil: until30 },
        owner,
      );
      expect(await hidden()).toEqual(unknown);
      expect(await hidden(unlocked.token ?? undefined)).toEqual(unknown);
      await marketing.saveSiteVisibility({ idempotencyKey: idem(), mode: "coming_soon" }, owner);
      expect(await hidden()).toEqual(unknown);
      expect(await hidden(unlocked.token ?? undefined)).toEqual(unknown);
    } finally {
      await marketing.saveSiteVisibility({ idempotencyKey: idem(), mode: "live" }, owner);
    }
    // Live again: the bar as before.
    expect((await marketing.websiteBar({ host })).bar?.body).toBe(
      "Summer camp registration is open",
    );
  });
});
