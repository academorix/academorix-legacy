import excused from "./publish-excused.json" with { type: "json" };
import { REVIEWED_PRODUCTS } from "./products.ts";

/**
 * The docs review gate (CTO rulings 29 Nov 2026, replacing the P0 gate of owner decision 7):
 *
 * - it holds back PRODUCTION builds only (`NEXT_PUBLIC_APP_ENV` production, as
 *   packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh sets it); staging and preview builds deploy with
 *   `review: pending` pages, and those pages show the review-pending banner;
 * - a Care, Pay or Shop page that is new or changed needs a person's review (`review: done`)
 *   before production; the reviewer is the owner's call;
 * - a page git proves was live in production before 29 Nov is excused until its human review:
 *   lib/publish-excused.json holds one `{ path, excusedOn, reason }` per page, made by
 *   scripts/excused-gen.mjs from the production ref (never by hand). Every gate run proves each
 *   excuse again from git (lib/publish-git.mjs `excuseStands`): the list's `productionRef` and
 *   `liveBefore` are the ruling's own, `excusedOn` is the day before the ruling, and the page's text
 *   is byte for byte what the production ref held when it entered `main` before the ruling. When a
 *   commit entered `main` is its place in main's first-parent history (a merge commit's time, or a
 *   later merge before the ruling vouching for it), never a commit's own author or committer date;
 *   the page's own `updated` field is never read. Any edit (whatever its commit date: made straight
 *   on main, fast-forwarded or merged from any branch), a rename, a move or an entry added by hand
 *   drops the excuse.
 *
 * What the excuse trusts, and where the control really is (CTO Idris, 29 Nov 2026):
 *
 * - excuse dates are trusted from git, through main's first-parent history; a merge commit's
 *   committer date is trusted as the time main took the change, because main takes changes
 *   through merges GitHub makes. A merge commit someone with merge rights lands on main is
 *   believed as it is;
 * - so the real control is who can land on `main` (the branch protection and the merge rights),
 *   not this proof: the gate cannot be stronger than the people allowed to merge;
 * - revisit this when the excused list (lib/publish-excused.json `pages`) gets its first entry:
 *   it is empty today, so no page is excused yet and nothing depends on that trust.
 *
 * This module is pure: the git reads live in lib/publish-git.mjs (the build script, the tests and
 * next.config.mjs, never the Worker). Plain TypeScript Node runs as it is.
 */

/** One excused page: relative to content/docs, the last day its text may carry, and why. */
export interface ExcusedEntry {
  readonly path: string;
  readonly excusedOn: string;
  readonly reason: string;
}

/** The excused pages (lib/publish-excused.json `pages`). */
export const EXCUSED: readonly ExcusedEntry[] = excused.pages;

/** The branch production deploys from (frontends.yml: production runs from `main` only). */
export const PRODUCTION_REF: string = excused.productionRef;

/** A page counts as live only when the production ref held it before this day (the ruling's). */
export const LIVE_BEFORE: string = excused.liveBefore;

/** Whether a build is the production one (the only build the gate holds back). */
export function isProductionEnv(value: string | undefined): boolean {
  return ["production", "prod"].includes((value ?? "").trim().toLowerCase());
}

/** A page path as the excused list writes it: relative to content/docs, forward slashes. */
export function pageKey(relPath: string): string {
  return relPath.replaceAll("\\", "/").replace(/^\/+/, "");
}

/** The excuse written for `relPath`, if any. */
export function excuseFor(
  relPath: string,
  list: readonly ExcusedEntry[] = EXCUSED,
): ExcusedEntry | undefined {
  const key = pageKey(relPath);
  return list.find((e) => e.path === key);
}

/** A Care, Pay or Shop page that no person has reviewed yet. */
export function needsReview(fm: { product: string; review: string }): boolean {
  return REVIEWED_PRODUCTS.some((p) => p === fm.product) && fm.review !== "done";
}

/**
 * Why a page may not go to production (empty when it may). `excuseStanding` is what git proved
 * for the page's excuse at this run (lib/publish-git.mjs `excuseStands`); it matters only for a
 * page on the excused list.
 */
export function gateIssues(
  fm: { product: string; review: string },
  relPath: string,
  excuseStanding: boolean,
  list: readonly ExcusedEntry[] = EXCUSED,
): string[] {
  if (!needsReview(fm)) return [];
  const entry = excuseFor(relPath, list);
  if (entry && excuseStanding) return [];
  const why = entry
    ? `its excuse of ${entry.excusedOn} no longer stands (its text is not what main held when it entered before ${LIVE_BEFORE}, it was renamed or moved, or the entry is not one excused-gen proves)`
    : "new or changed";
  return [
    `${fm.product} page with review: ${fm.review}, ${why}: Care, Pay and Shop pages go to production only after a person has read them (CTO ruling 29 Nov). Set review: done once the reviewer has; staging builds publish it with the review-pending banner.`,
  ];
}

/**
 * Whether the production gate holds this page back: the review-pending banner shows on preview
 * builds exactly when this is true. `standing` lists the excused pages whose excuse stands, worked
 * out once at build time by next.config.mjs (lib/publish-git.mjs `standingExcuses`).
 */
export function blocksProduction(
  fm: { product: string; review: string },
  relPath: string,
  standing: readonly string[],
): boolean {
  return needsReview(fm) && !standing.includes(pageKey(relPath));
}

/** The standing excuses as next.config.mjs hands them to the build (`HELP_EXCUSES_STANDING`). */
export function parseStanding(value: string | undefined): string[] {
  return (value ?? "").split(",").flatMap((p) => (p.trim() ? [p.trim()] : []));
}
