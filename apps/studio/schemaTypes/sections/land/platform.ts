/**
 * New section types of the "platform" area — mirrors
 * `apps/web/lib/marketing/content/schema/land/platform.ts` field for field.
 */
import { defineSection, obj, objList, str, strList, text } from "../../helpers";

/** Mirrors `PLATFORM_ICONS` (the glyph on a capability card's tile). */
const PLATFORM_ICONS = [
  "calendar",
  "display",
  "personPlus",
  "dashboard",
  "upload",
  "power",
  "card",
  "book",
  "payroll",
  "plug",
  "tag",
  "receipt",
  "shieldCheck",
  "heart",
  "lock",
  "eye",
  "warning",
  "personCheck",
  "sealCheck",
  "comment",
  "shield",
  "target",
  "board",
  "cup",
  "video",
  "watch",
  "phone",
  "globe",
  "megaphone",
  "palette",
  "persons",
  "pin",
  "tree",
  "ai",
  "apps",
  "code",
  "database",
  "landmark",
].map((value) => ({ title: value, value }));

const CHIP_KINDS = [
  { title: "Coming (not shipped)", value: "coming" },
  { title: "Beta", value: "beta" },
  { title: "Plan (sold from a plan upward)", value: "plan" },
  { title: "Add-on", value: "addon" },
];

export const platformSays = defineSection(
  "platformSays",
  "Three statements",
  [
    objList(
      "items",
      "platformSay",
      [str("title", { required: true }), text("body", { required: true, rows: 2 })],
      { required: true, min: 1, max: 3, preview: { select: { title: "title", subtitle: "body" } } },
    ),
  ],
  { description: "The product overview: three short statements in display type under the hero." },
);

export const platformGroup = defineSection(
  "platformGroup",
  "Capability group",
  [
    str("moreLabel", {
      required: true,
      description: 'The words at the foot of each card ("Open").',
    }),
    objList(
      "cards",
      "platformCard",
      [
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
        str("href", { required: true, description: "The capability's home page." }),
        str("icon", { required: true, list: PLATFORM_ICONS }),
        obj(
          "chip",
          [
            str("kind", { required: true, list: CHIP_KINDS }),
            str("label", {
              required: true,
              description:
                'In the board\'s words: "Coming", "Medals coming", "Business+", "Add-on".',
            }),
          ],
          { description: "Leave empty for a capability that is live on every plan." },
        ),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "href" } } },
    ),
  ],
  {
    requireTitle: true,
    description:
      "The product overview: one group of capabilities (label as eyebrow, the pain as title), a card per capability page.",
  },
);

export const platformChecklist = defineSection(
  "platformChecklist",
  "Rows of points",
  [
    str("mark", {
      required: true,
      list: [
        { title: "Clock (what follows launch)", value: "coming" },
        { title: "Check", value: "check" },
      ],
      radio: true,
    }),
    objList(
      "groups",
      "platformChecklistRow",
      [str("title", { required: true }), strList("items", { required: true })],
      { required: true, preview: { select: { title: "title" } } },
    ),
  ],
  {
    requireTitle: true,
    description:
      "The product overview: rows of short points, each row named on the reading-start side.",
  },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  platformSays,
  platformGroup,
  platformChecklist,
];
