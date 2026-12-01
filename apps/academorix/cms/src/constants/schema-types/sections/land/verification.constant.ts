/**
 * Section types of "How academies are verified" (`/trust/how-academies-are-verified`, ACA-2323) —
 * mirrors `apps/academorix/landing/src/constants/marketing/content/schema/land/verification.constant.ts` field for field; drawn by
 * `apps/academorix/landing/src/components/land/sections/verification/`.
 *
 * The page shows the four marks the product names (Verified academy, Verified coach, Identity
 * checked, Guardian verified): four marks for four subjects, not levels of one academy. A field
 * named `kind` or `frame` is an identifier, never translated; every other word is prose. Never
 * describe a check here that the product does not run: this is a public claim.
 */
import type { FieldDefinition } from "sanity";

import { defineSection, obj, objList, str, strList, text, typed } from "#constants/schema-types/helpers.constant";

const MARK_KINDS = [
  { title: "Verified academy", value: "academy" },
  { title: "Verified coach", value: "coach" },
  { title: "Identity checked", value: "identity" },
  { title: "Guardian verified", value: "guardian" },
];

const markKind = (description = "Which mark: picks the shield's drawing.") =>
  str("kind", { required: true, list: MARK_KINDS, description });

/** A mark with its name beside it (a mark is never shown without its name). */
const markName = (): FieldDefinition[] => [markKind(), str("name", { required: true })];

const MARK_PREVIEW = { select: { title: "name", subtitle: "kind" } };

export const verifyHero = defineSection(
  "verifyHero",
  "Verification (hero with the four marks)",
  [
    text("body", { required: true }),
    typed("primary", "ctaLink", { description: "The page's lime action." }),
    typed("secondary", "ctaLink"),
    str("marksLabel", { required: true, description: "Accessible name of the row of marks." }),
    objList("marks", "verifyHeroMark", markName(), { required: true, preview: MARK_PREVIEW }),
    obj(
      "example",
      [
        str("label", { required: true, description: "The example card in words." }),
        str("name", { required: true, description: "A sample academy, labelled as one." }),
        str("place", { required: true }),
        str("mark", { required: true }),
        str("date", { required: true, description: '"Last checked 10 Nov 2026".' }),
        str("sample", { required: true, description: '"Example academy · sample data".' }),
      ],
      { required: true },
    ),
  ],
  { requireTitle: true },
);

const fitLine = (): FieldDefinition[] => [...markName(), str("text", { required: true })];

export const verifyMarks = defineSection(
  "verifyMarks",
  "Verification (the four marks, each with its job)",
  [
    obj(
      "labels",
      [
        str("checked", { required: true, description: '"What is checked".' }),
        str("seenBy", { required: true, description: '"Who sees it".' }),
        str("renewed", { required: true, description: '"Checked again".' }),
        str("off", { required: true, description: '"Goes off when".' }),
      ],
      { required: true, description: "The four fact words, the same on every card." },
    ),
    objList(
      "items",
      "verifyMarkCard",
      [
        ...markName(),
        str("for", { required: true, description: 'Who carries it ("For the academy").' }),
        text("job", { required: true, rows: 2 }),
        strList("checked", {
          required: true,
          multiline: true,
          description: "One line is drawn as a sentence, several as a list.",
        }),
        text("seenBy", { required: true, rows: 2 }),
        text("renewed", { required: true, rows: 2 }),
        text("off", { required: true, rows: 2 }),
      ],
      { required: true, preview: MARK_PREVIEW },
    ),
    obj(
      "fit",
      [
        str("label", { required: true }),
        objList("inputs", "verifyFitLine", fitLine(), {
          required: true,
          preview: { select: { title: "name", subtitle: "text" } },
        }),
        obj("output", fitLine(), { required: true }),
      ],
      {
        description: "The strip of how the marks fit together (the people's under the academy's).",
      },
    ),
  ],
  { requireTitle: true },
);

export const verifyChecks = defineSection(
  "verifyChecks",
  "Verification (the five checks beside the console steps)",
  [
    objList(
      "items",
      "verifyCheck",
      [
        str("kind", {
          required: true,
          list: [
            { title: "The business", value: "business" },
            { title: "The owner", value: "owner" },
            { title: "A sports authority licence", value: "licence" },
            { title: "Safeguarding lead and deputy", value: "safeguarding" },
            { title: "Every person who works with children", value: "staff" },
          ],
          description: "Picks the pictogram.",
        }),
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
        str("neverShown", { description: 'What families never see of it ("Never shown: …").' }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "kind" } } },
    ),
    obj(
      "demo",
      [
        str("label", { required: true, description: "The drawn console in words." }),
        str("bar", { required: true, description: "The window's title line." }),
        str("steps", { required: true }),
        str("done", { required: true }),
        objList(
          "rows",
          "verifyChecksRow",
          [str("label", { required: true }), str("status", { required: true })],
          { required: true, preview: { select: { title: "label", subtitle: "status" } } },
        ),
        str("mark", { required: true }),
        str("markNote", { required: true }),
        str("sample", { required: true }),
        str("replay", { required: true, description: "The replay button's name." }),
      ],
      { required: true, description: "The console's Verified academy steps, a labelled sample." },
    ),
  ],
  { requireTitle: true },
);

export const verifyLifecycle = defineSection(
  "verifyLifecycle",
  "Verification (life of a mark)",
  [
    objList(
      "steps",
      "verifyLifeStep",
      [
        str("kind", {
          required: true,
          radio: true,
          list: [
            { title: "No mark yet", value: "waiting" },
            { title: "The mark is on", value: "on" },
            { title: "Removed (an empty outline, never red)", value: "off" },
          ],
          description: "What the node shows.",
        }),
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
        str("chip", { required: true }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "chip" } } },
    ),
    str("loop", { description: "The line under the track." }),
  ],
  { requireTitle: true },
);

