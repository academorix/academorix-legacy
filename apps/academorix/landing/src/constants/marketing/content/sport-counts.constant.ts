/**
 * The two sport numbers the home page states, counted rather than typed so they cannot drift:
 * sports coded in the registry (`@academorix/domain`) and sports with a page on this site (the
 * `sport` documents). The English answer and its Arabic and Russian drafts (`./ar/pages.constant.ts`,
 * `./ru/pages.constant.ts`) are built from the same counts, so a new sport or page updates all three.
 * The live site shows what was last imported into Sanity: re-run the seed after either changes.
 */
import { REGISTRY_SPORTS } from "@academorix/domain";

import { SPORT_DOCS } from "./docs/sports.constant";
import { DOCS as LAND_SPORT_DOCS } from "./docs/land/sports.constant";

/** Sports coded in the registry (the universal profile not counted). */
export const REGISTRY_SPORT_COUNT = REGISTRY_SPORTS.length;

/**
 * Registry sports with their own page (`/sports/[slug]`): the earlier sport documents plus the
 * 2026-11 redesign's (`docs/land/sports.constant.ts`), counted once per slug, for a registry sport.
 */
export const SPORT_PAGE_COUNT = new Set(
  [...SPORT_DOCS, ...LAND_SPORT_DOCS]
    .filter((d) => d._type === "sport")
    .map((d) => d.slug)
    .filter((slug) => (REGISTRY_SPORTS as readonly string[]).includes(slug)),
).size;

/** The home FAQ's answer to "Which sports does it support?". */
export const SPORTS_FAQ_ANSWER = `Academorix has ${REGISTRY_SPORT_COUNT} sports coded in its sport registry, each with its own words, and pages on this site for ${SPORT_PAGE_COUNT} of them. Any other sport runs today on the universal profile.`;
