/**
 * Section types of three add-on pages: Showcase studio, Shop and Operations
 * (`/pricing/add-ons/showcase-studio`, `/shop`, `/operations`). Design source:
 * `academorix-design-canvases/landing-addons-canvas` (boards `LandAddOnShowcase*`, `LandAddOnShop*`,
 * `LandAddOnOperations*`). Each is `{ _type, _key, ...fields }` extending `SectionBase`, mirrored in
 * `apps/academorix/cms/src/constants/schema-types/sections/land/addons-studio.constant.ts` field for field and drawn by
 * `apps/academorix/landing/src/components/land/sections/addons/{showcase-studio,shop,operations}`.
 *
 * Every word a visitor reads is a field here (the words are in `docs/land/addons-studio.ts`); the
 * shared parts of an add-on page (price capsule, What you need, Price by plan, Questions, Related)
 * are the generic add-on sections of `./addons.constant.ts`.
 */
import type { IconKey } from "../icons.constant";
import type { SectionBase } from "../core.constant";
import type { AoHeroBase } from "./addons.constant";

/* ─── Showcase studio ─────────────────────────────────────────────────────────────────────── */

/** `aoShowcaseHero`: a night stage; a poster composes itself in layers, then changes shape. */
export interface AoShowcaseHeroSection extends AoHeroBase {
  _type: "aoShowcaseHero";
  poster: {
    /** The name plate ("U10 Boys"). */
    plate: string;
    /** The ribbon ("Player of the week"). */
    ribbon: string;
  };
  /** The three shapes the poster changes between, in order: vertical, square, landscape. */
  pills: { label: string; ratio: string }[];
  /** What the poster does, for people who cannot see it. */
  alt: string;
}

export interface AoShowcaseFormat {
  kind: "vertical" | "square" | "landscape" | "collage" | "set";
  name: string;
  spec: string;
  /** A format shown in another language ("ar"): its plate and ribbon are in that language. */
  lang?: string;
  /** The word on the language chip ("العربية"). */
  langChip?: string;
  plate?: string;
  ribbon?: string;
}

/** `aoShowcaseFormats`: a shelf of five formats and where a piece can go. */
export interface AoShowcaseFormatsSection extends SectionBase {
  _type: "aoShowcaseFormats";
  label: string;
  title: string;
  body: string;
  formats: AoShowcaseFormat[];
  destinations: { icon: IconKey; title: string; text: string; never?: boolean }[];
  alt: string;
}

/** `aoShowcaseGate`: a photo meets a gate; a guardian's yes opens it, no yes keeps it shut. */
export interface AoShowcaseGateSection extends SectionBase {
  _type: "aoShowcaseGate";
  label: string;
  title: string;
  body: string;
  source: { title: string; text: string };
  lanes: {
    chip: string;
    tone: "ok" | "warn";
    title: string;
    text: string;
    outChip: string;
    outTone: "ok" | "plain";
  }[];
  rules: { icon: IconKey; title: string; text: string }[];
  alt: string;
}

/* ─── Shop ────────────────────────────────────────────────────────────────────────────────── */

export interface AoShopProduct {
  /** Which drawing: the training top, the kit bag, the water bottle. */
  art: "top" | "bag" | "bottle";
  name: string;
  price: string;
  /** "Member price" / "Same price for everyone" (sample words, never an amount: ACA-3144). */
  member: string;
  /** Sizes of an item that has them; the picker moves to `pick`. */
  sizes?: string[];
  oneSize?: string;
}

/** `aoShopHero`: paper, with an invented academy's own colours on its shelf. */
export interface AoShopHeroSection extends AoHeroBase {
  _type: "aoShopHero";
  academy: { name: string; area: string; basket: string };
  products: AoShopProduct[];
  /** Index of the size the picker starts on and the one it moves to. */
  pick: { from: number; to: number };
  add: { idle: string; done: string };
  paid: { title: string; mark: string; text: string };
  alt: string;
}

/** `aoShopOrders`: an order travels Paid, Packed, Collected beside the coach's hand-out list. */
export interface AoShopOrdersSection extends SectionBase {
  _type: "aoShopOrders";
  label: string;
  title: string;
  body: string;
  steps: { icon: IconKey; step: string; time: string; text: string }[];
  order: string;
  handout: {
    title: string;
    chip: string;
    meta: string;
    items: { who: string; what: string; done: boolean }[];
    note: string;
    button: string;
  };
  trackAlt: string;
  handoutAlt: string;
}

/** `aoShopSizes`: sizes with their stock, and where each size can be collected. */
export interface AoShopSizesSection extends SectionBase {
  _type: "aoShopSizes";
  label: string;
  title: string;
  body: string;
  product: { name: string; price: string };
  sizesTitle: string;
  sizes: { size: string; age: string; word: string; tone: "ok" | "warn" | "out" }[];
  notes: string[];
  desks: {
    title: string;
    items: { name: string; hours: string; chip: string; tone: "ok" | "warn" | "plain" }[];
    flag: string;
  };
  sizesAlt: string;
  desksAlt: string;
}

/* ─── Workforce (was Operations) ──────────────────────────────────────────────────────────────────────────── */

/** One cell of the rota: a shift, a day off or annual leave. */
export type AoRotaCell =
  | { kind: "shift"; title: string; time: string; place: string; filled?: boolean }
  | { kind: "off" }
  | { kind: "leave" };

/** `aoOpsHero`: the week's rota; shift cards snap into their days, an open shift is filled. */
export interface AoOpsHeroSection extends AoHeroBase {
  _type: "aoOpsHero";
  rota: {
    title: string;
    sub: string;
    placed: { value: string; label: string };
    open: { from: string; to: string; label: string };
    staffLabel: string;
    days: { short: string; date: string }[];
    /** `initials` is not drawn (a person shows their cast character); kept for stored content. */
    staff: { initials?: string; name: string; role: string; cells: AoRotaCell[] }[];
    lane: { title: string; none: string; leaveWord: string; offWord: string; openWord: string };
    /** The open shift that the run fills on the last day. */
    openShift: { title: string; time: string; place: string; free: string; day: number };
    legend: { shift: string; open: string; leave: string };
  };
  alt: string;
}

/** `aoOpsDesk`: tasks and sign-off, on the lime stage (no inventory: it is core, owner 16 Nov). */
export interface AoOpsDeskSection extends SectionBase {
  _type: "aoOpsDesk";
  label: string;
  title: string;
  body: string;
  tasks: {
    title: string;
    sub: string;
    progress: string;
    /** 0 to 100: how much of the bar is filled. */
    done: number;
    items: {
      title: string;
      meta: string;
      done?: boolean;
      time?: string;
      chip?: string;
      tone?: "warn" | "bad";
    }[];
    foot: string;
  };
  signoff: {
    title: string;
    sub: string;
    rows: {
      title: string;
      meta: string;
      actions?: { sign: string; back: string };
      chip?: string;
    }[];
  };
  tasksAlt: string;
  signoffAlt: string;
}

export type LandAddOnsStudioSection =
  | AoShowcaseHeroSection
  | AoShowcaseFormatsSection
  | AoShowcaseGateSection
  | AoShopHeroSection
  | AoShopOrdersSection
  | AoShopSizesSection
  | AoOpsHeroSection
  | AoOpsDeskSection;
