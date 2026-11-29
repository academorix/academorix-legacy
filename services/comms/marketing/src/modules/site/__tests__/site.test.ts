import type { SiteDocument } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { files, marketing, tenancy } from "~encore/clients";

import { idem, testSlug } from "../../../../../../lib/testing";
import { publicFavicon } from "../actions/site";
import {
  buildTestWorld,
  type TestWorld,
} from "../../../../../../academy/people/src/__tests__/testing";

/*
 * Academy website content (ADR-0021, row 15.22): starter draft, validated optimistic saves,
 * publish, the public host read (live content only), permissions and tenant isolation.
 */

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
let hostA: string;

const doc = (title: string): SiteDocument => ({
  defaultLocale: "en",
  menus: { header: [{ label: { en: "Programs" }, href: "/programs" }], footer: [] },
  pages: [
    { path: "/", title: { en: title }, sections: [{ kind: "hero", title: { en: title } }] },
    {
      path: "/programs",
      title: { en: "Programs" },
      sections: [{ kind: "text", body: { en: "Training every week." } }],
    },
  ],
  seo: { title: { en: title } },
});

beforeAll(async () => {
  A = await buildTestWorld("sta");
  B = await buildTestWorld("stb");
  const { academy } = await tenancy.academyProfile({ tenantId: A.tenantId });
  hostA = `${academy!.slug}.sites.academorix.test`;
});

