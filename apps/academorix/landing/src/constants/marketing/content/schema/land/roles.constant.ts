/**
 * New section types of the "roles" area of the 2026-11 redesign (the role pages under
 * `/solutions/<role>` and the `/solutions` index). Each is `{ _type, _key, ...fields }` extending
 * `SectionBase`; mirrored in `apps/academorix/cms/src/constants/schema-types/sections/land/roles.constant.ts`, drawn by
 * `apps/academorix/landing/src/components/land/sections/roles/`.
 *
 * The solution pages keep their earlier types too (`solutionHero`, `painOutcome`, `jobs`,
 * `solutionSteps`, `procurement`, `solutionIntegrations` in `../solutions.constant.ts`), with the optional
 * fields the redesign adds there. Organisation pages use the same sections.
 */
import type { Cta, LinkRef, SectionBase } from "../core.constant";
import type { ProductShot, ShipStatus } from "../land.constant";
import type { ProcurementSection, SolutionIntegrationsSection } from "../solutions.constant";
import type { SportTint } from "../sports.constant";

/**
 * One layer of a composed picture (`RoleArt`): a captured shot placed in board pixels inside the
 * art's box. A frame (browser, window, phone, tablet) is drawn by the site's own frame around the
 * screen; a `lift` is a small card lifted out in front at full size (`lk-lift`), captured from the
 * board and drawn live.
 */
export interface RoleArtLayer {
  shot: ProductShot;
  /** Insets inside the box in board pixels (logical: `start` is the reading-start side). */
  top?: number;
  bottom?: number;
  start?: number;
  end?: number;
  /** The layer's width in board pixels (a frame: its screen's width). */
  width: number;
  /** A card lifted out in front (`lk-lift`). */
  lift?: boolean;
  /** A lifted part that brings its own card (the player card): no surface behind it. */
  bare?: boolean;
}

/**
 * A composed picture as the board draws it (PAGE-TYPES section 7): a pale panel that crops what
 * runs over its edges, one or more screens placed in it, and at most one element lifted in front.
 * The whole composition is drawn at board size and scaled to its column (no layout shift).
 */
export interface RoleArt {
  /** The panel in board pixels. */
  width: number;
  height: number;
  /** The panel's ground: `secondary` (the hero's) or `tertiary` (a card in a row). */
  panel?: "secondary" | "tertiary";
  /**
   * A library photo (`img-0NN`) that fills the panel behind the layers: the scene of an
   * organisation page whose board has no screen of its own.
   */
  photo?: string;
  layers: RoleArtLayer[];
  /** One line under the panel (the slanted-bar caption). */
  caption?: string;
}

/**
 * `roleHero` — the top of a role or organisation page (boards LandSolutions, LandRole*,
 * LandOrgSchools, canvas v43): the trail back to `/solutions`, eyebrow, the page title with its
 * marked words, the lead, a secondary button and a quiet link (the page's lime action lives in the
 * header and the closing band), and on the far side the role's own composed picture.
 */
export interface RoleHeroSection extends SectionBase {
  _type: "roleHero";
  title: string;
  body: string;
  /** A `secondary` button, then `tertiary` quiet links. */
  ctas: Cta[];
  art: RoleArt;
}

/**
 * `roleRow` — one feature on its own row (the families page's "Who viewed my child's data"): the
 * words with their points on one side, the composed picture (or a framed shot) on the other.
 */
export interface RoleRowSection extends SectionBase {
  _type: "roleRow";
  body: string;
  bullets: string[];
  /** Points not on general sale yet, by their exact words: the chip follows them. */
  bulletStatus?: { text: string; status: ShipStatus }[];
  /** Draw the picture on the reading-start side. */
  flip?: boolean;
  art?: RoleArt;
  shot?: ProductShot;
}

/**
 * `roleList` — a short statement with its points in a card beside it ("On your phone", the
 * organisation pages' "Getting started").
 */
export interface RoleListSection extends SectionBase {
  _type: "roleList";
  body: string;
  points: string[];
}

/** `roleQuestions` — the page's questions: the head on the reading-start side, the answers beside. */
export interface RoleQuestionsSection extends SectionBase {
  _type: "roleQuestions";
  items: { q: string; a: string }[];
  /** Emit FAQPage JSON-LD for these questions (one per page). */
  structuredData?: boolean;
}

/** `roleNext` — the previous / next cards of the page's sibling group, above the closing band. */
export interface RoleNextSection extends SectionBase {
  _type: "roleNext";
}

/**
 * `solutionCards` — the `/solutions` index grids (board LandSolutions): every solution page of one
 * kind as a card that is the link. Roles: a large pictogram, where the person works (a chip) and a
 * line, three across. Organisations: the pictogram beside the words, three across.
 */
export interface SolutionCardsSection extends SectionBase {
  _type: "solutionCards";
  kind: "role" | "organisation";
  /** The visible "more" words on each card. */
  exploreLabel: string;
  /** Which pages, in this order; a slug with no document is left out. */
  cards: { slug: string; line: string; chip?: string }[];
}

/**
 * `roleProcurement` — how this kind of organisation buys (board LandOrgSchools "Procurement
 * notes"): the `procurement` cards with, in the aside, what to have ready and the plans it usually
 * chooses. Every capacity and price line is written from the price book in the document.
 */
export interface RoleProcurementSection extends Omit<ProcurementSection, "_type"> {
  _type: "roleProcurement";
  plans?: {
    heading: string;
    items: { name: string; capacity: string; price: string; term: string }[];
    note?: string;
    link?: LinkRef;
  };
}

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
    /** The board's composition (a zoomed phone with a lifted card); drawn instead of `shot`. */
    art?: RoleArt;
    /** The frame's width in board pixels where the board sets one (a tray that stands alone). */
    shotWidth?: number;
    /** A job that is not on general sale yet shows its chip beside the counter. */
    status?: ShipStatus;
    /** A chip under the points (a job partly on the way). */
    noteStatus?: ShipStatus;
  }[];
}

/**
 * `roleRules` — rules the product keeps for this person, each beside the screen that shows it
 * (the coach page's "a guardian on every thread" and "the medical card, only on duty"). On night
 * by default.
 */
export interface RoleRulesSection extends SectionBase {
  _type: "roleRules";
  items: { title: string; body: string; shot: ProductShot; art?: RoleArt }[];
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

/**
 * `roleIntegrations` — what the organisation's work connects to (board LandOrgSchools "Works
 * with"): the `solutionIntegrations` cards, each with its chip, "Live" or "Coming".
 */
export interface RoleIntegrationsSection extends Omit<
  SolutionIntegrationsSection,
  "_type" | "items"
> {
  _type: "roleIntegrations";
  items: (Omit<SolutionIntegrationsSection["items"][number], "status"> & {
    status: "live" | "coming";
  })[];
}

export type LandRolesSection =
  | RoleIntegrationsSection
  | RoleHeroSection
  | RoleRowSection
  | RoleListSection
  | RoleQuestionsSection
  | RoleNextSection
  | SolutionCardsSection
  | RoleProcurementSection
  | JobTourSection
  | RoleRulesSection
  | SportTilesSection
  | RoleVisibilitySection
  | RoleChecklistSection;
