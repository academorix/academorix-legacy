/**
 * New section types of the "platform" area of the 2026-11 redesign. Each is `{ _type, _key, ...fields }`
 * extending `SectionBase`; add it to the union below, mirror it in
 * `apps/studio/schemaTypes/sections/land/platform.ts` and give it a component in
 * `apps/web/components/land/sections/platform/`.
 *
 * The `/product` overview (LandProductOverview boards): three statements under the hero
 * (`platformSays`), one band per group of capabilities with a card per capability page
 * (`platformGroup`), and the rows of short points for what follows launch and what is built in
 * everywhere (`platformChecklist`).
 */
import type { SectionBase } from "../core";

/** `platformSays` — three short statements in display type, each over a hairline. */
export interface PlatformSaysSection extends SectionBase {
  _type: "platformSays";
  items: { _key?: string; title: string; body: string }[];
}

/**
 * The glyph on a capability card's tile (a `@gravity-ui/icons` icon, or the brand AI mark for
 * `ai`). A key, so the Studio stores a plain string.
 */
export const PLATFORM_ICONS = [
  "calendar",
  "display",
  "personPlus",
  "dashboard",
  "upload",
  "power",
  "card",
  "book",
  "payroll",
  "plug",
  "tag",
  "receipt",
  "shieldCheck",
  "heart",
  "lock",
  "eye",
  "warning",
  "personCheck",
  "sealCheck",
  "comment",
  "shield",
  "target",
  "board",
  "cup",
  "video",
  "watch",
  "phone",
  "globe",
  "megaphone",
  "palette",
  "persons",
  "pin",
  "tree",
  "ai",
  "apps",
  "code",
  "database",
  "landmark",
] as const;
export type PlatformIcon = (typeof PLATFORM_ICONS)[number];

/**
 * A chip on a capability card, in the board's words: `coming` (not shipped, "Coming", "Medals
 * coming"), `beta`, `plan` (sold from a plan upward, "Business+") or `addon` ("Add-on").
 */
export interface PlatformChip {
  kind: "coming" | "beta" | "plan" | "addon";
  label: string;
}

/** One capability: a card that is a link to its home page. */
export interface PlatformCard {
  _key?: string;
  title: string;
  body: string;
  href: string;
  icon: PlatformIcon;
  chip?: PlatformChip;
}

/**
 * `platformGroup` — one group of capabilities: a numbered label ("01 · Run the academy"), the
 * pain as the title, a lede on the far side, then a card per capability linking to its page.
 */
export interface PlatformGroupSection extends SectionBase {
  _type: "platformGroup";
  title: string;
  /** The words at the foot of each card ("Open"). */
  moreLabel: string;
  cards: PlatformCard[];
}

/**
 * `platformChecklist` — rows of short points under a head, each row named on the reading-start
 * side. `mark` is the glyph before each point: `coming` (a clock: what follows launch) or `check`.
 */
export interface PlatformChecklistSection extends SectionBase {
  _type: "platformChecklist";
  title: string;
  mark: "coming" | "check";
  groups: { _key?: string; title: string; items: string[] }[];
}

export type LandPlatformSection =
  | PlatformSaysSection
  | PlatformGroupSection
  | PlatformChecklistSection;
