/**
 * English copy of the internal motion catalogue (`/internal/motion`, ACA-2385 part B, ui.md 5g.11
 * "Catalogue"): one page that shows every motion pattern of the landing live, with its tokens. It is
 * for the team (noindex, in no sitemap or menu), so it is local copy, not a Sanity document. The
 * Arabic is `./ar/motion-catalogue.constant.ts`; any other language reads the English.
 *
 * The invented demo words (an academy session, a fee) are examples only, never a real academy.
 */
import type { Locale } from "../../../functions/i18n/locale.function";

import { MOTION_CATALOGUE_AR } from "./ar/motion-catalogue.constant";

export interface MotionPatternCopy {
  title: string;
  /** What the pattern is for and when it plays. */
  body: string;
}

export interface MotionCatalogueCopy {
  /** The page's title (also the document title). */
  title: string;
  lede: string;
  /** A line under the lede: where the rules are. */
  rulesNote: string;
  tokens: {
    title: string;
    body: string;
    durations: string;
    easings: string;
    reduced: string;
    aliases: string;
    /** Column heads of the token tables. */
    name: string;
    value: string;
    use: string;
    /** What each duration is for (ui.md 5g.11). */
    uses: Record<"instant" | "quick" | "snap" | "sprint" | "sweep", string>;
    press: string;
    exitRatio: string;
  };
  enter: MotionPatternCopy & { cards: readonly string[] };
  exit: MotionPatternCopy & { show: string; hide: string; panel: string };
  hover: MotionPatternCopy & { card: string; cardBody: string };
  press: MotionPatternCopy & { button: string; pressed: string };
  loop: MotionPatternCopy & {
    label: string;
    /** The frames of the looped demo: a session's states. */
    frames: readonly string[];
    session: string;
    /** The demo's state words (colour is never the only signal). */
    state: Record<"idle" | "run" | "pause", string>;
    stateLabel: string;
  };
  typewriter: MotionPatternCopy & { line: string };
  countUp: MotionPatternCopy & { athletes: string; collected: string; rate: string };
  presence: MotionPatternCopy & { question: string; answer: string };
  overlay: MotionPatternCopy & { open: string; close: string; heading: string; text: string };
  drawers: MotionPatternCopy & {
    openFirst: string;
    openSecond: string;
    closeTop: string;
    first: string;
    second: string;
    firstText: string;
    secondText: string;
  };
  /** The note on reduced motion, shown at the foot. */
  reducedNote: string;
}

export const MOTION_CATALOGUE_EN: MotionCatalogueCopy = {
  title: "Motion catalogue",
  lede: "Every motion pattern of the landing, live, with the tokens it runs on. Internal: not indexed and not in any menu.",
  rulesNote:
    "The rules are in apps/academorix/docs/src/internal/standards/ui.md, 5g.11 Motion. Everything here comes from src/components/land/kit/motion-kit.tsx.",
  tokens: {
    title: "Tokens",
    body: "One source: the brand CSS defines these once; the landing's other names point at them, and kit/motion-tokens.ts mirrors them for scripts.",
    durations: "Durations",
    easings: "Easings",
    reduced: "Under reduced motion",
    aliases: "Other names on the landing",
    name: "Token",
    value: "Value",
    use: "Use",
    uses: {
      instant: "A tick or a check appearing",
      quick: "Hover and press colour, small moves",
      snap: "Opening and closing, an overlay arriving",
      sprint: "Drawers and stage transitions",
      sweep: "Long sweeps",
    },
    press: "Press scale",
    exitRatio: "Exit ratio",
  },
  enter: {
    title: "Enter",
    body: "A one-time reveal: up 18 px and in, once per page view, when a quarter of the block or 200 px of it is on screen. Cards in a row follow 55 ms apart.",
    cards: ["Sessions", "Payments", "Messages"],
  },
  exit: {
    title: "Exit",
    body: "Leaving is shorter than arriving: snap × exit-ratio (quick) on the drive curve.",
    show: "Show the note",
    hide: "Hide the note",
    panel: "Saturday's session moved to 10:00.",
  },
  hover: {
    title: "Hover",
    body: "Colour, background and shadow only, on quick. Nothing jumps.",
    card: "Under 12 squad",
    cardBody: "Point at this card.",
  },
  press: {
    title: "Press",
    body: "Cards and buttons sink to the press scale on quick and spring back on snap with burst.",
    button: "Press me",
    pressed: "Pressed",
  },
  loop: {
    title: "Loop demo",
    body: "A product demo loops while it is on screen: its first change within 1.5 s, then on its own beat. It pauses on hover, focus, a hidden tab and off screen, and starts its round again when it comes back.",
    label: "A session going from booked to paid",
    frames: ["Booked", "Checked in", "Paid"],
    session: "Saturday training · 09:00",
    state: { idle: "Waiting to be on screen", run: "Playing", pause: "Paused" },
    stateLabel: "Demo state",
  },
  typewriter: {
    title: "Typewriter",
    body: "A line types itself in when it comes into view, one character at a time, a little longer after a space or a sentence. The whole line is read once by a screen reader.",
    line: "Which families have not paid for November yet?",
  },
  countUp: {
    title: "Count-up",
    body: "A number counts to its value over two sweeps on burst, once per page view. Money counts in whole minor units.",
    athletes: "Athletes",
    collected: "Collected this month",
    rate: "Attendance",
  },
  presence: {
    title: "Presence (accordion)",
    body: "A panel that is not a native details element comes and goes with height and opacity: in on snap with burst, out on quick with drive, instant under reduced motion.",
    question: "Can a family pay in two parts?",
    answer:
      "Yes. The academy turns on part payments for a plan, and the family sees both dates before paying.",
  },
  overlay: {
    title: "Overlay timings",
    body: "An overlay arrives on snap with burst and leaves on quick with drive (Stackra UI's overlay timings point at these tokens).",
    open: "Open the overlay",
    close: "Close",
    heading: "Invite a coach",
    text: "They get an email with a link to join.",
  },
  drawers: {
    title: "Drawer stack",
    body: "A drawer slides from the inline end on sprint with drive and leaves at exit-ratio. A second drawer on top steps the one behind back, so only one reads as in front.",
    openFirst: "Open a drawer",
    openSecond: "Open a second drawer",
    closeTop: "Close the top drawer",
    first: "Athlete",
    second: "Payment",
    firstText: "Lina · Under 12",
    secondText: "November fee · due on the 5th",
  },
  reducedNote:
    "Turn on reduced motion in your system settings: every pattern shows its settled frame, panels open at once and nothing loops.",
};

/** The catalogue's copy in a language: Arabic has its own, every other language reads the English. */
export function motionCatalogueCopy(locale: Locale): MotionCatalogueCopy {
  return locale === "ar" ? MOTION_CATALOGUE_AR : MOTION_CATALOGUE_EN;
}
