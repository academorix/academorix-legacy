import { SURFACES, type Surface } from "./frontmatter.ts";
import { MORE, TAB_BAR } from "./help-nav.ts";
import { pageStatus } from "./products.ts";

/**
 * What a product tab's own page says about the product (Help canvas v3, HelpProductLanding board;
 * docs plan section 5, ACA-2681), worked out from its pages' frontmatter and flags.ts, never typed:
 * the newest `updated` day, the apps its pages apply to, each section's page count and whether a
 * section is off until the academy asks for it, and two neighbouring tabs for "Not in this tab?".
 *
 * Plain TypeScript a Node test can run as it is: no enums, imports with their extension.
 */

/** The frontmatter a tab's page reads from each of its articles. */
export interface LandingPage {
  /** The page's path after the language: `[product, section, page]`. */
  slugs: readonly string[];
  product: string;
  status: string;
  appliesTo: readonly Surface[];
  updated: string;
}

/** One sidebar section of the tab, as its card on the tab's page shows it. */
export interface LandingSection {
  /** The section's folder slug (`attendance`). */
  slug: string;
  pages: number;
  /**
   * Every page in the section is about a module that is off by default in production (the
   * "Off until your academy asks" badge, from flags.ts through `pageStatus`).
   */
  offByDefault: boolean;
}

export interface ProductLanding {
  product: string;
  /** How many articles the tab holds. */
  pages: number;
  /** The newest `updated` day of the tab's articles (`YYYY-MM-DD`), or `null` without articles. */
  updated: string | null;
  /** The apps the tab's articles apply to, in the frontmatter's order of surfaces. */
  surfaces: Surface[];
  /** The tab's sections, in the order their first article comes in `pages`. */
  sections: LandingSection[];
}

/** The facts of `product`'s tab, from every article (any product; the others are left out). */
export function productLanding(product: string, pages: readonly LandingPage[]): ProductLanding {
  const own = pages.filter((p) => p.slugs[0] === product && p.slugs.length >= 2);
  let updated: string | null = null;
  const used = new Set<Surface>();
  const bySection = new Map<string, { pages: number; offByDefault: boolean }>();
  for (const page of own) {
    if (updated === null || page.updated > updated) updated = page.updated;
    for (const s of page.appliesTo) used.add(s);
    // A page is a section's only when it sits in that section's folder (`product/section/page`).
    if (page.slugs.length < 3) continue;
    const slug = page.slugs[1] ?? "";
    const off = pageStatus(page.product, page.status)?.kind === "academy";
    const seen = bySection.get(slug);
    if (seen) {
      seen.pages += 1;
      seen.offByDefault = seen.offByDefault && off;
    } else bySection.set(slug, { pages: 1, offByDefault: off });
  }
  return {
    product,
    pages: own.length,
    updated,
    surfaces: SURFACES.filter((s) => used.has(s)),
    sections: [...bySection].map(([slug, facts]) => ({ slug, ...facts })),
  };
}

/** The products in the navigation's order: the tab row, then the More grid. */
const NAV_ORDER: readonly string[] = [...TAB_BAR, ...MORE];

/**
 * "Not in this tab?": the next `count` products after `product` in the navigation's order (the tab
 * row, then More, round again), skipping Start here and any product without pages. Academorix
 * points to App and Pay, as the board does.
 */
export function neighbourTabs(product: string, withPages: readonly string[], count = 2): string[] {
  const has = new Set(withPages);
  const at = NAV_ORDER.indexOf(product);
  const out: string[] = [];
  for (let step = 1; step < NAV_ORDER.length && out.length < count; step++) {
    const next = NAV_ORDER[(Math.max(at, 0) + step) % NAV_ORDER.length] ?? "";
    if (next !== product && next !== "start" && has.has(next)) out.push(next);
  }
  return out;
}
