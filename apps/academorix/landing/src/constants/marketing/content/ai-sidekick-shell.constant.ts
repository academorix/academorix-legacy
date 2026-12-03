/**
 * English copy of the shell of the Academorix AI sidekick section on the home page (ACA-2386): the
 * band's head, the intro (the "Pick who you are" tip and the four role cards), the tabs and their
 * controls, the trust strip and the calls to action. The Arabic is `./ar/ai-sidekick-shell.constant.ts`; each
 * demo keeps its own copy (`./ai-sidekick-<role>.ts`).
 *
 * The third trust line names where the AI answers come from (Anthropic's models in the United
 * States, ACA-2253): never a claim that data stays in the UAE.
 */
import type { SidekickRole } from "../../../components/land/sections/home/ai-sidekick/types";

import { DEMO_HREF } from "../../../functions/marketing/site.function";
import { AI_SIDEKICK_SHELL_AR } from "./ar/ai-sidekick-shell.constant";

export interface AiSidekickRoleCopy {
  /** The role's name on its card and its tab. */
  name: string;
  /** What that role's sidekick reads, on the card. */
  desc: string;
  /** A question that role asks, quoted on the card. */
  question: string;
}

export interface AiSidekickShellCopy {
  eyebrow: string;
  title: string;
  /** The word of `title` on the lime slab (a substring of it). */
  titleMark: string;
  lede: string;
  /** Accessible name of the stage that holds the demos. */
  stageLabel: string;
  tip: { title: string; sub: string };
  /** Accessible name of the role cards' group. */
  rolesLabel: string;
  /** Accessible name of the tab list. */
  tabsLabel: string;
  roles: Record<SidekickRole, AiSidekickRoleCopy>;
  /** The chip on Vision's card and tab: it is by invitation. */
  invite: string;
  replay: string;
  skip: string;
  /** Accessible name of the controls' group (Replay, Skip). */
  controlsLabel: string;
  /** Accessible name of the trust strip. */
  trustLabel: string;
  trust: readonly [string, string, string];
  more: { label: string; href: string };
  demo: { label: string; href: string };
}

export const AI_SIDEKICK_SHELL_EN: AiSidekickShellCopy = {
  eyebrow: "Academorix AI",
  title: "Your academy’s sidekick",
  titleMark: "sidekick",
  lede: "Ask about attendance, money or a player. It reads what your role can see, drafts the work, and waits for your yes.",
  stageLabel: "Academorix AI, played for each role",
  tip: { title: "Pick who you are", sub: "Each role sees a different sidekick." },
  rolesLabel: "Who you are",
  tabsLabel: "Choose who you are",
  roles: {
    owner: {
      name: "Owner",
      desc: "Money, bookings and branches",
      question: "“Who hasn’t paid this month?”",
    },
    coach: {
      name: "Coach",
      desc: "Squads, attendance and session plans",
      question: "“Brief me for U12 at 17:00”",
    },
    family: {
      name: "Family",
      desc: "One child’s week, in English or Arabic",
      question: "“What’s Zayd doing this week?”",
    },
    vision: {
      name: "Vision",
      desc: "Match video, clips and player data",
      question: "“Find #9’s best moments”",
    },
  },
  invite: "By invitation",
  replay: "Replay",
  skip: "Skip to the answer",
  controlsLabel: "Demo controls",
  trustLabel: "How Academorix AI works",
  trust: [
    "Drafts, you approve",
    "Never sees medical or safeguarding records",
    "AI answers come from Anthropic's models in the United States",
  ],
  more: { label: "See Academorix AI", href: "/ai" },
  demo: { label: "Book a demo", href: DEMO_HREF },
};

/**
 * The shell's copy for a page locale: Arabic on `/ar`, English everywhere else. Components read it
 * here, never from `./ar/` (the snapshot boundary, `scripts/__tests__/content-boundary.test.mjs`).
 */
export function aiSidekickShellCopy(locale: string): AiSidekickShellCopy {
  return locale === "ar" ? AI_SIDEKICK_SHELL_AR : AI_SIDEKICK_SHELL_EN;
}
