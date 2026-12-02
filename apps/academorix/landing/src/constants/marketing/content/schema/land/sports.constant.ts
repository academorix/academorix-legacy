/**
 * Section types of the "sports" area of the 2026-11 redesign (canvas v43, batch v21-4): the sports
 * index (`/sports`, board LandSports v2) and the sport pages (`/sports/[slug]`, one board per
 * sport, every page on the same anatomy). Each is `{ _type, _key, ...fields }` extending
 * `SectionBase`; mirrored in `apps/academorix/cms/src/constants/schema-types/sections/land/sports.constant.ts`, drawn by
 * `apps/academorix/landing/src/components/land/sections/sports/`.
 *
 * A sport page reads, top to bottom: `sportPageHero`, six `sportTopic` rows (the product bar's
 * topics: for coaches, for the academy, for families, for athletes, Coach Studio, AI and analysis)
 * and one more (the sport's own feature), `sportTerminology` (the sport's words, from the
 * registry), `sportAttributes` (what is measured), `sportFaq`, `sportNext` and the closing `cta`.
 *
 * Everything that describes a sport itself (its words, card, attributes, boards, competition
 * formats) comes from the sport registry in `@academorix/domain`; these sections hold only the
 * marketing words and the screens captured from the boards.
 */
import type { Cta, LinkRef, SectionBase } from "../core.constant";
import type { ProductShot, ShipStatus } from "../land.constant";

/** A short point; a part that is not shipped carries its status (a chip, never typed in the words). */
export interface SportPoint {
  text: string;
  status?: ShipStatus;
}

/**
 * `sportPageHero` — the top of a sport page and of the index: eyebrow, the title with its marked
 * words on the lime marker, a lead, the actions (the page's one lime action, then the secondary),
 * and the board's composition under them, full width (`stage`), with its own phone-width
 * composition (`stagePhone`). Centred, no slanted panel.
 */
export interface SportPageHeroSection extends SectionBase {
  _type: "sportPageHero";
  title: string;
  body: string;
  ctas: Cta[];
  stage?: ProductShot;
  stagePhone?: ProductShot;
}

/** A provider on a "Works with" line: its key in the provider marks and its written name. */
export interface SportProvider {
  key: string;
  name: string;
}

/**
 * `sportTopic` — one row of a sport page: the slashed label (with its status), a title, a lead,
 * the points, an optional "Works with" line, and the picture on the other side (`flip`: the words
 * on the inline end). The picture is the board's cropped screen (`shot`, with `shotPhone` for
 * phone widths), or, with `lift`, a phone screen in the zoomed phone cut by its card with one
 * element lifted out in front. `tone: "night"` draws the row as the page's one dark band.
 */
export interface SportTopicSection extends SectionBase {
  _type: "sportTopic";
  label: string;
  labelStatus?: ShipStatus;
  title: string;
  body: string;
  points?: SportPoint[];
  worksWith?: { label: string; providers: SportProvider[] };
  flip?: boolean;
  shot: ProductShot;
  shotPhone?: ProductShot;
  /** The element lifted out in front of the zoomed phone: a lead, its bold value and a note. */
  lift?: { lead: string; value: string; note?: string };
}

/** `sportFaq` — the head on the reading-start side, the questions beside it (FAQPage data). */
export interface SportFaqSection extends SectionBase {
  _type: "sportFaq";
  items: { q: string; a: string }[];
  structuredData?: boolean;
}

/** `sportNext` — the previous and next sport cards, from the product bar's data. */
export interface SportNextSection extends SectionBase {
  _type: "sportNext";
}

/**
 * `sportDirectory` — every registry sport as a link card: its surface drawing, its name and four
 * main words (from the registry), the line about its card, its chips and the link words. The
 * universal profile closes the grid (`other`).
 */
export interface SportDirectorySection extends SectionBase {
  _type: "sportDirectory";
  items: {
    /** Registry key. */
    sport: string;
    /** One line about the card, e.g. "Rating card: six ratings and a tier". */
    card: string;
    /** The link's words, e.g. "See football". */
    linkLabel: string;
    /** The chips, e.g. "Formations", "Line-ups", "League tables". */
    tags: string[];
    /** The sport's surface drawing. */
    shot?: ProductShot;
  }[];
  /** The last card: any other sport on the universal profile. */
  other?: { title: string; body: string; tags: string[]; link: LinkRef };
}

/**
 * `sportCardRow` — the cards of several sports side by side under a head, then short points. Drawn
 * on the dark band (`tone: "night"`).
 */
export interface SportCardRowSection extends SectionBase {
  _type: "sportCardRow";
  shot: ProductShot;
  shotPhone?: ProductShot;
  points: string[];
}

/** `sportSplit` — the label and title on one side; a lead, chips and one quiet link on the other. */
export interface SportSplitSection extends SectionBase {
  _type: "sportSplit";
  body: string;
  chips?: string[];
  link?: LinkRef;
}

export type LandSportsSection =
  | SportPageHeroSection
  | SportTopicSection
  | SportFaqSection
  | SportNextSection
  | SportDirectorySection
  | SportCardRowSection
  | SportSplitSection;
