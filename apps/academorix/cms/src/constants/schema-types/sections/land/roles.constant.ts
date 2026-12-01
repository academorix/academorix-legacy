/**
 * New section types of the "roles" area — mirrors
 * `apps/academorix/landing/src/constants/marketing/content/schema/land/roles.constant.ts` field for field.
 */
import {
  bool,
  ctaList,
  defineSection,
  iconField,
  num,
  obj,
  objList,
  str,
  strList,
  text,
  typed,
  PRICE_TOKEN_NOTE,
} from "#constants/schema-types/helpers.constant";
import { SHIP_STATUSES, SOLUTION_KINDS, SPORT_TINTS } from "#constants/schema-types/lists.constant";

/**
 * A composed picture (`RoleArt`): a pale panel in board pixels with screens placed in it and at
 * most one card lifted in front, or a library photo filling the panel.
 */
function artField(name = "art", o: { required?: boolean; description?: string } = {}) {
  return obj(
    name,
    [
      num("width", { required: true, description: "The panel's width in board pixels." }),
      num("height", { required: true, description: "The panel's height in board pixels." }),
      str("panel", {
        list: ["secondary", "tertiary"],
        radio: true,
        description: "secondary: a hero's panel; tertiary: a card in a row.",
      }),
      str("photo", {
        description: "A library photo id (img-0NN) that fills the panel behind the layers.",
      }),
      objList(
        "layers",
        "roleArtLayer",
        [
          typed("shot", "productShot", { required: true }),
          num("top"),
          num("bottom"),
          num("start", { description: "Inset from the reading-start side." }),
          num("end", { description: "Inset from the reading-end side." }),
          num("width", { required: true, description: "The layer's width in board pixels." }),
          bool("lift", { description: "A card lifted out in front at full size." }),
          bool("bare", { description: "A lifted part that brings its own card." }),
        ],
        { preview: { select: { title: "shot.alt" } } },
      ),
      str("caption", { description: "One line under the panel." }),
    ],
    { required: o.required, description: o.description },
  );
}

const bulletStatusField = (member: string) =>
  objList(
    "bulletStatus",
    member,
    [
      str("text", { required: true, description: "The point's exact words, as in Bullets." }),
      str("status", { list: SHIP_STATUSES, required: true }),
    ],
    {
      description: "Points that are not on general sale yet: the chip follows them.",
      preview: { select: { title: "text", subtitle: "status" } },
    },
  );

export const jobTour = defineSection(
  "jobTour",
  "Jobs with screens",
  [
    str("counter", {
      description:
        'The line over each job: {n} and {total} are filled in, e.g. "Job {n} of {total}".',
    }),
    bool("phoneCard", {
      description:
        "Draw phone shots zoomed in a pale card, cut by its bottom edge, instead of as a whole phone.",
    }),
    objList(
      "items",
      "jobTourItem",
      [
        str("title", { required: true }),
        text("body", { required: true, rows: 3 }),
        strList("bullets", { required: true, description: "Three short points." }),
        objList(
          "bulletStatus",
          "jobTourBulletStatus",
          [
            str("text", {
              required: true,
              description: "The point's exact words, as in Bullets.",
            }),
            str("status", { list: SHIP_STATUSES, required: true }),
          ],
          {
            description: "Points that are not on general sale yet: the chip follows them.",
            preview: { select: { title: "text", subtitle: "status" } },
          },
        ),
        typed("shot", "productShot", {
          required: true,
          description: "The real screen the job happens in.",
        }),
        artField("art", {
          description:
            "The board's composition (a zoomed phone with a lifted card); drawn instead of Shot.",
        }),
        num("shotWidth", {
          description: "The frame's width in board pixels, where the board sets one.",
        }),
        str("status", {
          list: SHIP_STATUSES,
          description: "Leave empty for a job that works today.",
        }),
        str("noteStatus", { list: SHIP_STATUSES, description: "A chip under the points." }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "status" } } },
    ),
  ],
  {
    description:
      "A role or organisation page: the top jobs, one row each, beside the screen it happens in.",
  },
);

export const roleRules = defineSection(
  "roleRules",
  "Rules with screens",
  [
    objList(
      "items",
      "roleRule",
      [
        str("title", { required: true }),
        text("body", { required: true, rows: 3 }),
        typed("shot", "productShot", { required: true }),
        artField("art", { description: "The board's composition; drawn instead of Shot." }),
      ],
      { required: true, preview: { select: { title: "title" } } },
    ),
  ],
  {
    description:
      "Rules the product keeps for this person, each beside the screen that shows it (night band).",
  },
);

export const sportTiles = defineSection(
  "sportTiles",
  "Sport tiles",
  [
    objList(
      "items",
      "sportTile",
      [
        str("name", { required: true }),
        str("line", { required: true, description: "One line on how the card works there." }),
        str("href", { required: true, description: "The sport's page, e.g. /sports/football." }),
        str("tint", {
          list: SPORT_TINTS,
          required: true,
          description: "The sport family: the stripe's colour only.",
        }),
      ],
      { required: true, preview: { select: { title: "name", subtitle: "line" } } },
    ),
  ],
  { description: "One link tile per sport, with the sport family's stripe." },
);

