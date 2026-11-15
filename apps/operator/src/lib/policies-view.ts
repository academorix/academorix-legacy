import type {
  SitePolicyContent,
  SitePolicyProblem,
  SitePolicyRecordKind,
} from "@academorix/domain";

import { WORD_LOCALES, type WordLocale } from "./words-text.ts";

/*
 * What the Policy templates screen shows (Ops → Website → Policy templates): the platform's
 * starting text for an academy's privacy, refund and terms pages, one card per kind with its
 * versions, and the form an operator edits a new version in. Pure: the data layer
 * (`policies-data.ts`) maps the server's answer into these shapes; the rules about what a
 * template may hold are the domain's (`policyProblems`), the same ones the server runs.
 */

/** The kinds that have a platform template (the domain's `SITE_POLICY_RECORD_KINDS`; a type here keeps this file free of runtime imports). */
export const POLICY_KINDS: readonly SitePolicyRecordKind[] = ["privacy", "refunds", "terms"];

type PerLocale<T> = Readonly<Record<WordLocale, T>>;

export interface PolicyVersion {
  kind: SitePolicyRecordKind;
  version: number;
  publishedAt: string;
  publishedBy: string;
  note: string | null;
  content: SitePolicyContent;
}

export interface PolicyCard {
  kind: SitePolicyRecordKind;
  /** The newest version, or null while no template exists for the kind. */
  latest: PolicyVersion | null;
  /** Every version, newest first (the latest included). */
  versions: readonly PolicyVersion[];
}

/** One card per kind, in the order of the kinds; versions newest first. */
export function cardsOf(rows: readonly PolicyVersion[]): PolicyCard[] {
  return POLICY_KINDS.map((kind) => {
    const versions = rows.filter((r) => r.kind === kind).sort((a, b) => b.version - a.version);
    return { kind, latest: versions[0] ?? null, versions };
  });
}

/** A section as the form edits it: paragraphs are one text per language, blank lines between them. */
export interface PolicyFormSection {
  id: string;
  /** A section that came from the template keeps its id; a new one may be given one. */
  isNew: boolean;
  heading: PerLocale<string>;
  paragraphs: PerLocale<string>;
}

export interface PolicyForm {
  title: PerLocale<string>;
  sections: readonly PolicyFormSection[];
}

const each = <T>(f: (l: WordLocale) => T): Record<WordLocale, T> =>
  Object.fromEntries(WORD_LOCALES.map((l) => [l, f(l)])) as Record<WordLocale, T>;

export const paragraphsText = (ps: readonly string[] | undefined): string =>
  (ps ?? []).join("\n\n");

/** The paragraphs a text holds: blank lines separate them, empty ones are dropped. */
export const paragraphsOf = (text: string): string[] =>
  text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

export const formOf = (c: SitePolicyContent | null): PolicyForm => ({
  title: each((l) => c?.title[l] ?? ""),
  sections: (c?.sections ?? []).map((s) => ({
    id: s.id,
    isNew: false,
    heading: each((l) => s.heading[l] ?? ""),
    paragraphs: each((l) => paragraphsText(s.paragraphs[l])),
  })),
});

export const contentOf = (f: PolicyForm): SitePolicyContent => ({
  title: each((l) => f.title[l].trim()),
  sections: f.sections.map((s) => ({
    id: s.id.trim(),
    heading: each((l) => s.heading[l].trim()),
    paragraphs: each((l) => paragraphsOf(s.paragraphs[l])),
  })),
});

/** A section id that no other section has: `section-2`, `section-3` … */
export function freshSectionId(existing: readonly { id: string }[]): string {
  const taken = new Set(existing.map((s) => s.id));
  for (let n = existing.length + 1; ; n++) if (!taken.has(`section-${n}`)) return `section-${n}`;
}

export const blankSection = (existing: readonly { id: string }[]): PolicyFormSection => ({
  id: freshSectionId(existing),
  isNew: true,
  heading: { en: "", ar: "", ru: "" },
  paragraphs: { en: "", ar: "", ru: "" },
});

export interface PolicyIssue {
  problem: SitePolicyProblem;
  locale?: WordLocale;
  section?: string;
}

export const issuesIn = (
  issues: readonly PolicyIssue[],
  where: { locale?: WordLocale; section?: string | null },
): PolicyIssue[] =>
  issues.filter(
    (i) =>
      (where.locale === undefined || i.locale === where.locale) &&
      (where.section === undefined || (i.section ?? null) === where.section),
  );

/** Whether the form differs from what a version holds (so Publish has something to say). */
export const sameContent = (a: SitePolicyContent | null, b: PolicyForm): boolean =>
  JSON.stringify(contentOf(formOf(a))) === JSON.stringify(contentOf(b));

export const canAddSection = (f: PolicyForm, max: number): boolean => f.sections.length < max;
