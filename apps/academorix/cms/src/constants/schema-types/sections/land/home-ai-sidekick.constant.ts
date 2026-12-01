/**
 * `homeAiSidekick`: "Your academy's sidekick" on the home page (ACA-2386): Academorix AI played for
 * the owner, a coach, a family and Vision, with the trust strip and the calls to action.
 *
 * Its words are code today (`apps/academorix/landing/src/constants/marketing/content/ai-sidekick-*.ts`, one interface per
 * part: `AiSidekickShellCopy`, `OwnerCopy`, `AiSidekickCoachCopy`, `AiSidekickFamilyCopy`,
 * `AiSidekickVisionCopy`). These fields mirror those interfaces so the copy can move to the dataset
 * (ACA-2546). Each group is optional: a document without it keeps the band's words from code, so the
 * schema can be deployed before the seed carries them.
 *
 * `{tokens}` (`{n}`, `{amount}`, `{guardian}` …) are filled by the demo or are merge fields shown as
 * written; keep every token. A counted phrase is a plural: `other` always, the other forms where the
 * language has them.
 */
import type { FieldDefinition } from "sanity";

import { defineSection, obj, objList, str, strList, text } from "#constants/schema-types/helpers.constant";

/** Required single-line strings. */
const w = (...names: string[]): FieldDefinition[] => names.map((n) => str(n, { required: true }));

/** A group of required strings. */
const group = (name: string, names: string[], description?: string) =>
  obj(name, w(...names), { required: true, description });

/** The forms of a counted phrase by plural category (`Plural`): `other` always. */
const pluralFields = (): FieldDefinition[] => [
  str("zero"),
  str("one"),
  str("two"),
  str("few"),
  str("many"),
  str("other", { required: true }),
];

/** A counted phrase ({n} is the number); `optional` where the code's interface has it optional. */
const plural = (name: string, o: { optional?: boolean } = {}) =>
  obj(name, pluralFields(), {
    required: !o.optional,
    description: "A counted phrase ({n} is the number): other always, the rest where they exist.",
  });

/** A step of a demo's answer: what it is doing and, optionally, what it found. */
const step = (name: string, found: "required" | "optional" | "none" = "optional") =>
  obj(
    name,
    [
      str("t", { required: true, description: "What the sidekick is doing." }),
      ...(found === "none" ? [] : [str("r", { required: found === "required" })]),
    ],
    { required: true },
  );

const link = (name: string) => obj(name, w("label", "href"), { required: true });

const role = (name: string) => group(name, ["name", "desc", "question"]);

const shell = obj(
  "shell",
  [
    ...w("eyebrow", "title", "titleMark"),
    text("lede", { required: true, rows: 2 }),
    ...w("stageLabel"),
    group("tip", ["title", "sub"]),
    ...w("rolesLabel", "tabsLabel"),
    obj("roles", [role("owner"), role("coach"), role("family"), role("vision")], {
      required: true,
    }),
    ...w("invite", "replay", "skip", "controlsLabel", "trustLabel"),
    strList("trust", { required: true, min: 3, max: 3, description: "Three trust lines." }),
    link("more"),
    link("demo"),
  ],
  {
    title: "Shell",
    description: "The band's head, the role cards, the tabs, the trust strip and the actions.",
    collapsed: true,
  },
);

/** The three steps of an owner answer, in order (a tuple in code). */
const ownerSteps = objList("steps", "sidekickOwnerStep", w("doing", "found"), {
  required: true,
  min: 3,
  max: 3,
  preview: { select: { title: "doing", subtitle: "found" } },
});

const ownerAction = obj(
  "action",
  [...w("title", "meta"), text("draft", { required: true, rows: 3 }), ...w("yes", "done", "toast")],
  { required: true },
);

const owner = obj(
  "owner",
  [
    ...w("running"),
    obj(
      "frame",
      [
        ...w("label", "scope", "search", "searchKey", "signedIn"),
        strList("nav", { required: true }),
        ...w("page", "period", "collected", "overdue"),
        plural("overdueNote"),
        ...w("due"),
        obj(
          "table",
          [
            str("context", {
              description: 'The sense of the short words ("console"). Never shown.',
            }),
            ...w("label", "family", "athlete", "amount", "status", "paid", "overdue"),
          ],
          { required: true },
        ),
        ...w("age", "athleteLine"),
      ],
      { required: true },
    ),
    group("panel", ["label", "name", "sub", "greet", "log", "chips", "placeholder", "steps"]),
    obj(
      "unpaid",
      [
        ...w("chip"),
        ownerSteps,
        plural("invoices"),
        plural("paid"),
        plural("overdue"),
        plural("reminders", { optional: true }),
        text("say", { required: true, rows: 2 }),
        obj(
          "block",
          [...w("label", "title"), plural("families"), plural("daysLate"), ...w("total")],
          {
            required: true,
          },
        ),
        ownerAction,
      ],
      { required: true },
    ),
    obj(
      "branch",
      [
        ...w("chip"),
        ownerSteps,
        plural("branches"),
        plural("sessions"),
        plural("places", { optional: true }),
        text("say", { required: true, rows: 2 }),
        group("block", ["label", "title", "unit", "waiting", "healthy", "under"]),
        plural("families"),
        ownerAction,
      ],
      { required: true },
    ),
    group("card", ["needsYes", "edit", "doneEditing", "notNow", "kept", "foot", "draftLabel"]),
  ],
  {
    title: "Owner demo",
    description:
      "The console's Money page, the owner's panel, the two scripted answers and the Needs your yes card.",
    collapsed: true,
  },
);

