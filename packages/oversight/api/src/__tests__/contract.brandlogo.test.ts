import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { BRAND_LOGO_MAX_BYTES, isApiError } from "../index";

/*
 * The brand's logo files (design canvas, boards CcBrandSetupP1 and P2), in the style of
 * contract.settings.test.ts: the draft keeps the name and size of each chosen file (light, dark,
 * tab icon), nothing else; the image is never kept and nothing is uploaded.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;
const key = (() => {
  let n = 0;
  return () => `brandlogo-test-${(n += 1)}`;
})();

async function make(authorityId: string) {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
  const official = (await api.demo!.listDemoOfficials()).find(
    (o) => o.role === "head_of_licensing",
  )!;
  await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
  return api;
}

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to fail");
};

describe.each(AUTHORITIES)("brand logo files (%s)", (authorityId) => {
  it("carries the authority's crest as two public paths, kept while the brand is a draft", async () => {
    const api = await make(authorityId);
    const crest = (await api.getSession())!.authority.brand.crest;
    const slug = authorityId === "auth_nysa" ? "nysa" : "cryso";
    expect(crest).toEqual({
      light: `/crests/${slug}-crest-light.svg`,
      dark: `/crests/${slug}-crest-dark.svg`,
    });
    // The screen shows it only once the brand is published: before, the initials stand in.
    await api.demo!.setDemoShow({ show: "brandNotPublished", on: true, idempotencyKey: key() });
    const draft = (await api.getSession())!.authority.brand;
    expect(draft.published).toBe(false);
    expect(draft.crest).toEqual(crest);
  });

  it("starts with no logo: the mark is the initials", async () => {
    const api = await make(authorityId);
    expect((await api.getBrandSettings()).draft.logo).toBeUndefined();
  });

  it("keeps the name and size of each chosen file in the draft, and counts it as a change", async () => {
    const api = await make(authorityId);
    const before = await api.getBrandSettings();
    const saved = await api.saveBrandDraft({
      ...before.draft,
      logo: {
        light: { name: " logo-light.svg ", bytes: 14_000 },
        dark: { name: "logo-dark.PNG", bytes: 15_000 },
      },
      idempotencyKey: key(),
    });
    expect(saved.draft.logo).toEqual({
      light: { name: "logo-light.svg", bytes: 14_000 },
      dark: { name: "logo-dark.PNG", bytes: 15_000 },
    });
    expect(saved.changes).toBe(1);
    // Nothing reaches anyone before it is published, and the session has no picture to show.
    expect(JSON.stringify(await api.getSession())).not.toContain("logo-light");
    const discarded = await api.discardBrandDraft({ idempotencyKey: key() });
    expect(discarded.draft.logo).toBeUndefined();
    expect(discarded.changes).toBe(0);
  });

  it("publishes the draft's files with the brand, and the reset takes them back", async () => {
    const api = await make(authorityId);
    const before = await api.getBrandSettings();
    await api.saveBrandDraft({
      ...before.draft,
      logo: { tab: { name: "icon.png", bytes: 3_000 } },
      idempotencyKey: key(),
    });
    const published = await api.publishBrand({ idempotencyKey: key() });
    expect(published.published?.logo).toEqual({ tab: { name: "icon.png", bytes: 3_000 } });
    expect(published.changes).toBe(0);
    await api.saveBrandDraft({ ...published.draft, logo: undefined, idempotencyKey: key() });
    expect((await api.getBrandSettings()).changes).toBe(1);
  });

  it("refuses a file that is not an SVG or a PNG, one over 2 MB and a slot it does not know", async () => {
    const api = await make(authorityId);
    const { draft } = await api.getBrandSettings();
    const attempt = (logo: unknown) =>
      failure(() => api.saveBrandDraft({ ...draft, logo: logo as never, idempotencyKey: key() }));
    for (const [logo, field] of [
      [{ light: { name: "logo.exe", bytes: 100 } }, "logo.light"],
      [{ light: { name: "logo.svg", bytes: BRAND_LOGO_MAX_BYTES + 1 } }, "logo.light"],
      [{ dark: { name: "logo.svg", bytes: 0 } }, "logo.dark"],
      [{ tab: { name: "../logo.png", bytes: 100 } }, "logo.tab"],
      [{ tab: { name: "x".repeat(81) + ".png", bytes: 100 } }, "logo.tab"],
      [{ favicon: { name: "logo.png", bytes: 100 } }, "logo.favicon"],
    ] as const) {
      const error = await attempt(logo);
      expect(isApiError(error, "invalid_argument")).toBe(true);
      expect((error as { details: { field: string }[] }).details.map((d) => d.field)).toEqual([
        field,
      ]);
    }
    expect((await api.getBrandSettings()).draft.logo).toBeUndefined();
  });

  it("is cleared by the reset", async () => {
    const api = await make(authorityId);
    const { draft } = await api.getBrandSettings();
    await api.saveBrandDraft({
      ...draft,
      logo: { light: { name: "logo.svg", bytes: 100 } },
      idempotencyKey: key(),
    });
    await api.demo!.resetDemoData({ idempotencyKey: key() });
    const official = (await api.demo!.listDemoOfficials()).find(
      (o) => o.role === "head_of_licensing",
    )!;
    await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
    expect((await api.getBrandSettings()).draft.logo).toBeUndefined();
  });
});
