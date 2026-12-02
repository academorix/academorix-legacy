import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { withGlobal, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";
import { getOrm } from "../../../database/orm";
import { parseSiteHost, primarySiteHost } from "../services/site-host.service";

/*
 * Website hosts (ADR-0021, row 15.22): `<slug>.<apex>` and verified *website* custom domains
 * resolve to an academy; pending and console domains never do; the lookup policy only opens
 * verified rows inside its own transaction.
 */

describe("custom domains stay in the platform (PL-8k, ACA-1026)", () => {
  // Lead ruling 19 Nov: the Sites product is a client of tenancy's custom domains. The website
  // host file (carved into Sites in the move window) reads them through domain-lookup.ts only.
  it("site-host.ts never reads the domain tables or opens the lookup policy itself", () => {
    const src = readFileSync(resolve(__dirname, "../services/site-host.service.ts"), "utf8");
    expect(src).not.toMatch(/\bcustom_domain(s|_index)\b/);
    expect(src).not.toContain("app.domain_lookup");
    expect(src).toContain('from "../../domain/services/domain-lookup.service"');
  });
});

describe("parseSiteHost", () => {
  const apex = "sites.academorix.test";

  it("reads one-label slugs under the apex", () => {
    expect(parseSiteHost("Falcons.sites.academorix.test:443", apex)).toEqual({ slug: "falcons" });
    expect(parseSiteHost("a.b.sites.academorix.test", apex)).toBeNull();
    expect(parseSiteHost("www.sites.academorix.test", apex)).toBeNull(); // reserved
    // A slug made before the four-letter minimum (the demo academy Ace) keeps its host; two
    // letters, a reserved word and a malformed label never do.
    expect(parseSiteHost("ace.sites.academorix.test", apex)).toEqual({ slug: "ace" });
    expect(parseSiteHost("ab.sites.academorix.test", apex)).toBeNull();
    expect(parseSiteHost("api.sites.academorix.test", apex)).toBeNull();
    expect(parseSiteHost("a-b.sites.academorix.test", apex)).toBeNull();
    // A region id is never a workspace (ADR 0046), whatever its length.
    for (const id of ["uae", "ksa", "bhr"])
      expect(parseSiteHost(`${id}.sites.academorix.test`, apex)).toBeNull();
  });

  it("treats other hosts as custom domains, never our own", () => {
    expect(parseSiteHost("www.falcons.example.", apex)).toEqual({
      hostname: "www.falcons.example",
    });
    expect(parseSiteHost("kouta.academorix.com", apex)).toBeNull();
    expect(parseSiteHost("10.0.0.1", apex)).toBeNull();
  });

  it("a host under a former apex still names the academy (the site then redirects)", () => {
    const now = "academorix.example";
    const former = ["sites.academorix.com"];
    expect(parseSiteHost("falcons.sites.academorix.com", now, former)).toEqual({ slug: "falcons" });
    expect(parseSiteHost("falcons.academorix.example", now, former)).toEqual({ slug: "falcons" });
    expect(parseSiteHost("www.sites.academorix.com", now, former)).toBeNull(); // reserved
    expect(parseSiteHost("a.b.sites.academorix.com", now, former)).toBeNull();
    // Not listed as former: no site at all (a host under our own domains is never a custom domain).
    expect(parseSiteHost("falcons.sites.academorix.com", now)).toBeNull();
  });

  it("a developer's machine: <slug>.localhost (any port) is a slug host only when the local apex is set", () => {
    expect(parseSiteHost("elite.localhost:3160", apex, [], "localhost")).toEqual({ slug: "elite" });
    expect(parseSiteHost("Dunes.localhost", apex, [], "localhost")).toEqual({ slug: "dunes" });
    // Reserved words, two labels and the bare host are no academy.
    expect(parseSiteHost("www.localhost:3160", apex, [], "localhost")).toBeNull();
    expect(parseSiteHost("a.b.localhost", apex, [], "localhost")).toBeNull();
    expect(parseSiteHost("localhost:5174", apex, [], "localhost")).toBeNull();
    // Without the local apex (every deployed environment) it is no slug host: at most a custom
    // domain name that nobody has verified, which the lookup never finds.
    expect(parseSiteHost("elite.localhost:3160", apex)).toEqual({ hostname: "elite.localhost" });
    expect(parseSiteHost("elite.localhost:3160", apex, [], "")).toEqual({
      hostname: "elite.localhost",
    });
  });

  it("the interim apexes under academorix.com parse as slug hosts (owner decision 2026-11-11)", () => {
    expect(parseSiteHost("falcons.sites.academorix.com", "sites.academorix.com")).toEqual({
      slug: "falcons",
    });
    expect(
      parseSiteHost("falcons.sites-staging.academorix.com", "sites-staging.academorix.com"),
    ).toEqual({ slug: "falcons" });
    // A production host is never a staging slug host, and the reverse: no site at all.
    expect(
      parseSiteHost("falcons.sites.academorix.com", "sites-staging.academorix.com"),
    ).toBeNull();
    expect(
      parseSiteHost("falcons.sites-staging.academorix.com", "sites.academorix.com"),
    ).toBeNull();
  });

  it("the sites' own domains: slug hosts of both environments, the interim hosts as former apexes (ACA-2095)", () => {
    const prod = ["academorix.site", ["sites.academorix.com"]] as const;
    const staging = ["academorix.online", ["sites-staging.academorix.com"]] as const;
    expect(parseSiteHost("falcons.academorix.site", ...prod)).toEqual({ slug: "falcons" });
    expect(parseSiteHost("Falcons.Academorix.Site:443", ...prod)).toEqual({ slug: "falcons" });
    expect(parseSiteHost("falcons.sites.academorix.com", ...prod)).toEqual({ slug: "falcons" });
    expect(parseSiteHost("falcons.academorix.online", ...staging)).toEqual({ slug: "falcons" });
    expect(parseSiteHost("falcons.sites-staging.academorix.com", ...staging)).toEqual({
      slug: "falcons",
    });
    // Two labels under an apex are no academy, and neither are our own labels.
    expect(parseSiteHost("a.b.academorix.site", ...prod)).toBeNull();
    for (const label of ["www", "sites", "sites-staging", "api"])
      expect(parseSiteHost(`${label}.academorix.site`, ...prod)).toBeNull();
    // The internal hosts on the staging apex (behind Access) are never an academy site.
    for (const label of ["360", "pitch", "design", "brand", "hub"])
      expect(parseSiteHost(`${label}.academorix.online`, ...staging)).toBeNull();
  });

  it("staging's join apex: <slug>-sites-staging.academorix.com, one label only (ACA-2171)", () => {
    const join = "-sites-staging.academorix.com";
    const former = ["academorix.online", "sites-staging.academorix.com"];
    expect(parseSiteHost("Falcons-Sites-Staging.academorix.com:443", join, former)).toEqual({
      slug: "falcons",
    });
    expect(parseSiteHost("al-noor-fc-sites-staging.academorix.com", join)).toEqual({
      slug: "al-noor-fc",
    });
    // Multi-label forms, reserved and invalid slugs: no site at all (never a custom domain).
    for (const h of [
      "a.falcons-sites-staging.academorix.com",
      "www-sites-staging.academorix.com",
      "x-staging-sites-staging.academorix.com",
      "ab-sites-staging.academorix.com",
      "-sites-staging.academorix.com",
    ])
      expect(parseSiteHost(h, join, former), h).toBeNull();
    // The retiring hosts still name the academy (the site redirects to the primary host).
    expect(parseSiteHost("falcons.academorix.online", join, former)).toEqual({ slug: "falcons" });
    expect(parseSiteHost("falcons.sites-staging.academorix.com", join, former)).toEqual({
      slug: "falcons",
    });
    // Production never reads a staging host, and staging never reads a production one.
    expect(parseSiteHost("falcons-sites-staging.academorix.com", "academorix.site")).toBeNull();
    expect(parseSiteHost("falcons.sites.academorix.com", join, former)).toBeNull();
  });

  it("with no apex configured, slug hosts are custom-domain candidates only", () => {
    expect(parseSiteHost("falcons.sites.academorix.test", "")).toEqual({
      hostname: "falcons.sites.academorix.test",
    });
  });
});

describe("primarySiteHost (SEO audit C1, review S2)", () => {
  const slugHost = "falcons.sites.academorix.test";

  it("is the slug host until the academy has a live website domain", () => {
    expect(primarySiteHost({ slugHost, domains: [] })).toBe(slugHost);
    expect(primarySiteHost({ slugHost: null, domains: [] })).toBeNull();
    // Verified but not serving yet: never canonical.
    expect(
      primarySiteHost({ slugHost, domains: [{ hostname: "www.falcons.example", live: false }] }),
    ).toBe(slugHost);
  });

  it("is the live custom domain (the first by name when several are live)", () => {
    expect(
      primarySiteHost({
        slugHost,
        domains: [
          { hostname: "falcons.example", live: false },
          { hostname: "site.falcons.example", live: true },
          { hostname: "www.falcons.example", live: true },
        ],
      }),
    ).toBe("site.falcons.example");
  });

  it("without a slug host, the custom domain is the only host there is", () => {
    expect(
      primarySiteHost({ slugHost: null, domains: [{ hostname: "falcons.example", live: false }] }),
    ).toBe("falcons.example");
  });

  it("follows an apex change: the slug host under the new apex is the canonical one", () => {
    // siteHostsDetail builds the slug host from the current apex only.
    expect(primarySiteHost({ slugHost: "falcons.academorix.example", domains: [] })).toBe(
      "falcons.academorix.example",
    );
  });
});

describe("academyProfile by host", () => {
  it("resolves a slug host and only verified website domains", async () => {
    const slug = testSlug("site");
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: "site group",
      slug,
      name: "Site academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "team"] },
    });
    const owner = {
      authData: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }),
    };

    const bySlug = await tenancy.academyProfile({ siteHost: `${slug}.sites.academorix.test` });
    expect(bySlug.academy).toMatchObject({ id: t.tenantId, slug, timezone: null });

    const site = `${testSlug("www")}.example.test`;
    const consoleHost = `${testSlug("portal")}.example.test`;
    await tenancy.addCustomDomain(
      { idempotencyKey: idem(), hostname: site, purpose: "website" },
      owner,
    );
    await tenancy.addCustomDomain({ idempotencyKey: idem(), hostname: consoleHost }, owner);
    // Pending: not yet.
    expect((await tenancy.academyProfile({ siteHost: site })).academy).toBeNull();

    const orm = await getOrm();
    await withTenant(orm, owner.authData, (em) =>
      em.execute(`UPDATE custom_domains SET status = 'verified' WHERE hostname IN (?, ?)`, [
        site,
        consoleHost,
      ]),
    );
    expect((await tenancy.academyProfile({ siteHost: site })).academy?.id).toBe(t.tenantId);
    // A console domain never serves the website.
    expect((await tenancy.academyProfile({ siteHost: consoleHost })).academy).toBeNull();
    // Verified but not live: it serves, but the slug host stays the canonical one (review S2).
    expect(await tenancy.academySiteHosts({ tenantId: t.tenantId })).toEqual({
      hosts: [`${slug}.sites.academorix.test`, site],
      primary: `${slug}.sites.academorix.test`,
    });
    // Live (certificate issued, routed): now it is the canonical host. A console domain never is.
    await withTenant(orm, owner.authData, (em) =>
      em.execute(`UPDATE custom_domains SET live_at = now() WHERE hostname IN (?, ?)`, [
        site,
        consoleHost,
      ]),
    );
    expect(await tenancy.academySiteHosts({ tenantId: t.tenantId })).toEqual({
      hosts: [`${slug}.sites.academorix.test`, site],
      primary: site,
    });
    expect((await tenancy.academyProfile({ siteHost: "nobody.example.test" })).academy).toBeNull();

    // Fail-closed: without the lookup flag, a global transaction sees no domain rows at all.
    const rows = await withGlobal(orm, (em) =>
      em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM custom_domains`),
    );
    expect(rows[0]!.n).toBe(0);
  });
});