describe("academy website", () => {
  it("starts from a starter draft that isn't live", async () => {
    const s = await marketing.siteEditor({ authData: A.owner });
    expect(s).toMatchObject({ version: 0, published: null, canEdit: true });
    expect(s.draft.pages.map((p) => p.path)).toEqual(["/"]);
    expect(await code(marketing.resolveSite({ host: hostA }))).toBe("not_found");
  });

  it("saves only valid drafts at the loaded version", async () => {
    const bad = doc("Falcons");
    bad.menus.header[0]!.href = "javascript:alert(1)";
    expect(
      await code(
        marketing.saveSite(
          { idempotencyKey: idem(), version: 0, draft: bad },
          { authData: A.owner },
        ),
      ),
    ).toBe("invalid_argument");

    const saved = await marketing.saveSite(
      { idempotencyKey: idem(), version: 0, draft: doc("Falcons") },
      { authData: A.owner },
    );
    expect(saved).toMatchObject({ version: 1, unpublishedChanges: true, published: null });
    // A stale editor can't overwrite.
    expect(
      await code(
        marketing.saveSite(
          { idempotencyKey: idem(), version: 0, draft: doc("Stale") },
          { authData: A.owner },
        ),
      ),
    ).toBe("aborted");
    // Still not live.
    expect(await code(marketing.resolveSite({ host: hostA }))).toBe("not_found");
  });

  it("publishes, and the public host read serves only the live copy", async () => {
    const live = await marketing.publishSite(
      { idempotencyKey: idem(), version: 1 },
      { authData: A.owner },
    );
    expect(live).toMatchObject({ unpublishedChanges: false });
    expect(live.publishedAt).not.toBeNull();

    await marketing.saveSite(
      { idempotencyKey: idem(), version: 1, draft: doc("Draft only") },
      { authData: A.owner },
    );
    const pub = await marketing.resolveSite({ host: hostA.toUpperCase() });
    expect(pub.site.pages[0]!.title.en).toBe("Falcons");
    expect(pub.academy).toMatchObject({ defaultLocale: "en" });
    expect(pub.academy).not.toHaveProperty("id");
    expect(await code(marketing.resolveSite({ host: "nobody.sites.academorix.test" }))).toBe(
      "not_found",
    );
  });

  it("names one canonical host and the publish time (SEO audit C1, L5)", async () => {
    const live = await marketing.siteEditor({ authData: A.owner });
    // No custom domain yet: the slug host is the canonical one, whatever the case asked in.
    const bySlug = await marketing.resolveSite({ host: hostA.toUpperCase() });
    expect(bySlug.primaryHost).toBe(hostA);
    expect(bySlug.publishedAt).toBe(live.publishedAt);

    // A pending website domain changes nothing and serves nothing.
    const own = `${testSlug("www")}.example.test`;
    await tenancy.addCustomDomain(
      { idempotencyKey: idem(), hostname: own, purpose: "website" },
      { authData: A.owner },
    );
    expect((await marketing.resolveSite({ host: hostA })).primaryHost).toBe(hostA);
    expect(await code(marketing.resolveSite({ host: own }))).toBe("not_found");

    // (A verified domain becoming the canonical host is tested where domains live:
    // services/platform/tenancy/src/modules/site/__tests__/site-host.test.ts, `academySiteHosts`.)
    // The answer still carries no tenant id and nothing about a person.
    const wire = await marketing.resolveSite({ host: hostA });
    expect(Object.keys(wire).sort()).toEqual([
      "academy",
      "moved",
      "primaryHost",
      "publishedAt",
      "site",
    ]);
    // The current apex is not a former one: nothing redirects.
    expect(wire.moved).toBe(false);
    expect(Object.keys(wire.academy).sort()).toEqual(
      ["brandColor", "country", "defaultLocale", "logoUrl", "name", "slug", "theme"].sort(),
    );
    expect(wire.academy).not.toHaveProperty("id");
  });

  it("serves the favicon a browser can load: an https one as is, an upload only by its public copy", async () => {
    await tenancy.saveTenantTheme(
      {
        idempotencyKey: idem(),
        theme: {
          logo: { light: null, dark: null },
          favicon: "https://cdn.example.test/icon.png",
          primary: "#1D4ED8",
          accent: null,
          radius: "lg",
          fontId: null,
          defaultMode: "system",
          allowUserMode: true,
        },
      },
      { authData: A.owner },
    );
    expect((await marketing.resolveSite({ host: hostA })).academy.theme?.favicon).toBe(
      "https://cdn.example.test/icon.png",
    );
    // An uploaded favicon is a `fil_…` ref: the public answer carries its brand-assets copy once
    // files says it is public (clean + attached to this academy: files' public-brand-asset.test.ts),
    // never the ref. Anything files won't vouch for is no favicon at all.
    const { file } = await files.requestUpload(
      {
        idempotencyKey: idem(),
        purpose: "brand_logo",
        name: "icon.png",
        mime: "image/png",
        sizeBytes: 10,
      },
      { authData: A.owner },
    );
    expect(await publicFavicon(A.tenantId, file.id)).toBeNull();
    expect(await publicFavicon(B.tenantId, file.id)).toBeNull();
    expect(await publicFavicon(A.tenantId, "https://cdn.example.test/i.png")).toBe(
      "https://cdn.example.test/i.png",
    );
    expect(await publicFavicon(A.tenantId, null)).toBeNull();
  });

  it("needs site.content.edit", async () => {
    expect(await code(marketing.siteEditor({ authData: A.coach }))).toBe("permission_denied");
    expect(
      await code(
        marketing.saveSite(
          { idempotencyKey: idem(), version: 2, draft: doc("x") },
          { authData: A.frontDesk },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("isolation: academy B never sees or moves A's site", async () => {
    const b = await marketing.siteEditor({ authData: B.owner });
    expect(b.version).toBe(0);
    expect(b.draft.pages[0]!.title.en).not.toBe("Draft only");
    // B's first save creates B's own row; A's stays at its version.
    await marketing.saveSite(
      { idempotencyKey: idem(), version: 0, draft: doc("Bees") },
      { authData: B.owner },
    );
    expect((await marketing.siteEditor({ authData: A.owner })).version).toBe(2);
    expect((await marketing.resolveSite({ host: hostA })).site.pages[0]!.title.en).toBe("Falcons");
  });
});
