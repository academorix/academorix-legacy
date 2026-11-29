import { markInk } from "../ui/brand-contrast";
import {
  STORY_KIND,
  storyFrame,
  type StoryFrame,
  type StoryKind,
  type StoryTrigger,
} from "./triggers";

/*
 * Auto stories (plan ai-full-scope §17): the branded card a draft becomes. The academy's colours fill
 * the card, the Academorix frame sits around it, and one of the set illustrations (brand pictograms,
 * never a photo of a person) decorates it. Text on the card is facts only: the team name, the score,
 * a first name the guardian allowed. The opponent is never on a card or in a caption.
 *
 * `templateCaptions` is the caption without AI (`ai.stories.captions` off, the academy's AI off, a
 * held AI answer): en final, ar and ru drafts for a native read.
 */

export type StoryIllustration =
  | "pitch_lines"
  | "whistle"
  | "lineup_board"
  | "trophy"
  | "medal"
  | "stopwatch"
  | "belt"
  | "star"
  | "cones"
  | "camera";

export interface StoryTemplate {
  id: string;
  kind: StoryKind;
  /** score | list | hero | media | diagram */
  layout: "score" | "list" | "hero" | "media" | "diagram";
  illustration: StoryIllustration;
}

export const STORY_TEMPLATES: Record<string, StoryTemplate> = {
  score_card: {
    id: "score_card",
    kind: "score_card",
    layout: "score",
    illustration: "pitch_lines",
  },
  half_time_card: {
    id: "half_time_card",
    kind: "score_card",
    layout: "score",
    illustration: "whistle",
  },
  trophy_card: { id: "trophy_card", kind: "score_card", layout: "score", illustration: "trophy" },
  lineup_card: { id: "lineup_card", kind: "lineup", layout: "list", illustration: "lineup_board" },
  moment_card: { id: "moment_card", kind: "moment", layout: "hero", illustration: "pitch_lines" },
  spotlight_card: { id: "spotlight_card", kind: "spotlight", layout: "hero", illustration: "star" },
  milestone_card: {
    id: "milestone_card",
    kind: "milestone",
    layout: "hero",
    illustration: "medal",
  },
  result_card: { id: "result_card", kind: "result", layout: "hero", illustration: "stopwatch" },
  belt_card: { id: "belt_card", kind: "result", layout: "hero", illustration: "belt" },
  medal_card: { id: "medal_card", kind: "result", layout: "hero", illustration: "medal" },
  highlight_card: {
    id: "highlight_card",
    kind: "highlight",
    layout: "media",
    illustration: "camera",
  },
  drill_card: { id: "drill_card", kind: "drill", layout: "diagram", illustration: "cones" },
};

/** The template a trigger uses. */
export function storyTemplateFor(trigger: StoryTrigger): StoryTemplate {
  switch (trigger) {
    case "half_time":
      return STORY_TEMPLATES.half_time_card!;
    case "full_time":
      return STORY_TEMPLATES.score_card!;
    case "tournament_win":
      return STORY_TEMPLATES.trophy_card!;
    case "lineup_confirmed":
      return STORY_TEMPLATES.lineup_card!;
    case "goal":
      return STORY_TEMPLATES.moment_card!;
    case "player_of_match":
      return STORY_TEMPLATES.spotlight_card!;
    case "milestone":
      return STORY_TEMPLATES.milestone_card!;
    case "belt_grading":
      return STORY_TEMPLATES.belt_card!;
    case "gymnastics_medal":
      return STORY_TEMPLATES.medal_card!;
    case "swimming_pb":
    case "athletics_time":
      return STORY_TEMPLATES.result_card!;
    case "training_highlight":
      return STORY_TEMPLATES.highlight_card!;
    case "drill_of_week":
      return STORY_TEMPLATES.drill_card!;
  }
}

/** Facts a card and a template caption may carry (never an opponent, never a surname). */
export interface StoryFacts {
  teamName: string;
  /** The team's score (match triggers, tournament win). */
  score?: { ours: number; theirs: number } | null;
  minute?: number | null;
  /** First names of tagged children whose guardians allowed it (photo consent). */
  names?: readonly string[];
  /** A result in its own words ("1:02.45", "Yellow belt", "Gold"), from the coach. */
  result?: string | null;
  /** Milestone label ("First goal"), drill title, competition name … */
  label?: string | null;
  /** The sport's own words (`terminology(sportKey)`): match word and player-of-the-match word. */
  eventWord?: string;
  mvpWord?: string;
}

export interface StoryCard {
  template: string;
  kind: StoryKind;
  frame: StoryFrame;
  /** Always the Academorix frame around the academy's card. */
  frameBrand: "academorix";
  illustration: StoryIllustration;
  layout: StoryTemplate["layout"];
  colors: { background: string; ink: string; accent: string };
  teamName: string;
  score: { ours: number; theirs: number } | null;
  /** Names shown on the card: only those the consent check allowed. */
  names: string[];
  result: string | null;
  label: string | null;
}

const HEX = /^#[0-9a-f]{6}$/i;
/** Brand lime (Volt), the Academorix accent. */
export const ACADEMORIX_ACCENT = "#D4FF3A";

export function storyCard(
  trigger: StoryTrigger,
  facts: StoryFacts,
  brand: { primary: string | null | undefined; accent?: string | null },
): StoryCard {
  const t = storyTemplateFor(trigger);
  const background = brand.primary && HEX.test(brand.primary) ? brand.primary : "#111111";
  const accent = brand.accent && HEX.test(brand.accent) ? brand.accent : ACADEMORIX_ACCENT;
  return {
    template: t.id,
    kind: STORY_KIND[trigger],
    frame: storyFrame(trigger, facts.score),
    frameBrand: "academorix",
    illustration: t.illustration,
    layout: t.layout,
    colors: { background, ink: markInk(background), accent },
    teamName: facts.teamName,
    score: facts.score ?? null,
    names: [...(facts.names ?? [])],
    result: facts.result ?? null,
    label: facts.label ?? null,
  };
}

