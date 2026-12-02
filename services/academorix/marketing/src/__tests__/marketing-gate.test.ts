import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";

import { sha256Hex } from "@academorix/backend-kit/token-crypto";
import { fromPublicId, withTenant } from "@academorix/db";
import type { SiteDocumentV2 } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, marketing, people, tenancy } from "~encore/clients";

import { buildTestWorld, draft, type TestWorld } from "../../../people/src/__tests__/testing";
import type { AuthData } from "#lib/auth-data";
import {
  endpointsGatedAs,
  exposedEndpoints,
  gateTestOperator,
  idem,
  moduleEndpoints,
  moduleFiles,
  moduleOverride,
  outcomeOf,
} from "#lib/testing";
import { getOrm } from "../database/orm";
import { tid } from "../modules/campaigns/services/tenant-sql.service";
import { unsubscribeLink } from "../modules/consent/actions/api-consent.action";
import {
  confirmMarketingConsentPage,
  sendConfirmations,
} from "../modules/consent/actions/imports.action";
import { gate } from "../modules/marketing/functions/gate.function";
import {
  resolveShortCode,
  shortLinkHttpStatus,
} from "../modules/short_links/actions/short-links.action";
import { publishSiteV2 } from "./test-fixtures";

/*
 * The marketing module gate (ACA-2583): with `marketing` off for an academy, every exposed
 * endpoint of the campaign side (campaigns, automations, audiences, templates, reports, settings,
 * in-app messages, referrals, contact imports, short links and the staff consent ledger) refuses
 * with `module_off`, and a printed short link stops resolving. A member's own consent keeps
 * answering (a withdrawal always works). The public endpoints answer as CTO ruling Dev2 (28 Nov
 * 2026) accepted: a short link is 410 and the website bar is `{ bar: null }` while the academy has
 * the module off, never a refusal. With the module on, nothing is refused by the gate.
 */

const OFF = "module_off";
const FILES = [
  "../modules/campaigns/actions/api-automations.action.ts",
  "../modules/campaigns/actions/api-campaigns.action.ts",
  "../modules/consent/actions/api-consent.action.ts",
  "../modules/marketing/actions/api-in-app.action.ts",
  "../modules/campaigns/actions/api-library.action.ts",
  "../modules/referrals/actions/api-referrals.action.ts",
  "../modules/consent/actions/imports.action.ts",
  "../modules/short_links/actions/short-links.action.ts",
].map((f) => join(__dirname, f));

/**
 * The exposed endpoints of those files that do not call `requireModule("marketing")`, each with
 * why. The two short-link resolvers and the website bar read the academy's own answer instead.
 */
const OPEN: Record<string, string> = {
  myMarketingConsent: "a member's own consent",
  setMyMarketingConsent: "a member's own consent: withdrawing always works",
  unsubscribe: "the public unsubscribe link (a privacy right)",
  unsubscribeLink: "the public unsubscribe page, fragment form (a privacy right; ACA-3064)",
  confirmMarketingConsent: "the public double opt-in link (a consent the person asked for)",
  confirmMarketingConsentPage:
    "the public double opt-in page, fragment form (a consent the person asked for; ACA-3064)",
  websiteBar: "public: the academy's own answer, an empty bar while off",
  resolveShortLink: "public: the academy's own answer, 410 while off",
  resolveShortLinkGo: "public: the academy's own answer, 410 while off",
};

const as = (authData: AuthData) => ({ authData });

/** A one-page site, enough to publish. */
const SITE: SiteDocumentV2 = {
  schema: 2,
  defaultLocale: "en",
  locales: ["en"],
  design: { preset: "bold", mode: "system" },
  announcement: null,
  header: { links: [], button: null },
  footer: { links: [] },
  pages: [
    {
      id: "home",
      path: "/",
      title: { en: "Home" },
      sections: [{ id: "hero", kind: "hero", title: { en: "Gate academy" } }],
    },
  ],
  seo: {},
};

