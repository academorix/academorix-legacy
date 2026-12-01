import type { WebsiteLocale, WebsiteProvider, WebsiteProviderInput } from "@academorix/api";

import { WORDING_LOCALES } from "./values.function.ts";

/*
 * Ops > Website > Providers, the plain logic (no React, so a test can load it): groups, search
 * and filters, the owner's open gaps, the public subprocessor list, the export, and the edit
 * form turned into the one write the server takes. The product status is never edited here: it
 * is the code's answer (`productStatus`), and a locked flag (`subprocessorLock`) stays as the
 * server says.
 */

export const WORDING_MAX = 80;
export const PURPOSE_MAX = 200;
export const LOCATION_MAX = 120;

export type ProviderView = "all" | "subprocessors" | "coming";

export function providerCounts(list: readonly WebsiteProvider[]): {
  total: number;
  subprocessors: number;
  coming: number;
  groups: number;
} {
  return {
    total: list.length,
    subprocessors: list.filter((p) => p.subprocessor).length,
    coming: list.filter((p) => p.productStatus === "coming").length,
    groups: new Set(list.map((p) => p.group)).size,
  };
}

const fold = (s: string): string => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

/** The wording shown for a language; English when that language has none (as the site does). */
export const wordingFor = (
  p: Pick<WebsiteProvider, "wording" | "name">,
  l: WebsiteLocale,
): string => p.wording[l]?.trim() || p.wording.en?.trim() || p.name;

export function filterProviders(
  list: readonly WebsiteProvider[],
  f: { query: string; view: ProviderView; group: string | null },
): WebsiteProvider[] {
  const q = fold(f.query.trim());
  return list.filter(
    (p) =>
      (f.view === "all" ||
        (f.view === "subprocessors" ? p.subprocessor : p.productStatus === "coming")) &&
      (f.group === null || p.group === f.group) &&
      (q === "" ||
        fold(p.name).includes(q) ||
        fold(p.key).includes(q) ||
        WORDING_LOCALES.some((l) => fold(p.wording[l] ?? "").includes(q))),
  );
}

/** Providers by group, in the order the endpoint lists the groups; a group with none is left out. */
export function groupProviders(
  list: readonly WebsiteProvider[],
  groups: readonly string[],
): { group: string; providers: WebsiteProvider[] }[] {
  const order = [...groups, ...list.map((p) => p.group).filter((g) => !groups.includes(g))];
  return [...new Set(order)]
    .map((group) => ({ group, providers: list.filter((p) => p.group === group) }))
    .filter((g) => g.providers.length > 0);
}

export type GapKind = "location" | "purpose";

/** What the owner still has to fill in: a subprocessor with no processing location or no purpose. */
export function ownerGaps(
  list: readonly WebsiteProvider[],
): { key: string; name: string; missing: GapKind[] }[] {
  return list
    .filter((p) => p.subprocessor)
    .map((p) => ({
      key: p.key,
      name: p.name,
      missing: [
        ...(p.processingLocation?.trim() ? [] : (["location"] as const)),
        ...(p.purpose.en?.trim() ? [] : (["purpose"] as const)),
      ] as GapKind[],
    }))
    .filter((g) => g.missing.length > 0);
}

/** The public list the flag feeds (`/trust/subprocessors`): every subprocessor of ours. */
export const trustList = (list: readonly WebsiteProvider[]): WebsiteProvider[] =>
  list.filter((p) => p.subprocessor);

const csvCell = (v: string): string => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export function providersCsv(list: readonly WebsiteProvider[]): string {
  const head = [
    "key",
    "name",
    "group",
    "product_status",
    "subprocessor",
    "processing_location",
    "wording_en",
    "changed_at",
  ];
  const lines = list.map((p) =>
    [
      p.key,
      p.name,
      p.group,
      p.productStatus,
      p.subprocessor ? "yes" : "no",
      p.processingLocation ?? "",
      p.wording.en ?? "",
      p.changedAt ?? "",
    ]
      .map(csvCell)
      .join(","),
  );
  return [head.join(","), ...lines].join("\r\n");
}

/* ------------------------------------------------------------------------------------------ */
/* The edit form                                                                              */
/* ------------------------------------------------------------------------------------------ */

export interface ProviderForm {
  showOnSite: boolean;
  wording: Record<WebsiteLocale, string>;
  subprocessor: boolean;
  processingLocation: string;
  purpose: Record<WebsiteLocale, string>;
}

const perLocale = (v: Partial<Record<WebsiteLocale, string>>): Record<WebsiteLocale, string> => ({
  en: v.en ?? "",
  ar: v.ar ?? "",
  ru: v.ru ?? "",
});

export const formFromProvider = (p: WebsiteProvider): ProviderForm => ({
  showOnSite: p.showOnSite,
  wording: perLocale(p.wording),
  subprocessor: p.subprocessor,
  processingLocation: p.processingLocation ?? "",
  purpose: perLocale(p.purpose),
});

/** Blank languages are dropped: the site then falls back to English (or the name). */
const clean = (v: Record<WebsiteLocale, string>): Partial<Record<WebsiteLocale, string>> =>
  Object.fromEntries(
    WORDING_LOCALES.flatMap((l) => (v[l].trim() ? [[l, v[l].trim()]] : [])),
  ) as Partial<Record<WebsiteLocale, string>>;

const sameText = (
  a: Partial<Record<WebsiteLocale, string>>,
  b: Partial<Record<WebsiteLocale, string>>,
): boolean => WORDING_LOCALES.every((l) => (a[l] ?? "") === (b[l] ?? ""));

/**
 * Only what changed, as the write the server takes; null when nothing changed. A locked flag is
 * never sent (the server would refuse a value that differs from its proof).
 */
export function providerInput(p: WebsiteProvider, f: ProviderForm): WebsiteProviderInput | null {
  const out: WebsiteProviderInput = {};
  if (f.showOnSite !== p.showOnSite) out.showOnSite = f.showOnSite;
  const wording = clean(f.wording);
  if (!sameText(wording, clean(perLocale(p.wording)))) out.wording = wording;
  if (!p.subprocessorLock && f.subprocessor !== p.subprocessor) out.subprocessor = f.subprocessor;
  const location = f.processingLocation.trim() || null;
  if (location !== (p.processingLocation?.trim() || null)) out.processingLocation = location;
  const purpose = clean(f.purpose);
  if (!sameText(purpose, clean(perLocale(p.purpose)))) out.purpose = purpose;
  return Object.keys(out).length ? out : null;
}

export type FormProblem = "location" | "purpose" | "wordingLong" | "purposeLong" | "locationLong";

/** What the server will refuse, so the form can say so first: a subprocessor feeds the trust page. */
export function formProblems(f: ProviderForm): FormProblem[] {
  const out: FormProblem[] = [];
  if (f.subprocessor && !f.processingLocation.trim()) out.push("location");
  if (f.subprocessor && !f.purpose.en.trim()) out.push("purpose");
  if (WORDING_LOCALES.some((l) => [...f.wording[l]].length > WORDING_MAX)) out.push("wordingLong");
  if (WORDING_LOCALES.some((l) => [...f.purpose[l]].length > PURPOSE_MAX)) out.push("purposeLong");
  if ([...f.processingLocation].length > LOCATION_MAX) out.push("locationLong");
  return out;
}

/** Languages with no site wording (the page warns; saving works). */
export const missingWording = (f: ProviderForm): WebsiteLocale[] =>
  WORDING_LOCALES.filter((l) => !f.wording[l].trim());
