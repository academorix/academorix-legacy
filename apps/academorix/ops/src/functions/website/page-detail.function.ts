import type {
  WebsiteChangeSummary,
  WebsiteCheck,
  WebsiteCheckProblem,
  WebsiteContentLocale,
  WebsitePageVersion,
  WebsitePublishPreview,
  WebsiteSectionRow,
} from "@academorix/api";

import { LANGUAGE_ORDER } from "./site-languages.function.ts";

/*
 * Ops > Website > Page detail (pure): what a publish says it will do, the checks that block it,
 * the preview address, and the shape of the history. No React and no words.
 */

export type PreviewDevice = "desktop" | "phone";
export type PreviewTheme = "light" | "dark";

/** The width the preview is drawn at (px); the pane scales it down, never crops. */
export const PREVIEW_WIDTH: Readonly<Record<PreviewDevice, number>> = {
  desktop: 1280,
  phone: 390,
};

/**
 * The page the preview shows: the landing's origin and the language's path. The theme travels as a
 * query the landing may read; the page is the same either way when it does not.
 */
export function previewUrl(
  origin: string,
  path: string,
  options: { theme?: PreviewTheme } = {},
): string {
  const base = origin.replace(/\/+$/, "");
  const p = path.startsWith("/") ? path : `/${path}`;
  const query = options.theme ? `?theme=${options.theme}` : "";
  return `${base}${p}${query}`;
}

/** Only an https address (or localhost in local work) may be framed or opened. */
export const isSafeOrigin = (origin: string): boolean =>
  /^https:\/\/|^http:\/\/localhost[:/]/.test(origin);

/** A change in the publish summary, one line per section and language. */
export interface SummaryLine {
  id: string;
  locale: WebsiteContentLocale;
  sectionLabel: string | null;
  change: WebsiteChangeSummary["change"];
  words: number;
}

export function summaryLines(changes: readonly WebsiteChangeSummary[]): SummaryLine[] {
  return changes.map((c, i) => ({
    id: `${c.locale}:${c.sectionKey ?? "document"}:${i}`,
    locale: c.locale,
    sectionLabel: c.sectionLabel,
    change: c.change,
    words: c.words,
  }));
}

/** How many different sections the publish touches (the "2 sections" count). */
export function sectionsTouched(changes: readonly WebsiteChangeSummary[]): number {
  return new Set(changes.map((c) => c.sectionKey ?? "document")).size;
}

/** The languages that keep their words: those not published now. */
export function staysAsIs(preview: Pick<WebsitePublishPreview, "locales">): WebsiteContentLocale[] {
  return LANGUAGE_ORDER.filter((l) => !preview.locales.includes(l));
}

export interface FailedCheck {
  id: WebsiteCheck["id"];
  blocking: boolean;
  problems: WebsiteCheckProblem[];
}

/** The checks that did not pass, blocking ones first. */
export function failedChecks(preview: Pick<WebsitePublishPreview, "checks">): FailedCheck[] {
  return preview.checks
    .filter((c) => !c.ok)
    .map((c) => ({ id: c.id, blocking: c.blocking, problems: c.problems }))
    .sort((a, b) => Number(b.blocking) - Number(a.blocking));
}

export const blockingFailures = (preview: Pick<WebsitePublishPreview, "checks">): number =>
  preview.checks.filter((c) => !c.ok && c.blocking).length;

/** The checks that passed, in the server's order. */
export const passedChecks = (preview: Pick<WebsitePublishPreview, "checks">): WebsiteCheck[] =>
  preview.checks.filter((c) => c.ok);

/** Whether the publish button may be pressed: the server says so, and the operator may write. */
export const canPublishNow = (preview: WebsitePublishPreview, canEdit: boolean): boolean =>
  canEdit && preview.canPublish && preview.locales.length > 0;

/**
 * Languages that have a draft touching some section, with how many sections are ahead of what
 * visitors read (the line under the page title: "Russian has 2 sections ahead").
 */
export function draftAhead(
  sections: readonly WebsiteSectionRow[],
): { locale: WebsiteContentLocale; sections: number }[] {
  const out: { locale: WebsiteContentLocale; sections: number }[] = [];
  for (const l of LANGUAGE_ORDER) {
    const n = sections.filter((s) => s.draftLocales.includes(l)).length;
    if (n > 0) out.push({ locale: l, sections: n });
  }
  return out;
}

/** What the history entry is, for the chip: a published version has its number. */
export type HistoryKind = "published" | "draft" | "restored" | "discarded" | "other";

export function historyKind(v: Pick<WebsitePageVersion, "action">): HistoryKind {
  switch (v.action) {
    case "published":
      return "published";
    case "draft_saved":
      return "draft";
    case "restored":
      return "restored";
    case "draft_discarded":
      return "discarded";
    default:
      return "other";
  }
}

/** Only a live copy that the server calls restorable, and only for an operator who may write. */
export const canRestore = (v: WebsitePageVersion, canEdit: boolean): boolean =>
  canEdit && v.restorable && v.action === "published";

/** The field names an entry touched, as a short list ("hero, seo"); empty when none. */
export const fieldsText = (v: Pick<WebsitePageVersion, "fields">, max = 4): string => {
  const shown = v.fields.slice(0, max).join(", ");
  return v.fields.length > max ? `${shown} +${v.fields.length - max}` : shown;
};

/** A page's schedule: the clock reads `scheduledFor`; a past instant is shown as due now. */
export const isScheduled = (row: { status: string; scheduledFor: string | null }): boolean =>
  row.status === "scheduled" && Boolean(row.scheduledFor);
