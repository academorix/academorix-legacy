/**
 * New section types of the "roles" area — mirrors
 * `apps/web/lib/marketing/content/schema/land/roles.ts` field for field.
 */
import { bool, defineSection, objList, str, strList, text, typed } from "../../helpers";
import { SHIP_STATUSES, SPORT_TINTS } from "../../lists";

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
        str("status", {
          list: SHIP_STATUSES,
          description: "Leave empty for a job that works today.",
        }),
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

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  jobTour,
  roleRules,
  sportTiles,
  roleVisibility,
  roleChecklist,
];
