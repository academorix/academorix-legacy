/** Home-page and product-visualisation sections (interactive; rendered by client islands). */
import type { PictogramName } from "@academorix/brand/pictograms";

import type { Cta, LinkRef, SanityImageRef, SectionBase } from "./core.constant";
import type { ProductShot } from "./land.constant";
import type { HoloCardData, PlayerCardHoloSection } from "./land/home.constant";

export type PersonaKey = "owner" | "coach" | "parent" | "athlete";

export interface PersonaHeroSection extends SectionBase {
  _type: "personaHero";
  title: string;
  body: string;
  ctas: Cta[];
  bullets?: string[];
  /** One quiet line under the actions ("The trial needs no card."). */
  note?: string;
  /** Small label over the persona tabs ("See it as"). */
  personasLabel?: string;
  personas: {
    /** The four app personas, plus the two console roles the 2026-11 design adds. */
    key: PersonaKey | "frontDesk" | "medical";
    label: string;
    headline: string;
    points: string[];
    /** Which phone mockup to show. */
    phone: "coach" | "family" | "athlete" | "owner";
    /** Which console mockup to show. */
    console: "overview" | "schedule" | "finance" | "progress";
    href: string;
    /**
     * The link's words, written whole for each persona and language ("Academorix for coaches"),
     * never built from `label`. Absent until the dataset has it: the link then shows `label`.
     */
    linkLabel?: string;
    /** The screen this persona sees, beside the tabs (the 2026-11 design). */
    shot?: ProductShot;
    /**
     * The 2026-11 hero scene (owner spec, 14 Nov): the persona's cast photo behind the screens
     * (a library id, `img-033`).
     */
    photo?: string;
    /** A second, smaller screen beside `shot` in the scene (a session plan, a pickup code). */
    overlay?: ProductShot;
    /** The screen in the phone's own hero (below 768 px); without it the scene's `shot`. */
    phoneShot?: ProductShot;
    /**
     * The athlete's scene shows a real player card instead of a screen (the same data as a card
     * of the `playerCardHolo` section).
     */
    card?: HoloCardData;
    /** One line under the chosen tab (canvas v22): "Every branch, the money and the safety counts on one screen". */
    line?: string;
    /**
     * The person on the scene's chip (canvas v22, LandHeroScenes): staff with their official
     * photo (`img-034`), families and athletes with their drawn character (a child by first name).
     */
    person?: { name: string; line: string; photo?: string; avatar?: string };
  }[];
  /** The phone's one short sentence under the headline (the 2026-11 hero; `body` on wider screens). */
  bodyShort?: string;
  /** The secondary action's shorter words in the phone's row of two ("Free trial"). */
  secondaryShort?: string;
  /** The persona keys in the order the phone's chips show them (LandHomePhone: family first). */
  phoneOrder?: string[];
  /** The words of the athlete's card in its scene (the same as the `playerCardHolo` labels). */
  cardLabels?: PlayerCardHoloSection["labels"];
  /** Accessible names of the scene carousel's controls. */
  carousel?: {
    previous: string;
    next: string;
    pause: string;
    play: string;
    /** The carousel's own name ("What each person sees"). */
    label: string;
    /** The counter beside the pause button and on the stage: "{n} of {total}". */
    count?: string;
  };
}

export interface DayTimelineSection extends SectionBase {
  _type: "dayTimeline";
  steps: {
    key: string;
    time: string;
    title: string;
    body: string;
    who: string;
    pictogram: PictogramName;
  }[];
}

export interface SportSwitcherSection extends SectionBase {
  _type: "sportSwitcher";
  /** Sport slugs (registry keys + roadmap card previews) in switcher order. */
  sports: string[];
  link?: LinkRef;
  /**
   * The 2026-11 design: one chip per card, in this order, each with its words and a shot of the
   * card. A card without a shot (the universal profile) shows its `note` instead.
   */
  cards?: { sport: string; label: string; shot?: ProductShot; note?: string }[];
}

export interface SportGridSection extends SectionBase {
  _type: "sportGrid";
  link?: LinkRef;
}

export interface AcademyChartsSection extends SectionBase {
  _type: "academyCharts";
  note: string;
  /** The charts as a product shot (the 2026-11 design); `note` is then its caption. */
  shot?: ProductShot;
  link?: LinkRef;
}

export interface RtlDemoSection extends SectionBase {
  _type: "rtlDemo";
  points: string[];
  /** A screen in Arabic, right to left (the 2026-11 design). */
  shot?: ProductShot;
}

/**
 * Logos of academies and clubs that use Academorix. Renders nothing until a logo is uploaded
 * with `permissionConfirmed` ticked — written permission from the club, never assumed.
 */
export interface TrustLogosSection extends SectionBase {
  _type: "trustLogos";
  logos?: {
    name: string;
    logo?: SanityImageRef;
    href?: string;
    /** The club gave written permission to show its name and logo. Required to render. */
    permissionConfirmed?: boolean;
  }[];
}

export type HomeSection =
  | TrustLogosSection
  | PersonaHeroSection
  | DayTimelineSection
  | SportSwitcherSection
  | SportGridSection
  | AcademyChartsSection
  | RtlDemoSection;
