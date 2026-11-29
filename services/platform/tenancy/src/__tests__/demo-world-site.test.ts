import type { SiteDocument } from "@academorix/domain";
import { describe, expect, it } from "vitest";
import { marketing, tenancy } from "~encore/clients";

import { opsWorld } from "../../../../academy/scheduling/src/__tests__/test-world";
import { eliteSiteDocument, onlyLocale, sameDoc } from "../../../../lib/seed/demo-site";
import { buildDemoWorld } from "../../../../lib/seed/demo-world";
import type { SeedEnvironment } from "../../../../lib/seed/policy";
import { idem } from "../../../../lib/testing";
import { demoSeedContext } from "../database/seeders/demo-world-context";
import { SITE_TERMS, SITE_TERMS_TEXT, seedWebsite } from "../database/seeders/demo-world-site";

/*
 * The Elite demo website block (staging launch item), against a running backend: it saves and
 * publishes through marketing's endpoints, is idempotent, leaves an edited site alone, and does
 * nothing at all when the environment is production — whatever the seed mode.
 */

// A seedable staging name (ACA-2016: staging-gcp or staging-aws; plain "staging" is refused).
const STAGING: SeedEnvironment = { name: "staging-gcp", type: "development", cloud: "encore" };
const PRODUCTION: SeedEnvironment = { name: "production", type: "production", cloud: "aws" };

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

async function setup(label: string) {
  const w = await opsWorld(label);
  const { academy } = await tenancy.academyProfile({ tenantId: w.tenantId });
  const ctx = demoSeedContext({
    tenantId: w.tenantId,
    slug: academy!.slug,
    rootPath: w.rootPath,
    users: [],
    world: buildDemoWorld(),
  });
  return { w, ctx, host: `${academy!.slug}.sites.academorix.test` };
}

describe("the Elite demo website seed block", () => {
  it("publishes the site, and a rerun changes nothing", async () => {
    const { ctx, host } = await setup("sdsite");
    expect(await code(marketing.resolveSite({ host }))).toBe("not_found");

    expect(await seedWebsite(ctx, STAGING, "staging")).toBe("website published");
    const live = await marketing.resolveSite({ host });
    const site = live.site as SiteDocument;
    expect(site.pages.map((p) => p.path)).toEqual(["/", "/terms"]);
    expect(site.pages[0]!.sections[0]).toMatchObject({
      kind: "hero",
      title: { en: "Elite Sports Academy", ar: "أكاديمية إيليت الرياضية" },
    });
    expect(site.menus.header[0]!.label).toMatchObject({ ar: "الشروط", ru: "Условия" });
    const editor = await marketing.siteEditor(ctx.owner);
    expect(sameDoc(editor.published, eliteSiteDocument(ctx.world, SITE_TERMS))).toBe(true);

    expect(await seedWebsite(ctx, STAGING, "staging")).toBeNull();
    const again = await marketing.siteEditor(ctx.owner);
    expect(again.version).toBe(editor.version);
    expect(again.publishedAt).toBe(editor.publishedAt);
  });

  it("publishes a draft this seed saved but nobody published", async () => {
    const { ctx, host } = await setup("sddraft");
    const doc = eliteSiteDocument(ctx.world, SITE_TERMS);
    await marketing.saveSite({ idempotencyKey: idem(), version: 0, draft: doc }, ctx.owner);
    expect(await code(marketing.resolveSite({ host }))).toBe("not_found");
    expect(await seedWebsite(ctx, STAGING, "staging")).toBe("website published");
    expect((await marketing.resolveSite({ host })).site).toMatchObject({ pages: [{}, {}] });
  });

  it("upgrades the English-only site this seed published before (ACA-2262), once", async () => {
    const { ctx, host } = await setup("sdup");
    const old = onlyLocale(eliteSiteDocument(ctx.world, SITE_TERMS), "en");
    const v1 = await marketing.saveSite(
      { idempotencyKey: idem(), version: 0, draft: old },
      ctx.owner,
    );
    await marketing.publishSite({ idempotencyKey: idem(), version: v1.version }, ctx.owner);
    expect(JSON.stringify((await marketing.resolveSite({ host })).site)).not.toContain("الشروط");

    expect(await seedWebsite(ctx, STAGING, "staging")).toBe("website upgraded to en, ar and ru");
    const live = (await marketing.resolveSite({ host })).site as SiteDocument;
    expect(live.menus.header[0]!.label.ar).toBe("الشروط");
    const editor = await marketing.siteEditor(ctx.owner);
    expect(sameDoc(editor.published, eliteSiteDocument(ctx.world, SITE_TERMS))).toBe(true);

    expect(await seedWebsite(ctx, STAGING, "staging")).toBeNull();
    expect((await marketing.siteEditor(ctx.owner)).version).toBe(editor.version);
  });

  it("never overwrites a site someone edited", async () => {
    const { ctx, host } = await setup("sdedit");
    expect(await seedWebsite(ctx, STAGING, "staging")).toBe("website published");
    const mine = eliteSiteDocument(ctx.world, {
      en: "A different set of terms.",
      ar: "شروط مختلفة.",
      ru: "Другие условия.",
    });
    const cur = await marketing.siteEditor(ctx.owner);
    await marketing.saveSite(
      { idempotencyKey: idem(), version: cur.version, draft: mine },
      ctx.owner,
    );
    expect(await seedWebsite(ctx, STAGING, "staging")).toBeNull();
    const after = await marketing.siteEditor(ctx.owner);
    expect(sameDoc(after.draft, mine)).toBe(true);
    // The live copy is still the first publish.
    const pub = await marketing.resolveSite({ host });
    expect(JSON.stringify(pub.site)).toContain(SITE_TERMS_TEXT);
  });

  it("does nothing in production, whatever the environment says", async () => {
    const { ctx, host } = await setup("sdprod");
    expect(await seedWebsite(ctx, PRODUCTION, "production")).toBeNull();
    // Either signal alone refuses.
    expect(await seedWebsite(ctx, STAGING, "production")).toBeNull();
    expect(await seedWebsite(ctx, PRODUCTION, "staging")).toBeNull();
    expect(await marketing.siteEditor(ctx.owner)).toMatchObject({ version: 0, published: null });
    expect(await code(marketing.resolveSite({ host }))).toBe("not_found");
  });

  it("an academy that never ran the block (Ace) has no site: the 404 path stays", async () => {
    const { host } = await setup("sdace");
    expect(await code(marketing.resolveSite({ host }))).toBe("not_found");
  });
});
