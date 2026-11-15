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
import type { LinkRef, SectionBase } from "../core";
import type { ProductShot, ShipStatus } from "../land";
import type { SportTint } from "../sports";

/**
 * `jobTour` — the person's top jobs, one row each: a counter line ("Job 1 of 4"), the job, a
 * sentence, three points and the real screen it happens in. Rows alternate sides down the page.
 * (The earlier `jobs` type shows a coded mockup per job; this one shows a captured screen.)
 */
export interface JobTourSection extends SectionBase {
  _type: "jobTour";
  /** The line over each job, with `{n}` and `{total}` filled in, e.g. "Job {n} of {total}". */
  counter?: string;
  /**
   * Phone shots are drawn zoomed in a pale card and cut by its bottom edge (PAGE-TYPES section 7,
   * item 6) instead of as a whole phone.
   */
  phoneCard?: boolean;
  items: {
    title: string;
    body: string;
    /** Three short points. */
    bullets: string[];
    /** Points that are not on general sale yet, by their exact words: the chip follows them. */
    bulletStatus?: { text: string; status: ShipStatus }[];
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

/**
 * `sportTiles` — one link tile per sport, with the sport family's stripe on the reading-start
 * edge, its name and one line on how the card works there (the athletes page's "A card that
 * speaks your sport"). The family colour is a stripe only; the words carry the meaning.
 */
export interface SportTilesSection extends SectionBase {
  _type: "sportTiles";
  items: { name: string; line: string; href: string; tint: SportTint }[];
}

/** Who a `roleVisibility` row is: drawn avatar (families, athletes), staff photo, or nobody. */
export type VisibilityLevel = "full" | "shared" | "limited" | "none";

/**
 * `roleVisibility` — who sees this person's data (night band): the words and short rules on the
 * reading-start side, a list of people with what each sees and a chip on the other, and a caption.
 * A child or a family member shows a drawn avatar; staff their official photo with the verified
 * mark; "nobody" a crossed-out eye.
 */
export interface RoleVisibilitySection extends SectionBase {
  _type: "roleVisibility";
  points: { title: string; body: string }[];
  link?: LinkRef;
  rows: {
    who: string;
    body: string;
    /** The chip's words ("Full view", "No view"). */
    chip: string;
    level: VisibilityLevel;
    /** A drawn avatar (`/shots/<area>/avatars/<name>.svg`) for an athlete or a family member. */
    avatar?: string;
    /** A library photo id (staff only, shown with the verified mark). */
    photo?: string;
  }[];
  caption?: string;
}

/**
 * `roleChecklist` — everything this person gets, in groups: the group's name on the reading-start
 * side, its points in three columns with a tick, and a status chip on a point not on sale yet.
 */
export interface RoleChecklistSection extends SectionBase {
  _type: "roleChecklist";
  groups: { title: string; items: { text: string; status?: ShipStatus }[] }[];
}

export type LandRolesSection =
  | JobTourSection
  | RoleRulesSection
  | SportTilesSection
  | RoleVisibilitySection
  | RoleChecklistSection;
