import { sport, validateSite, type SiteDocument } from "@academorix/domain";

import type { DemoWorld } from "./demo-world";

/*
 * The Elite Sports Academy demo website (staging launch item: `elite.<sites apex>` must serve
 * end to end). A classic (v1) document built ONLY from what the demo world already says about
 * the academy: its name, sports, branches (name, address, city, facilities) and the terms text
 * its policies seed publishes (`terms`, passed in). No claim, price, date, contact detail or
 * person is written here that the demo data does not hold. Pure: no Encore, no I/O — the seed
 * block (tenancy/demo-world-site.ts) saves and publishes it through marketing's own endpoints.
 */

/** Join `xs` as "a, b and c". */
const list = (xs: readonly string[]): string =>
  xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;

const unique = (xs: readonly string[]): string[] => [...new Set(xs)];

/** The home page's document for the demo academy; `terms` is its terms-of-enrolment text. */
export function eliteSiteDocument(world: DemoWorld, terms: string): SiteDocument {
  const name = world.tenant.name;
  const sports = world.tenant.sports.filter((s) => s.enabled).map((s) => sport(s.sportKey).name);
  const cities = unique(world.branches.map((b) => b.city));
  const subtitle = `${list(sports)} in ${list(cities)}.`;
  const doc: SiteDocument = {
    defaultLocale: "en",
    menus: {
      header: [{ label: { en: "Terms" }, href: "/terms" }],
      footer: [{ label: { en: "Terms and conditions" }, href: "/terms" }],
    },
    pages: [
      {
        path: "/",
        title: { en: "Home" },
        sections: [
          { kind: "hero", title: { en: name }, subtitle: { en: subtitle } },
          {
            kind: "features",
            title: { en: "Where we train" },
            items: world.branches.map((b) => ({
              title: { en: b.name },
              body: {
                en: `${b.address}, ${b.city}. ${b.facilities.join(", ")}.`,
              },
            })),
          },
        ],
        seo: { title: { en: name }, description: { en: `${name}: ${subtitle}` } },
      },
      {
        path: "/terms",
        title: { en: "Terms and conditions" },
        sections: [{ kind: "text", title: { en: "Terms of enrolment" }, body: { en: terms } }],
      },
    ],
    seo: { title: { en: name }, description: { en: `${name}: ${subtitle}` } },
  };
  const problems = validateSite(doc);
  if (problems.length) throw new Error(`demo site is invalid: ${problems[0]}`);
  return doc;
}

/** JSON with object keys sorted: a document read back from jsonb orders its keys differently. */
const canonical = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : x,
  );

/** Whether two site documents say the same thing, whatever their key order. */
export const sameDoc = (a: unknown, b: unknown): boolean => canonical(a) === canonical(b);
