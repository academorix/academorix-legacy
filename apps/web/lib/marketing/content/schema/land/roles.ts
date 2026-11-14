/**
 * New section types of the "roles" area of the 2026-11 redesign (the role pages under
 * `/solutions/<role>` and the `/solutions` index). Each is `{ _type, _key, ...fields }` extending
 * `SectionBase`; mirrored in `apps/studio/schemaTypes/sections/land/roles.ts`, drawn by
 * `apps/web/components/land/sections/roles/`.
 *
 * The solution pages keep their earlier types too (`solutionHero`, `painOutcome`, `jobs`,
 * `solutionSteps`, `procurement`, `solutionIntegrations` in `../solutions.ts`), with the optional
 * fields the redesign adds there. Organisation pages use the same sections.
 */
import type { SectionBase } from "../core";
import type { ProductShot, ShipStatus } from "../land";

/**
 * `jobTour` — the person's top jobs, one row each: a counter line ("Job 1 of 4"), the job, a
 * sentence, three points and the real screen it happens in. Rows alternate sides down the page.
 * (The earlier `jobs` type shows a coded mockup per job; this one shows a captured screen.)
 */
export interface JobTourSection extends SectionBase {
  _type: "jobTour";
  /** The line over each job, with `{n}` and `{total}` filled in, e.g. "Job {n} of {total}". */
  counter?: string;
  items: {
    title: string;
    body: string;
    /** Three short points. */
    bullets: string[];
    shot: ProductShot;
    /** A job that is not on general sale yet shows its chip beside the counter. */
    status?: ShipStatus;
  }[];
}

/**
 * `roleRules` — rules the product keeps for this person, each beside the screen that shows it
 * (the coach page's "a guardian on every thread" and "the medical card, only on duty"). On night
 * by default.
 */
export interface RoleRulesSection extends SectionBase {
  _type: "roleRules";
  items: { title: string; body: string; shot: ProductShot }[];
}

export type LandRolesSection = JobTourSection | RoleRulesSection;
