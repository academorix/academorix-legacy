import type { SiteDocumentV2 } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { marketing, tenancy } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import { opsWorld, type OpsWorld } from "../../../../academy/scheduling/src/__tests__/test-world";
import { publishSiteV2 } from "./test-fixtures";

/*
 * A feature item's pictogram end to end (canvas SiteSectionsText "Features, with pictograms"): the
 * editor saves a name of the brand set, it publishes, and `/sites/resolve` carries it on the item;
 * anything else is refused on save (Encore's decoder knows the list; the domain check backs it).
 */

const doc = (icon: unknown): SiteDocumentV2 => ({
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
      sections: [
        { id: "hero", kind: "hero", title: { en: "Train like a falcon" }, background: "pattern" },
        {
          id: "why",
          kind: "features",
          title: { en: "Why families choose us" },
          items: [
            {
              title: { en: "Small groups" },
              body: { en: "One coach to ten." },
              icon: icon as never,
            },
            { title: { en: "After school" }, body: { en: "From 16:00." } },
          ],
        },
      ],
    },
  ],
  seo: {},
});

let W: OpsWorld & { host: string };

beforeAll(async () => {
  const w = await opsWorld("pict");
  const { academy } = await tenancy.academyProfile({ tenantId: w.tenantId });
  W = { ...w, host: `${academy!.slug}.sites.academorix.test` };
});

describe("feature pictograms", () => {
  it("a name of the brand set saves, publishes and leaves on the public item", async () => {
    const v = await marketing.siteEditorV2({ authData: W.owner });
    const saved = await marketing.saveSiteV2(
      { idempotencyKey: idem(), version: v.version, draft: doc("programme-team") },
      { authData: W.owner },
    );
    await publishSiteV2({ idempotencyKey: idem(), version: saved.version }, { authData: W.owner });
    const r = await marketing.resolveSite({ host: W.host, accept: "v2" });
    const why = (r.site!.pages[0]!.sections as unknown as { id?: string }[]).find(
      (s) => s.id === "why",
    ) as unknown as {
      items: Record<string, unknown>[];
    };
    expect(why.items[0]!.icon).toBe("programme-team");
    expect(why.items[1]).not.toHaveProperty("icon");
  });

  it("anything else is refused on save", async () => {
    const v = await marketing.siteEditorV2({ authData: W.owner });
    for (const icon of ["symbol", "https://cdn.example/icon.svg"]) {
      const refused = await marketing
        .saveSiteV2(
          { idempotencyKey: idem(), version: v.version, draft: doc(icon) },
          { authData: W.owner },
        )
        .then(
          () => null,
          (e: { code?: string; message?: string }) => e,
        );
      // Encore's decoder refuses a value off the spelled-out list before the site check runs.
      expect(refused?.code).toBe("invalid_argument");
    }
  });
});