const coach = obj(
  "coach",
  [
    ...w("frameLabel"),
    obj(
      "console",
      [
        str("context", { description: 'The sense of the short words ("console"). Never shown.' }),
        ...w("scope", "search"),
        str("searchKey"),
        ...w("signedIn", "navLabel"),
        group("nav", ["today", "squads", "sessions", "players", "messages"]),
        ...w("title", "meta", "squad", "sessionName"),
        group("focus", ["technical", "pressing", "matchPrep"]),
        str("venue", { description: '"Pitch 2": the sport\'s venue word and its number.' }),
        ...w("sessionMeta"),
        obj(
          "status",
          [
            str("context", { description: 'The sense of the words ("session"). Never shown.' }),
            ...w("done", "next", "later"),
          ],
          { required: true },
        ),
        ...w("planTitle", "planLength"),
        group("planItems", ["warmup", "rondo", "game"]),
        ...w("addDrill", "minutes"),
      ],
      { required: true },
    ),
    group("panel", [
      "label",
      "name",
      "sub",
      "listJoin",
      "greet",
      "logLabel",
      "chipsLabel",
      "chip",
      "placeholder",
      "stepsLabel",
    ]),
    obj("steps", [step("roster"), step("attendance"), step("fitness"), step("focus")], {
      required: true,
    }),
    obj(
      "counts",
      ["sessions", "athletes", "weeks", "points", "others", "notCleared"].map((n) => plural(n)),
      { description: "Counted phrases ({n} is the number)." },
    ),
    text("say", { required: true, rows: 3, description: "The streamed answer." }),
    obj(
      "attendance",
      [
        ...w("title", "chartLabel"),
        str("delta"),
        ...w("whoCanPlay"),
        str("athletes"),
        ...w("injured"),
        str("others"),
        ...w("cleared", "medicalNote"),
      ],
      { required: true },
    ),
    group("drill", ["kicker", "name", "meta", "pictureLabel"]),
    group("action", [
      "needsYes",
      "title",
      "meta",
      "add",
      "notNow",
      "foot",
      "done",
      "dismissed",
      "toast",
    ]),
  ],
  { title: "Coach demo", description: "The words of the U12 brief.", collapsed: true },
);

const family = obj(
  "family",
  [
    obj(
      "page",
      [
        ...w("phoneLabel"),
        obj(
          "notes",
          [
            obj("only", [...w("title"), text("body", { required: true, rows: 2 })], {
              required: true,
            }),
            group("language", ["title", "toRtl", "toLtr"]),
          ],
          { required: true },
        ),
        group("names", ["ar", "en"], "The phone's second language, named in the page's language."),
      ],
      { description: "The phone's name and the two notes beside it on a wide screen." },
    ),
    obj(
      "phone",
      [
        ...w("name", "sub", "greet", "chip", "placeholder"),
        str("panelLabel"),
        str("answerLanguage"),
        ...w("conversation", "suggested", "stepsLabel"),
        group("steps", ["schedule", "goals", "invoices"]),
        plural("sessions", { optional: true }),
        plural("goals", { optional: true }),
        str("amountDue"),
        text("say", { required: true, rows: 3, description: "The answer, streamed." }),
        ...w("weekTitle"),
        group("status", ["attended", "today", "booked"]),
        ...w("goalReached", "due"),
        str("and"),
        str("slot"),
        group("action", ["badge", "title", "yes", "notNow", "foot", "done", "dismissed", "toast"]),
      ],
      { required: true },
    ),
  ],
  { title: "Family demo", description: "One child's week on the family's phone.", collapsed: true },
);

const vision = obj(
  "vision",
  [
    ...w("invite"),
    group("panel", ["name", "label", "greet", "log", "chips", "placeholder"]),
    ...w("question", "stepsLabel"),
    obj(
      "steps",
      [
        step("read", "required"),
        step("track", "required"),
        step("moments", "none"),
        step("measure", "required"),
      ],
      { required: true },
    ),
    obj(
      "counts",
      ["halves", "players", "clips", "sprints"].map((n) => plural(n)),
      { description: "Counted phrases ({n} is the number)." },
    ),
    text("answer", { required: true, rows: 3, description: "The answer, streamed." }),
    group("action", ["yesChip", "title", "meta", "yes", "notNow", "foot", "done", "kept", "toast"]),
    obj(
      "video",
      [
        ...w("label"),
        text("alt", { required: true, rows: 2, description: "The text alternative of the match." }),
        ...w("tracking", "heat", "play", "pause", "away", "speedUnit"),
      ],
      { required: true },
    ),
    obj(
      "clips",
      [
        str("context", { description: 'The sense of the words ("match"). Never shown.' }),
        ...w("title", "match", "empty", "label", "goal", "sprint", "save"),
      ],
      { required: true },
    ),
    group("stats", ["title", "span", "distance", "sprints", "topSpeed", "km", "kmh"]),
  ],
  { title: "Vision demo", description: "Match video, clips and player data.", collapsed: true },
);

export const homeAiSidekick = defineSection(
  "homeAiSidekick",
  "Academorix AI sidekick (home)",
  [shell, owner, coach, family, vision],
  {
    description:
      "Home: Academorix AI played for the owner, a coach, a family and Vision, with the trust strip. A part left empty keeps its words from code (ai-sidekick-*.ts).",
  },
);