export const verifyPromises = defineSection(
  "verifyPromises",
  "Verification (three promises)",
  [
    objList(
      "items",
      "verifyPromise",
      [
        str("kind", {
          required: true,
          list: [
            { title: "Never shows a document", value: "document" },
            { title: "Never grants rights", value: "rights" },
            { title: "Goes off when a check fails", value: "off" },
          ],
          description: "Picks the pictogram.",
        }),
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "body" } } },
    ),
  ],
  {
    description:
      "Trust content: each statement must stay true of the product, word for word in every language.",
  },
);

type Frame = "site" | "app" | "staff";

/** A field shown only for some kinds of drawn screen (the others hide it). */
function only(frames: Frame | Frame[], field: FieldDefinition): FieldDefinition {
  const shown = new Set<string>(Array.isArray(frames) ? frames : [frames]);
  return {
    ...field,
    hidden: ({ parent }: { parent?: { frame?: string } }) => !shown.has(parent?.frame ?? ""),
  } as FieldDefinition;
}

export const verifyPlaces = defineSection(
  "verifyPlaces",
  "Verification (where each mark shows)",
  [
    str("tabsLabel", { required: true, description: "Accessible name of the tabs." }),
    objList(
      "tabs",
      "verifyPlace",
      [
        str("frame", {
          required: true,
          radio: true,
          list: [
            { title: "The academy's site", value: "site" },
            { title: "The family app", value: "app" },
            { title: "The staff view", value: "staff" },
          ],
          description: "Which screen is drawn. Only its own fields show below.",
        }),
        str("label", { required: true, description: "The tab's words." }),
        text("alt", { required: true, rows: 2, description: "The drawn screen in words." }),
        objList(
          "notes",
          "verifyPlaceNote",
          [...markName(), text("body", { required: true, rows: 2 })],
          { required: true, preview: MARK_PREVIEW },
        ),
        str("sample", { required: true, description: '"Example academy · sample names".' }),
        only("site", str("url", { description: "The address bar." })),
        only(["site", "app"], str("academy", { description: "A sample academy." })),
        only(["site", "app", "staff"], str("chip")),
        only("site", strList("nav")),
        only("site", str("popTitle")),
        only("site", text("popBody", { rows: 2 })),
        only("site", str("popLink", { description: "Drawn, not a link." })),
        only(
          "site",
          objList(
            "coaches",
            "verifyPlaceCoach",
            [
              str("name", { required: true }),
              str("role", { required: true }),
              str("chip", { description: "Set: the coach carries the Verified coach mark." }),
            ],
            { preview: { select: { title: "name", subtitle: "role" } } },
          ),
        ),
        only("app", str("place")),
        only(
          "app",
          objList(
            "sessions",
            "verifyPlaceSession",
            [
              str("title", { required: true }),
              str("line", { required: true }),
              str("coach", { required: true }),
            ],
            { preview: { select: { title: "title", subtitle: "coach" } } },
          ),
        ),
        only("app", str("step")),
        only("staff", str("bar")),
        only("staff", str("name")),
        only("staff", str("sub")),
        only(
          "staff",
          objList(
            "facts",
            "verifyPlaceFact",
            [str("label", { required: true }), str("value", { required: true })],
            { preview: { select: { title: "label", subtitle: "value" } } },
          ),
        ),
        only(
          "staff",
          obj("release", [
            str("label", { required: true }),
            str("chip", { required: true }),
            text("note", { required: true, rows: 2 }),
          ]),
        ),
      ],
      { required: true, preview: { select: { title: "label", subtitle: "frame" } } },
    ),
    obj(
      "table",
      [
        str("caption", { required: true }),
        strList("columns", { required: true }),
        objList(
          "rows",
          "verifyPlaceRow",
          [
            markKind(),
            strList("cells", { required: true, description: "The first cell is the mark's name." }),
          ],
          { required: true, preview: { select: { title: "kind" } } },
        ),
      ],
      { required: true, description: "Every mark's places, for reading and for screen readers." },
    ),
  ],
  { requireTitle: true },
);

export const verifyMeaning = defineSection(
  "verifyMeaning",
  "Verification (what a mark tells a family)",
  [
    objList(
      "items",
      "verifyPopover",
      [
        markKind(),
        str("label", { required: true, description: "The drawn popover in words." }),
        str("title", { required: true }),
        text("meaning", { required: true, rows: 2 }),
        str("checkedLabel", { required: true }),
        strList("checked", { required: true }),
        str("by", { required: true, description: '"Confirmed by {who} on 10 Nov 2026".' }),
        str("who", { required: true }),
        text("benefit", { required: true, rows: 2 }),
        str("caption", { required: true }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "kind" } } },
    ),
    obj(
      "lapsed",
      [
        str("label", { required: true }),
        str("name", { required: true, description: "A sample name." }),
        str("role", { required: true }),
        text("family", { required: true, rows: 2, description: "What families see." }),
        str("chip", { required: true, description: "The staff warning chip." }),
        text("staff", { required: true, rows: 2, description: "What staff see." }),
        str("caption", { required: true }),
      ],
      { required: true, description: "A check that lapses: no mark and no reason for families." },
    ),
  ],
  { requireTitle: true },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  verifyHero,
  verifyMarks,
  verifyChecks,
  verifyLifecycle,
  verifyPromises,
  verifyPlaces,
  verifyMeaning,
];