/**
 * Publishes the academy's website, so its host is a live site (an unpublished site is coming soon,
 * and every public read of it, the website bar included, answers like an unknown host).
 */
async function publishSite(owner: AuthData) {
  const v = await marketing.siteEditorV2(as(owner));
  const saved = await marketing.saveSiteV2(
    { idempotencyKey: idem(), version: v.version, draft: SITE },
    as(owner),
  );
  await publishSiteV2({ idempotencyKey: idem(), version: saved.version }, as(owner));
}

/** Switches `marketing` for one academy as an operator would, then drops the gate's cached answers. */
async function setModule(tenantId: string, value: boolean | null) {
  await config.setFlagOverride(moduleOverride(tenantId, "marketing", value), {
    authData: gateTestOperator,
  });
  gate.reset();
}

/** Representative reads and writes of each part (the gate answers before validation). */
function calls(): Record<string, (a: AuthData) => Promise<unknown>> {
  return {
    marketingOverview: (a) => marketing.marketingOverview(as(a)),
    campaigns: (a) => marketing.campaigns({}, as(a)),
    automations: (a) => marketing.automations(as(a)),
    audiences: (a) => marketing.audiences(as(a)),
    marketingTemplates: (a) => marketing.marketingTemplates(as(a)),
    marketingSettings: (a) => marketing.marketingSettings(as(a)),
    inAppCampaigns: (a) => marketing.inAppCampaigns(as(a)),
    referrals: (a) => marketing.referrals({}, as(a)),
    contactImports: (a) => marketing.contactImports(as(a)),
    marketingConsentLedger: (a) => marketing.marketingConsentLedger({}, as(a)),
    shortLinks: (a) => marketing.shortLinks(as(a)),
    createShortLink: (a) =>
      marketing.createShortLink(
        { idempotencyKey: idem(), label: "Gate poster", targetUrl: "https://example.com/gate" },
        as(a),
      ),
  };
}

describe("marketing gate: which endpoints it covers", () => {
  it("every exposed campaign-side endpoint calls the gate, or is open for the reason given", () => {
    const gated = endpointsGatedAs(FILES, "marketing");
    expect(exposedEndpoints(FILES)).toEqual([...gated, ...Object.keys(OPEN)].sort());
    for (const name of Object.keys(OPEN)) expect(gated).not.toContain(name);
    // every exposed endpoint of the module's paths, minus the map's open-on-purpose list
    expect(endpointsGatedAs(moduleFiles("marketing"), "marketing")).toEqual(
      moduleEndpoints("marketing"),
    );
    expect(moduleEndpoints("marketing")).toEqual(gated);
  });
});

describe("marketing gate: the module is off", () => {
  let w: TestWorld;
  let linkCode = "";

  beforeAll(async () => {
    w = await buildTestWorld("mkgate");
    // A live website, published while the module was on: the bar is read on a live site's host.
    await publishSite(w.owner);
    // A link printed while the module was on.
    const link = await marketing.createShortLink(
      { idempotencyKey: idem(), label: "Printed poster", targetUrl: "https://example.com/p" },
      as(w.owner),
    );
    linkCode = link.code;
    await setModule(w.tenantId, false);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
  });

  it("refuses each part with module_off", async () => {
    for (const [name, call] of Object.entries(calls()))
      expect({ name, c: await outcomeOf(call(w.owner)) }).toEqual({ name, c: OFF });
  });

  it("names the reason", async () => {
    await expect(marketing.campaigns({}, as(w.owner))).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringMatching(/marketing module isn't switched on/),
    });
  });

  it("a printed short link no longer resolves: 410, like a revoked one", async () => {
    const r = await resolveShortCode(linkCode);
    expect(r).toEqual({ status: "module_off" });
    expect(shortLinkHttpStatus(r)).toBe(410);
  });

  it("the public website bar answers an empty bar, not a refusal", async () => {
    const profile = await tenancy.academyProfile({ tenantId: w.tenantId });
    const slug = profile.academy?.slug ?? "";
    expect(slug).not.toBe("");
    expect(await gate.moduleOnForAcademy("marketing", w.tenantId)).toBe(false);
    expect(await marketing.websiteBar({ host: `${slug}.sites.academorix.test` })).toEqual({
      bar: null,
    });
  });

  it("a member's own consent still answers", async () => {
    expect(await outcomeOf(marketing.myMarketingConsent(as(w.owner)))).toBe("ok");
  });
});

