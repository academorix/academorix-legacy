/*
 * The fast-tier golden set's shape and its own checks (ACA-2642). Pure: the set is read by the
 * caller (golden.json beside this file) and handed in, so the test and the run share one loader.
 *
 * The set is SYNTHETIC ONLY: invented names, places, amounts and threads, never academy data.
 * `validateGolden` refuses a set that is too small, unbalanced between English and Arabic, names a
 * system prompt it does not define, lacks a reference answer, or carries something that looks
 * like contact data (an e-mail address or a phone number), so a real record cannot slip in.
 */

import type { Expectation } from "./score";

/** The fast-tier jobs the set covers (services/platform/ai/src/modules/ai/functions/routing.function.ts TIER_MAP, fast entries). */
export const JOBS = ["classify", "triage", "extract", "title", "short-reply", "translate"] as const;
export type Job = (typeof JOBS)[number];

/** The two languages the eval scores separately. */
export type Lang = "en" | "ar";

/** One golden case. */
export interface GoldenCase {
  /** Stable id, e.g. "classify-ar-03". */
  id: string;
  job: Job;
  /** The product capability the case mirrors (a fast-tier `TIER_MAP` key). */
  capability: string;
  /** The language the model reads. */
  lang: Lang;
  /** The language the model must answer in. */
  outLang: Lang;
  /** A key of `GoldenSet.systems`. */
  system: string;
  /** The user turn. */
  prompt: string;
  expect: Expectation;
  /** A model answer written by hand that must score 1.0 (proves the rubric can be met). */
  reference: string;
}

/** The whole set as golden.json holds it. */
export interface GoldenSet {
  set: string;
  version: string;
  note: string;
  systems: Record<string, string>;
  cases: GoldenCase[];
}

/** The smallest set the eval accepts (CTO brief: at least 40 prompts). */
export const MIN_CASES = 40;

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/;
const PHONE = /(?:\+|00)\d[\d\s-]{7,}\d/;

/** The problems with a set; empty when it may run. */
export function validateGolden(g: GoldenSet): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  if (g.cases.length < MIN_CASES)
    problems.push(`only ${g.cases.length} cases (at least ${MIN_CASES})`);
  const en = g.cases.filter((c) => c.lang === "en").length;
  const ar = g.cases.filter((c) => c.lang === "ar").length;
  if (Math.abs(en - ar) > 2) problems.push(`unbalanced: ${en} English, ${ar} Arabic`);
  for (const job of ["classify", "extract", "short-reply"] as const)
    if (!g.cases.some((c) => c.job === job)) problems.push(`no ${job} case`);
  for (const c of g.cases) {
    if (ids.has(c.id)) problems.push(`${c.id}: duplicate id`);
    ids.add(c.id);
    if (!JOBS.includes(c.job)) problems.push(`${c.id}: unknown job ${String(c.job)}`);
    if (c.lang !== "en" && c.lang !== "ar") problems.push(`${c.id}: lang must be en or ar`);
    if (c.outLang !== "en" && c.outLang !== "ar")
      problems.push(`${c.id}: outLang must be en or ar`);
    if (!g.systems[c.system]) problems.push(`${c.id}: unknown system ${c.system}`);
    if (!c.prompt.trim()) problems.push(`${c.id}: empty prompt`);
    if (!c.reference.trim()) problems.push(`${c.id}: no reference answer`);
    if (EMAIL.test(c.prompt) || PHONE.test(c.prompt))
      problems.push(`${c.id}: looks like contact data (synthetic only)`);
  }
  return problems;
}

/** The system prompt a case runs with. */
export const systemOf = (g: GoldenSet, c: GoldenCase): string => g.systems[c.system] ?? "";
