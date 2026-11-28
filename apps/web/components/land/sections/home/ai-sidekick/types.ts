/**
 * The contract between the Academorix AI sidekick section's shell and its four role demos
 * (ACA-2386). The shell owns the play order, the in-view rule and Replay / Skip; each demo only
 * plays its own script from these props and reports when it has finished.
 */
import type { Locale } from "@/lib/i18n/locale";
import type { AiSidekickCoachCopy } from "@/lib/marketing/content/ai-sidekick-coach";
import type {
  AiSidekickFamilyPageCopy,
  AiSidekickFamilyPhoneCopy,
} from "@/lib/marketing/content/ai-sidekick-family";
import type { OwnerCopy } from "@/lib/marketing/content/ai-sidekick-owner";
import type { AiSidekickShellCopy } from "@/lib/marketing/content/ai-sidekick-shell";
import type { AiSidekickVisionCopy } from "@/lib/marketing/content/ai-sidekick-vision";

/** The four roles, in play order; after Vision the loop goes back to Owner. */
export type SidekickRole = "owner" | "coach" | "family" | "vision";

export const SIDEKICK_ROLES: readonly SidekickRole[] = ["owner", "coach", "family", "vision"];

/** One language the family's phone answers in: its copy and the fixture's words in it. */
export interface FamilyPhone {
  /** The site locale of the language. */
  locale: Locale;
  /** The language's name in its own script, and the switch's short name for it ("EN", "العربية"). */
  label: string;
  short: string;
  copy: AiSidekickFamilyPhoneCopy;
  /** The fixture's words (names, titles, dates) in this language, by their English. */
  words: Readonly<Record<string, string>>;
}

/**
 * The section's words in the page's language, read on the server through the website dictionary
 * (`copy.ts`; ui.md 5e Frames, "Product pictures speak the visitor's language").
 */
export interface SidekickCopy {
  shell: AiSidekickShellCopy;
  owner: OwnerCopy;
  coach: AiSidekickCoachCopy;
  /** The coach demo's sport words in the page's language (`siteTerminology`, then the dictionary). */
  coachTerms: { venue: string; event: string };
  vision: AiSidekickVisionCopy;
  family: {
    page: AiSidekickFamilyPageCopy;
    /** The page's language first, then the other one the phone answers in. */
    phones: readonly [FamilyPhone, FamilyPhone];
  };
  /** The fixtures' words (names, places, the day) in the page's language, by their English. */
  words: Readonly<Record<string, string>>;
}

export interface DemoProps {
  /** True while the demo may advance: the section is in view, not hovered or focused, the tab is
   * visible and motion is allowed. When it turns false the demo holds its current frame. */
  playing: boolean;
  /** Reduced motion (and the server render): show the finished answer and never advance alone.
   * Chips, tabs and buttons inside the demo still work. */
  reduced: boolean;
  /** Goes up on Replay and when the section comes back into view: the demo restarts its script. */
  round: number;
  /** True after "Skip to the answer": the demo jumps to its finished answer at once. */
  skip: boolean;
  /** The page's locale: numbers, plural forms and the direction (`LOCALE_META`). */
  locale: Locale;
  /** The section's words in the page's language. */
  copy: SidekickCopy;
  /** Called once when the demo's script has finished, so the shell can move to the next role. */
  onDone: () => void;
  /** Called on the demo's first visible change (the motion check's `data-demo-change`). */
  markChange?: () => void;
}