// --- template captions ------------------------------------------------------------------------------

export const STORY_LOCALES = ["en", "ar", "ru"] as const;
export type StoryLocale = (typeof STORY_LOCALES)[number];
export type StoryCaptions = Record<StoryLocale, string>;

const list = (names: readonly string[], and: string) =>
  names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} ${and} ${names[names.length - 1]}`;

/** Caption without AI, in every story language. Names appear only when passed (consented). */
export function templateCaptions(trigger: StoryTrigger, f: StoryFacts): StoryCaptions {
  const team = f.teamName;
  const s = f.score ? `${f.score.ours}–${f.score.theirs}` : "";
  const names = f.names ?? [];
  const who = { en: list(names, "and"), ar: list(names, "و"), ru: list(names, "и") };
  const event = f.eventWord ?? "match";
  const mvp = f.mvpWord ?? "Player of the match";
  const label = f.label ?? "";
  const result = f.result ?? "";
  switch (trigger) {
    case "lineup_confirmed":
      return {
        en: names.length ? `${team} line-up: ${who.en}. Let's go!` : `${team} are ready. Let's go!`,
        ar: names.length ? `تشكيلة ${team}: ${who.ar}. هيا بنا!` : `${team} جاهزون. هيا بنا!`,
        ru: names.length ? `Состав ${team}: ${who.ru}. Вперёд!` : `${team} готовы. Вперёд!`,
      };
    case "goal":
      return {
        en: names.length ? `Goal! ${who.en} scores for ${team}. ${s}` : `Goal for ${team}! ${s}`,
        ar: names.length ? `هدف! ${who.ar} يسجّل لـ${team}. ${s}` : `هدف لـ${team}! ${s}`,
        ru: names.length ? `Гол! ${who.ru} забивает за ${team}. ${s}` : `Гол ${team}! ${s}`,
      };
    case "half_time":
      return {
        en: `Half time: ${team} ${s}`,
        ar: `نهاية الشوط الأول: ${team} ${s}`,
        ru: `Перерыв: ${team} ${s}`,
      };
    case "full_time": {
      const won = !!f.score && f.score.ours > f.score.theirs;
      return {
        en: won ? `Victory! ${team} win ${s}` : `Full time: ${team} ${s} · what a ${event}`,
        ar: won ? `فوز! ${team} ينتصرون ${s}` : `النهاية: ${team} ${s}`,
        ru: won ? `Победа! ${team} выигрывают ${s}` : `Финальный свисток: ${team} ${s}`,
      };
    }
    case "player_of_match":
      return {
        en: names.length ? `${mvp}: ${who.en}` : `${mvp} from ${team}`,
        ar: names.length ? `أفضل لاعب: ${who.ar}` : `أفضل لاعب في ${team}`,
        ru: names.length ? `Лучший игрок: ${who.ru}` : `Лучший игрок ${team}`,
      };
    case "milestone":
      return {
        en: names.length ? `${label}! Well done, ${who.en}` : `${label} for ${team}!`,
        ar: names.length ? `${label}! أحسنت يا ${who.ar}` : `${label} في ${team}!`,
        ru: names.length ? `${label}! Молодец, ${who.ru}` : `${label} в ${team}!`,
      };
    case "swimming_pb":
    case "athletics_time":
      return {
        en: names.length
          ? `New personal best for ${who.en}: ${result}`
          : `New personal best in ${team}: ${result}`,
        ar: names.length
          ? `رقم شخصي جديد لـ${who.ar}: ${result}`
          : `رقم شخصي جديد في ${team}: ${result}`,
        ru: names.length
          ? `Новый личный рекорд: ${who.ru}, ${result}`
          : `Новый личный рекорд в ${team}: ${result}`,
      };
    case "belt_grading":
      return {
        en: names.length ? `${who.en} earned the ${result}` : `New belts in ${team}: ${result}`,
        ar: names.length ? `${who.ar} نال ${result}` : `أحزمة جديدة في ${team}: ${result}`,
        ru: names.length ? `${who.ru}: новый пояс, ${result}` : `Новые пояса в ${team}: ${result}`,
      };
    case "gymnastics_medal":
      return {
        en: names.length ? `${result} medal for ${who.en}!` : `${result} medal for ${team}!`,
        ar: names.length ? `ميدالية ${result} لـ${who.ar}!` : `ميدالية ${result} لـ${team}!`,
        ru: names.length ? `Медаль (${result}) у ${who.ru}!` : `Медаль (${result}) у ${team}!`,
      };
    case "tournament_win":
      return {
        en: `Champions! ${team} won ${label || "the tournament"}`,
        ar: `أبطال! ${team} فازوا بـ${label || "البطولة"}`,
        ru: `Чемпионы! ${team} выиграли ${label || "турнир"}`,
      };
    case "training_highlight":
      return {
        en: `Training highlight from ${team}`,
        ar: `من تدريبات ${team}`,
        ru: `Лучший момент тренировки ${team}`,
      };
    case "drill_of_week":
      return {
        en: `Drill of the week: ${label}`,
        ar: `تمرين الأسبوع: ${label}`,
        ru: `Упражнение недели: ${label}`,
      };
  }
}
