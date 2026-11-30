/**
 * BUILD-TIME FALLBACK SNAPSHOT of the resource library (see `../local.constant.ts`). The loader serves it
 * only when the dataset has no document of a type; the Studio seed turns it into
 * `seed/library.ndjson`. Case studies have no published fallback on purpose: illustrative
 * drafts live only in `apps/academorix/cms/scripts/case-study-drafts.ts` and never render.
 */
import type { CopyLocale } from "../../../../functions/i18n/locale.function";

import type { LibraryType, LibraryTypeMap } from "../schema";
import { CHANGELOG } from "./changelog";
import { HELP_ARTICLES } from "./help.constant";
import { POSTS } from "./posts.constant";
import { TEMPLATES } from "./templates.constant";
import { WEBINARS } from "./webinars.constant";

type Pairs<T> = readonly Record<CopyLocale, T>[];

const split = <T>(pairs: Pairs<T>): Record<CopyLocale, readonly T[]> => ({
  en: pairs.map((p) => p.en),
  ar: pairs.map((p) => p.ar),
  ru: pairs.map((p) => p.ru),
});

export const LOCAL_LIBRARY: {
  [K in LibraryType]: Record<CopyLocale, readonly LibraryTypeMap[K][]>;
} = {
  post: split(POSTS),
  caseStudy: { en: [], ar: [], ru: [] },
  template: split(TEMPLATES),
  webinar: split(WEBINARS),
  changelogEntry: split(CHANGELOG),
  helpArticle: split(HELP_ARTICLES),
};

export { rich } from "./rich.constant";