export const roleVisibility = defineSection(
  "roleVisibility",
  "Who sees it",
  [
    objList(
      "points",
      "roleVisibilityPoint",
      [str("title", { required: true }), text("body", { required: true, rows: 2 })],
      { required: true, preview: { select: { title: "title" } } },
    ),
    typed("link", "linkRef"),
    objList(
      "rows",
      "roleVisibilityRow",
      [
        str("who", { required: true }),
        text("body", { required: true, rows: 2 }),
        str("chip", { required: true, description: 'The chip\'s words, e.g. "Full view".' }),
        str("level", { list: ["full", "shared", "limited", "none"], required: true }),
        str("avatar", {
          description: "A drawn avatar file for an athlete or a family member (never a photo).",
        }),
        str("photo", { description: "Library id of the official photo (staff only)." }),
      ],
      { required: true, preview: { select: { title: "who", subtitle: "chip" } } },
    ),
    str("caption"),
  ],
  { description: "Who sees this person's data: rules beside a list of people (night band)." },
);

export const roleChecklist = defineSection(
  "roleChecklist",
  "Everything this person gets",
  [
    objList(
      "groups",
      "roleChecklistGroup",
      [
        str("title", { required: true }),
        objList(
          "items",
          "roleChecklistItem",
          [
            str("text", { required: true }),
            str("status", {
              list: SHIP_STATUSES,
              description: "Leave empty for a point that works today.",
            }),
          ],
          { required: true, preview: { select: { title: "text", subtitle: "status" } } },
        ),
      ],
      { required: true, preview: { select: { title: "title" } } },
    ),
  ],
  { description: "Grouped points with ticks, a status chip on what is not on sale yet." },
);

export const roleHero = defineSection(
  "roleHero",
  "Role or organisation hero",
  [
    text("body", { required: true, rows: 4 }),
    ctaList("ctas", { description: "A secondary button, then quiet (tertiary) links." }),
    artField("art", { required: true, description: "The page's own composed picture." }),
  ],
  {
    requireTitle: true,
    description: "The top of a role or organisation page: the trail, words and its own picture.",
  },
);

export const roleRow = defineSection(
  "roleRow",
  "Feature row",
  [
    text("body", { required: true, rows: 3 }),
    strList("bullets", { required: true }),
    bulletStatusField("roleRowBulletStatus"),
    bool("flip", { description: "Draw the picture on the reading-start side." }),
    artField("art", { description: "A composed picture (else the shot)." }),
    typed("shot", "productShot"),
  ],
  { requireTitle: true, description: "One feature on its own row, beside its picture." },
);

export const roleList = defineSection(
  "roleList",
  "Statement with points",
  [text("body", { required: true, rows: 3 }), strList("points", { required: true })],
  { description: "A short statement with its points in a card beside it." },
);

export const roleQuestions = defineSection(
  "roleQuestions",
  "Questions",
  [
    objList(
      "items",
      "roleQuestion",
      [str("q", { required: true }), text("a", { description: PRICE_TOKEN_NOTE, required: true })],
      {
        required: true,
        preview: { select: { title: "q" } },
      },
    ),
    bool("structuredData", { description: "Emit FAQPage structured data (one per page)." }),
  ],
  { description: "The page's questions, the head beside the answers." },
);

export const roleNext = defineSection("roleNext", "Previous and next", [], {
  description: "The previous and next cards of the page's sibling group, above the closing band.",
});

export const solutionCards = defineSection(
  "solutionCards",
  "Solution cards",
  [
    str("kind", { required: true, list: SOLUTION_KINDS, radio: true }),
    str("exploreLabel", { required: true, description: 'The visible "more" words on each card.' }),
    objList(
      "cards",
      "solutionCard",
      [
        str("slug", { required: true, description: "The solution page's slug." }),
        str("line", { required: true }),
        str("chip", { description: 'Where the person works, e.g. "Console" or "App".' }),
      ],
      { required: true, preview: { select: { title: "slug", subtitle: "line" } } },
    ),
  ],
  { description: "The /solutions index grids: every solution page of one kind as a card." },
);

export const roleProcurement = defineSection(
  "roleProcurement",
  "Procurement with plans",
  [
    objList(
      "items",
      "roleProcurementItem",
      [
        str("title", { required: true }),
        text("body", { required: true }),
        iconField("icon", { required: true }),
      ],
      { required: true },
    ),
    obj(
      "checklist",
      [
        str("heading", { required: true }),
        strList("items", { required: true }),
        text("note"),
        typed("link", "linkRef"),
      ],
      { description: "What to have ready." },
    ),
    obj(
      "plans",
      [
        str("heading", { required: true }),
        objList(
          "items",
          "roleProcurementPlan",
          [
            str("name", { required: true }),
            str("capacity", { required: true }),
            str("price", { required: true, description: "Written from the price book." }),
            str("term", { required: true }),
          ],
          { required: true, preview: { select: { title: "name", subtitle: "price" } } },
        ),
        text("note"),
        typed("link", "linkRef"),
      ],
      { description: "The plans this kind of organisation usually chooses." },
    ),
  ],
  { description: "How this kind of organisation buys, with what to have ready and its plans." },
);

export const roleIntegrations = defineSection(
  "roleIntegrations",
  "Works with",
  [
    objList(
      "items",
      "roleIntegration",
      [
        str("name", { required: true }),
        text("body", { required: true }),
        iconField("icon", { required: true }),
        str("status", { required: true, list: ["live", "coming"], radio: true }),
      ],
      { required: true, preview: { select: { title: "name", subtitle: "status" } } },
    ),
    text("note"),
  ],
  { description: "What the organisation's work connects to, each Live or Coming." },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  roleHero,
  roleRow,
  roleList,
  roleQuestions,
  roleNext,
  solutionCards,
  roleProcurement,
  roleIntegrations,
  jobTour,
  roleRules,
  sportTiles,
  roleVisibility,
  roleChecklist,
];
