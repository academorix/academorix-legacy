/**
 * `/llms.txt` drift test (phase 4): the file lists exactly the public documents the sitemap lists
 * (indexable pages, sports, solutions, resources and legal, minus hidden pages), never the app,
 * sign-in or an internal route. Uses the local content snapshot, like the other content tests.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import "../../../tools/scripts/ts-resolve.mjs";

// After the resolver is registered (the snapshot imports extensionless paths).
const { LOCAL_DOCS, LOCAL_SITE_SETTINGS } = await import("../lib/marketing/content/local.ts");
const { LLMS_EXCLUDED, LLMS_SUMMARY, llmsTxt } = await import("../lib/marketing/llms.ts");

const SITE = "https://academorix.com";
const pathOf = (d) =>
  d._type === "page"
    ? d.path
    : `/${{ sport: "sports", solution: "solutions", resource: "resources", legal: "legal" }[d._type]}/${d.slug}`;
const hidden = LOCAL_SITE_SETTINGS.careersVisible ? [] : ["/careers"];
const types = ["page", "sport", "solution", "resource", "legal"];
const indexable = types.flatMap((t) =>
  LOCAL_DOCS[t].filter((d) => !d.seo.noIndex && !hidden.includes(pathOf(d))),
);
const body = llmsTxt({
  siteName: "Academorix",
  siteUrl: SITE,
  summary: LLMS_SUMMARY,
  sections: types.map((t) => ({
    title: t,
    docs: LOCAL_DOCS[t]
      .filter((d) => !d.seo.noIndex && !hidden.includes(pathOf(d)))
      .map((d) => ({ title: d.title, path: pathOf(d), description: d.seo.description })),
  })),
});
const links = [...body.matchAll(/\]\((https:\/\/academorix\.com[^)]*)\)/g)].map((m) => m[1]);

describe("llms.txt", () => {
  it("starts with the site name and a one-line summary", () => {
    assert.match(body, /^# Academorix\n\n> Academorix is software for sports academies/);
  });

  it("lists every public document the sitemap lists, once", () => {
    const want = indexable
      .map((d) => pathOf(d))
      .filter((p) => !LLMS_EXCLUDED.test(p))
      .map((p) => `${SITE}${p === "/" ? "" : p}`)
      .sort();
    assert.deepEqual([...links].sort(), want);
    assert.equal(new Set(links).size, links.length);
  });

  it("never lists the app, sign-in, hidden pages or a noindex document", () => {
    for (const l of links)
      assert.doesNotMatch(l, /\/(app|auth|api|console|dashboard|pay|join|share)(\/|$)/);
    for (const p of hidden) assert.ok(!links.includes(`${SITE}${p}`));
    for (const t of types)
      for (const d of LOCAL_DOCS[t].filter((x) => x.seo.noIndex))
        assert.ok(!links.includes(`${SITE}${pathOf(d)}`), pathOf(d));
  });
});
