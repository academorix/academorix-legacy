/**
 * The server reader of the compare pages (ACA-3094): what `/compare` and `/compare/<slug>` print,
 * in a page's language. Server only.
 *
 * The Academorix cells come only from `getAcademorixColumn` (the one column every page shares,
 * built from development's landing truth and settled claims); the competitor cells only from the
 * cited facts of `compare-pages.constant.ts`. This reader puts the two side by side by topic and
 * adds the row headings; it never writes a cell of either column itself.
 */
import { draftMode } from "next/headers";

import type { Locale } from "@/src/functions/i18n/locale.function";
import {
  COMPARE_TOPICS,
  type CompareTopic,
  type OurCell,
} from "@/src/constants/marketing/content/compare-column.constant";
import {
  COMPARE_PUBLISHED,
  COMPETITOR_IDS,
  COMPETITORS,
  compareCopy,
  competitorCell,
  publishedCompetitors,
  type Competitor,
  type CompetitorCell,
  type CompetitorId,
} from "@/src/constants/marketing/content/compare-pages.constant";
import type { CompareCopy } from "@/src/constants/marketing/content/compare-words.constant";

import { getAcademorixColumn } from "./compare-column.function";

/** One row of a compare page. */
export interface CompareRow {
  readonly topic: CompareTopic;
  /** The row's heading in the page's language. */
  readonly label: string;
  readonly ours: OurCell;
  readonly theirs: CompetitorCell;
}

/** Everything one compare page prints. */
export interface ComparePage {
  readonly competitor: Competitor;
  readonly copy: CompareCopy;
  readonly rows: readonly CompareRow[];
}

/**
 * True while the request is a draft-mode preview (the Studio's preview); false outside a request
 * (`generateStaticParams`, the build), so a static render never shows an unpublished page.
 */
export async function isPreview(): Promise<boolean> {
  try {
    return (await draftMode()).isEnabled;
  } catch {
    return false;
  }
}

/** True when a page may render: published, or previewed in draft mode. */
export async function isCompareVisible(id: CompetitorId): Promise<boolean> {
  return COMPARE_PUBLISHED[id] || (await isPreview());
}

/** The pages the hub links to: the published ones, or every page in a preview. */
export async function hubCompetitors(): Promise<readonly Competitor[]> {
  const ids = (await isPreview()) ? COMPETITOR_IDS : publishedCompetitors();
  return ids.map((id) => COMPETITORS[id]);
}

/** One compare page in `locale`: the shared Academorix column beside the competitor's cited facts. */
export async function getComparePage(id: CompetitorId, locale: Locale): Promise<ComparePage> {
  const copy = compareCopy(locale);
  const column = await getAcademorixColumn(locale);
  return {
    competitor: COMPETITORS[id],
    copy,
    rows: COMPARE_TOPICS.map((topic) => ({
      topic,
      label: copy.topics[topic],
      ours: column[topic],
      theirs: competitorCell(id, topic),
    })),
  };
}
