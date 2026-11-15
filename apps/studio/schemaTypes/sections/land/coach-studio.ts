/**
 * New section types of the "coach-studio" area — mirrors
 * `apps/web/lib/marketing/content/schema/land/coach-studio.ts` field for field.
 */
import {
  bool,
  ctaList,
  defineSection,
  num,
  obj,
  objList,
  str,
  strList,
  text,
  typed,
  typedList,
} from "../../helpers";
import { SHIP_STATUSES } from "../../lists";

const PROGRAMMES = ["team", "aquatic", "individual", "academic", "combat", "youth", "community"];

/** `StudioLoop`: frames that cross-fade in turn, with a pause switch. */
const loop = () =>
  obj(
    "loop",
    [
      typedList("frames", "productShot", {
        required: true,
        description:
          "The frames in order. The first is the still shown under reduced motion; its alt text describes the whole loop.",
      }),
      num("seconds", { description: "Seconds each frame shows (4 when empty)." }),
      str("note", { description: "One sentence beside the pause switch." }),
    ],
    { required: true },
  );

/** `StudioLoopWords`: the pause switch's words. */
const loopWords = () => [
  str("pauseLabel", { required: true, description: 'The switch while the loop plays ("Pause").' }),
  str("playLabel", { required: true, description: 'The switch while it is paused ("Play").' }),
];

/** `StudioPlan`: a session plan drawn in words. */
const plan = (name = "plan") =>
  obj(name, [
    str("date", { required: true }),
    str("fit", { required: true, description: 'The chip beside the date ("Fits the session").' }),
    objList(
      "blocks",
      "studioPlanBlock",
      [
        str("time"),
        str("label", { required: true }),
        str("title", { required: true }),
        str("minutes", { required: true }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "label" } } },
    ),
    str("kitLabel"),
    objList(
      "kit",
      "studioKit",
      [str("count", { required: true }), str("label", { required: true })],
      { preview: { select: { title: "label", subtitle: "count" } } },
    ),
  ]);

/** `StudioMatch`: a match on the touchline drawn in words. */
const match = (name = "match") =>
  obj(name, [
    str("tag", { required: true }),
    str("programme", { list: PROGRAMMES, description: "Colour of the tag." }),
    str("live", { required: true }),
    str("clock"),
    str("home", { required: true }),
    str("homeNote"),
    str("away", { required: true }),
    str("awayNote"),
    str("homeScore", { required: true }),
    str("awayScore", { required: true }),
    str("to", { required: true }),
    strList("events", { description: "The event buttons; the first is drawn as pressed." }),
    objList(
      "log",
      "studioMatchLine",
      [
        str("minute", { required: true }),
        str("text", { required: true }),
        str("note", { required: true }),
      ],
      { required: true, preview: { select: { title: "text", subtitle: "minute" } } },
    ),
  ]);

export const studioHero = defineSection(
  "studioHero",
  "Coach Studio hero (board on a tablet)",
  [
    text("body", { required: true }),
    ctaList("ctas"),
    typed("link", "linkRef", {
      description: 'A quiet link beside the actions ("See it by sport").',
    }),
    loop(),
    ...loopWords(),
  ],
  { requireTitle: true, description: "Words and actions beside the board, playing its steps." },
);

export const studioSurfaces = defineSection(
  "studioSurfaces",
  "Coach Studio surfaces",
  [
    strList("checks"),
    str("pickerLabel", {
      required: true,
      description: 'Accessible name of the picker ("Surface").',
    }),
    objList(
      "surfaces",
      "studioSurface",
      [
        str("key", { required: true, regex: { pattern: /^[a-z0-9-]+$/, name: "kebab-case" } }),
        str("title", { required: true }),
        str("body", { required: true, description: "The sports drawn on it." }),
        typed("shot", "productShot", { required: true }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "body" } } },
    ),
    num("seconds", { description: "Seconds each surface shows (3 when empty)." }),
    ...loopWords(),
  ],
  { description: "Every sport's surface: words beside the surfaces, which play in turn." },
);

export const studioWeek = defineSection(
  "studioWeek",
  "Coach Studio week (bento)",
  [
    objList(
      "cells",
      "studioWeekCell",
      [
        str("day", { required: true }),
        str("step", { required: true }),
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
        typed("shot", "productShot", {
          description: "A board (detail) or the athlete's app (phone, cut by the card).",
        }),
        plan(),
        match(),
        num("span", { list: [5, 7], description: "Columns of 12 on a wide screen." }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "day" } } },
    ),
  ],
  { description: "The coach's week as four cards: a board, a plan, the app, match day." },
);

export const studioLive = defineSection(
  "studioLive",
  "Coach Studio co-editing band",
  [strList("checks"), loop(), ...loopWords()],
  { requireTitle: true, description: "Words beside a loop in a browser window." },
);

const DRILL_KINDS = [
  { title: "Mine", value: "mine" },
  { title: "Academy", value: "academy" },
  { title: "Starter set", value: "starter" },
];

