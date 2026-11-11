import { withGlobal, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { getOrm } from "./orm";
import { parseSiteHost, primarySiteHost } from "./site-host";

/*
 * Website hosts (ADR-0021, row 15.22): `<slug>.<apex>` and verified *website* custom domains
 * resolve to an academy; pending and console domains never do; the lookup policy only opens
 * verified rows inside its own transaction.
 */

describe("parseSiteHost", () => {
  const apex = "sites.academorix.test";

  it("reads one-label slugs under the apex", () => {
    expect(parseSiteHost("Falcons.sites.academorix.test:443", apex)).toEqual({ slug: "falcons" });
    expect(parseSiteHost("a.b.sites.academorix.test", apex)).toBeNull();
    expect(parseSiteHost("www.sites.academorix.test", apex)).toBeNull(); // reserved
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
    // Not listed as former: only a custom-domain candidate again.
    expect(parseSiteHost("falcons.sites.academorix.com", now)).toEqual({
      hostname: "falcons.sites.academorix.com",
    });
  });

  it("the interim apexes under academorix.com parse as slug hosts (owner decision 2026-11-11)", () => {
    expect(parseSiteHost("falcons.sites.academorix.com", "sites.academorix.com")).toEqual({
      slug: "falcons",
    });
    expect(
      parseSiteHost("falcons.sites-staging.academorix.com", "sites-staging.academorix.com"),
    ).toEqual({ slug: "falcons" });
    // A production host is never a staging slug host, and the reverse.
    expect(
      parseSiteHost("falcons.sites.academorix.com", "sites-staging.academorix.com"),
    ).not.toHaveProperty("slug");
  });

  it("with no apex configured, slug hosts are custom-domain candidates only", () => {
    expect(parseSiteHost("falcons.sites.academorix.test", "")).toEqual({
      hostname: "falcons.sites.academorix.test",
    });
  });
});

describe("primarySiteHost (SEO audit C1)", () => {
  const apex = "sites.academorix.test";

  it("is the slug host until the academy has a verified website domain", () => {
    expect(primarySiteHost([`falcons.${apex}`], apex)).toBe(`falcons.${apex}`);
    expect(primarySiteHost([], apex)).toBeNull();
  });

  it("is the custom domain when one exists (the first by name when several)", () => {
    expect(
      primarySiteHost([`falcons.${apex}`, "falcons.example", "www.falcons.example"], apex),
    ).toBe("falcons.example");
    // No apex configured: every host is a custom domain.
    expect(primarySiteHost(["falcons.example"], "")).toBe("falcons.example");
  });

  it("follows an apex change: the slug host under the new apex is the canonical one", () => {
    // siteHostsOf lists the current apex only, so the old host is never primary again.
    expect(primarySiteHost(["falcons.academorix.example"], "academorix.example")).toBe(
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
    // The verified website domain becomes the one canonical host; the console domain never is.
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