describe("marketing gate: the module is on", () => {
  let w: TestWorld;

  beforeAll(async () => {
    w = await buildTestWorld("mkon");
    await setModule(w.tenantId, true);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
  });

  it("no part is refused by the gate", async () => {
    for (const [name, call] of Object.entries(calls()))
      expect({ name, c: await outcomeOf(call(w.owner)) }).not.toEqual({ name, c: OFF });
  });

  it("the campaign list and a short link answer", async () => {
    expect(await outcomeOf(marketing.campaigns({}, as(w.owner)))).toBe("ok");
    const link = await marketing.createShortLink(
      { idempotencyKey: idem(), label: "On poster", targetUrl: "https://example.com/on" },
      as(w.owner),
    );
    expect(await resolveShortCode(link.code)).toMatchObject({ status: "active" });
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

/*
 * The unsubscribe and double opt-in pages are open on purpose (flags.gates.ts, CTO ruling 2 Dec
 * 2026, ACA-3064): stopping marketing, and recording a yes the person asked for, are legal rights
 * that work whatever the academy switched off. The handler checks the token, never the module.
 */
describe("marketing gate: the link pages still work with the module off (ACA-3064)", () => {
  let w: TestWorld;
  let token = "";

  beforeAll(async () => {
    w = await buildTestWorld("mklink");
    const d = draft(w.teams.u10.id);
    const email = (d.guardians[0] as { email: string }).email;
    const guardian = (await people.createAthlete(d as never, { authData: w.frontDesk }))
      .guardians[0]!.userId;
    await w.claim(guardian);
    // Invited while the module was on: the confirmation email went out before it was switched off.
    await marketing.importContacts(
      {
        idempotencyKey: idem(),
        csv: `Email\n${email}`,
        channels: ["email"],
        evidence: "Gate test",
      },
      as(w.owner),
    );
    if ((await sendConfirmations(w.tenantId)) !== 1)
      throw new Error("no confirmation email went out");
    // The emailed token is only stored hashed: plant a known one to follow the link.
    token = `${w.tenantId}.gate-${Math.random().toString(36).slice(2)}`;
    await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.execute(
        `UPDATE consent_confirmations SET token_hash = ? WHERE tenant_id = ?::uuid AND user_id = ?`,
        [sha256Hex(token), tid(em), fromPublicId("user", guardian)],
      ),
    );
    await setModule(w.tenantId, false);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
  });

  it("the module is off for the academy", async () => {
    expect(await outcomeOf(marketing.campaigns({}, as(w.owner)))).toBe(OFF);
  });

  it("the double opt-in page asks, then records the person's yes", async () => {
    expect((await rawCall(confirmMarketingConsentPage, "GET", "/marketing/confirm")).status).toBe(
      200,
    );
    const r = await rawCall(
      confirmMarketingConsentPage,
      "POST",
      `/marketing/confirm?t=${encodeURIComponent(token)}`,
    );
    expect(r.status).toBe(200);
    expect(r.body).toContain("Thank you");
  });

  it("the unsubscribe page asks, and its write checks the token, never the module", async () => {
    expect((await rawCall(unsubscribeLink, "GET", "/marketing/unsubscribe")).status).toBe(200);
    const r = await rawCall(
      unsubscribeLink,
      "POST",
      `/marketing/unsubscribe?t=${encodeURIComponent(`${w.tenantId}.not-a-send`)}`,
    );
    expect(r.status).toBe(404);
    expect(r.body).toContain("Link not recognised");
  });
});