export const studioDrills = defineSection(
  "studioDrills",
  "Coach Studio drill wall",
  [
    obj(
      "kinds",
      [
        str("mine", { required: true }),
        str("academy", { required: true }),
        str("starter", { required: true }),
      ],
      { required: true, title: "Source chips" },
    ),
    objList(
      "items",
      "studioDrill",
      [
        str("title", { required: true }),
        str("meta", { required: true }),
        str("sport", { required: true, description: "Sport registry key, e.g. football." }),
        str("programme", {
          required: true,
          list: PROGRAMMES,
          description: "Colour of the sport tag.",
        }),
        str("kind", { required: true, list: DRILL_KINDS, radio: true }),
        typed("shot", "productShot", { required: true }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "meta" } } },
    ),
    str("note"),
  ],
  { description: "Drill cards, each drawn from the drill's own board." },
);

export const studioLine = defineSection(
  "studioLine",
  "Coach Studio line (board to match day)",
  [
    objList(
      "stops",
      "studioStop",
      [
        str("title", { required: true }),
        str("body", { required: true }),
        str("hand", { required: true, description: "What passes on to the next stop." }),
        typed("shot", "productShot"),
        plan(),
        match(),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "body" } } },
    ),
  ],
  { description: "Four stops from the board to match day." },
);

export const studioSandbox = defineSection(
  "studioSandbox",
  "Coach Studio demo board",
  [
    strList("checks"),
    typed("pitch", "productShot", { required: true }),
    str("boardLabel", { required: true }),
    str("toolsLabel", { required: true }),
    obj(
      "tools",
      [
        str("move", { required: true }),
        str("arrow", { required: true }),
        str("add", { required: true }),
        str("play", { required: true }),
        str("stop", { required: true }),
        str("reset", { required: true }),
      ],
      { required: true },
    ),
    str("hint", { required: true }),
    str("player", { required: true, description: "{n} is the shirt number." }),
    str("opponent", { required: true, description: "{n} is the letter." }),
    str("moveHelp", { required: true }),
    str("arrowEnd", { required: true }),
    str("note"),
  ],
  { requireTitle: true, description: "A demo board to try on the page; nothing is saved." },
);

export const studioSeason = defineSection(
  "studioSeason",
  "Coach Studio season plan",
  [
    text("body", { required: true }),
    str("status", { list: SHIP_STATUSES, description: "Leave empty for a shipped part." }),
    str("label", { required: true, description: "Accessible name of the plan picture." }),
    str("team", { required: true }),
    str("range", { required: true }),
    objList(
      "weeks",
      "studioWeekTheme",
      [
        str("week", { required: true }),
        str("title", { required: true }),
        bool("phase", { description: "Part of the phase shown under the weeks." }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "week" } } },
    ),
    str("phaseNote"),
  ],
  { requireTitle: true, description: "The term by week and phase." },
);

const TILE_KINDS = [
  "formations",
  "layers",
  "setPieces",
  "plan",
  "surfaces",
  "comments",
  "export",
  "shared",
  "live",
];

export const studioShowcase = defineSection(
  "studioShowcase",
  "Coach Studio showcase (editor and tiles)",
  [
    bool("hero", { description: "The page's top: the title is the page's main heading." }),
    objList(
      "links",
      "studioShowcaseLink",
      [str("label", { required: true }), str("href", { required: true })],
      { preview: { select: { title: "label", subtitle: "href" } } },
    ),
    typed("editor", "productShot", {
      required: true,
      description:
        "The editor around the board (the board is drawn on top and plays). Its alt text describes the playback.",
    }),
    str("caption", { description: "The line under the editor." }),
    obj(
      "playback",
      [
        str("label", { required: true, description: "Accessible name of the controls." }),
        strList("steps", { required: true, description: 'The step chips ("1 · 0 s" …).' }),
        str("scrubLabel", { required: true, description: "Accessible name of the scrubber." }),
        str("length", { required: true, description: 'The length beside the scrubber ("12 s").' }),
        str("pill", { required: true, description: "The label beside the selected player." }),
        ...loopWords(),
      ],
      { required: true },
    ),
    objList(
      "tiles",
      "studioShowcaseTile",
      [
        str("kind", { required: true, list: TILE_KINDS, description: "Picks the tile's drawing." }),
        str("kicker", { required: true }),
        str("title", { required: true }),
        text("body", { required: true }),
        bool("wide", { description: "Two columns of three on a wide screen." }),
        str("status", { list: SHIP_STATUSES, description: "Leave empty for a shipped part." }),
        strList("tags"),
        typed("shot", "productShot"),
        typed("shotDark", "productShot", {
          description: "The same picture in the dark theme (for a picture in the light theme).",
        }),
        obj("formations", [
          str("label", { required: true }),
          objList(
            "options",
            "studioShape",
            [
              str("key", { required: true, description: "The drawing's id: 332, 323 or 2321." }),
              str("label", { required: true }),
            ],
            { required: true, preview: { select: { title: "label", subtitle: "key" } } },
          ),
          str("boardLabel", { required: true, description: "{shape} is the chosen shape." }),
          str("listLabel", { required: true }),
          objList(
            "cards",
            "studioShapeCard",
            [
              str("title", { required: true }),
              str("source", { required: true }),
              str("use", { required: true }),
            ],
            { preview: { select: { title: "title", subtitle: "source" } } },
          ),
        ]),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "kicker" } } },
    ),
  ],
  {
    requireTitle: true,
    description: "Coach Studio at a glance: the editor playing a drill, then one tile per part.",
  },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  studioShowcase,
  studioHero,
  studioSurfaces,
  studioWeek,
  studioLive,
  studioDrills,
  studioLine,
  studioSandbox,
  studioSeason,
];
