/**
 * New section types of the "orgs" area (`/enterprise`, the Enterprise page) — mirrors
 * `apps/academorix/landing/src/constants/marketing/content/schema/land/orgs.constant.ts` field for field.
 *
 * Numbers that live in code (plan capacity, prices, the data region) are filled into the words by
 * the landing's document from `@academorix/domain`; an editor changing them here changes words only.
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
  typedList,
} from "#constants/schema-types/helpers.constant";

const label = () =>
  obj(
    "label",
    [
      str("lead", {
        required: true,
        description: 'The strong words, e.g. "From sign-up to live".',
      }),
      str("rest", { description: "Muted words after a middle dot." }),
    ],
    { required: true, description: "The small label over the title." },
  );

const pct = (name: string, o: { required?: boolean; description?: string } = {}) =>
  num(name, { ...o, min: 0, max: 100 });

const option = (name: string, member: string, description: string) =>
  objList(
    name,
    member,
    [
      str("id", { required: true, description: "Stable id sent with the form." }),
      str("label", { required: true }),
      str("short", { description: "A shorter label where space is tight." }),
    ],
    { required: true, description, preview: { select: { title: "label", subtitle: "id" } } },
  );

const rollAcademy = objList(
  "academies",
  "entRollAcademy",
  [
    str("name", { required: true }),
    str("status", {
      required: true,
      list: [
        { title: "Live", value: "live" },
        { title: "Set-up mode", value: "setup" },
      ],
    }),
    str("statusLabel", { required: true }),
    str("country", { required: true, description: "ISO country of the flag, e.g. AE." }),
    str("place", { required: true, description: '"UAE · 3 branches".' }),
    str("athletes", { required: true }),
    obj(
      "currency",
      [
        str("code", { required: true }),
        str("kind", {
          required: true,
          list: [
            { title: "Base currency", value: "base" },
            { title: "Its own currency", value: "own" },
            { title: "None yet", value: "none" },
          ],
        }),
      ],
      { required: true },
    ),
    str("money", { description: "The amount beside the chip; empty when there is none yet." }),
    str("note", { required: true, description: "Wide screens: the line under the money." }),
    str("notePhone", { description: "Phones: shorter words beside the money." }),
  ],
  { required: true, preview: { select: { title: "name", subtitle: "place" } } },
);

export const entHero = defineSection(
  "entHero",
  "Enterprise (hero)",
  [
    label(),
    text("body", { required: true }),
    ctaList("ctas", {
      max: 2,
      description:
        "The first is the page's lime action (to the contact block), the second a quiet one.",
    }),
    obj(
      "rollup",
      [
        text("label", { required: true, rows: 3, description: "What the drawing shows." }),
        obj(
          "group",
          [
            str("name", { required: true }),
            str("meta", { required: true }),
            str("metaPhone", { description: "Phones: shorter meta." }),
            str("asOf", { required: true, description: 'When it was worked out, e.g. "16:32".' }),
            objList(
              "figures",
              "entRollFigure",
              [str("value", { required: true }), str("label", { required: true })],
              {
                required: true,
                max: 2,
                preview: { select: { title: "value", subtitle: "label" } },
              },
            ),
            obj(
              "own",
              [
                str("currency", { required: true }),
                str("value", { required: true }),
                str("text", { required: true }),
                str("textPhone"),
              ],
              { required: true, description: "The second currency, on its own line." },
            ),
          ],
          { required: true },
        ),
        str("athletesWord", {
          required: true,
          description: 'The unit after a count ("athletes").',
        }),
        rollAcademy,
        str("caption", { required: true }),
        str("captionPhone"),
      ],
      { required: true, description: "The roll-up on the right of the hero (sample data)." },
    ),
    str("audienceLabel", { required: true, description: "Accessible name of the list." }),
    objList(
      "audience",
      "entAudience",
      [
        iconField("icon", { required: true }),
        str("title", { required: true }),
        text("text", { required: true, rows: 2 }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "text" } } },
    ),
  ],
  { requireTitle: true, description: "2026-11 design: the Enterprise page's hero." },
);

const screen = (name: string, o: { required?: boolean } = {}) =>
  obj(
    name,
    [
      str("label", { required: true, description: "The caption above the frame." }),
      str("status", { list: [{ title: "Beta", value: "beta" }] }),
      typed("shot", "productShot", { required: true }),
    ],
    o,
  );

export const entSays = defineSection(
  "entSays",
  "Enterprise: statements and screens",
  [
    str("label", { required: true, description: "Accessible name of the band." }),
    objList(
      "says",
      "entSay",
      [str("title", { required: true }), text("text", { required: true, rows: 2 })],
      { required: true, max: 3, preview: { select: { title: "title", subtitle: "text" } } },
    ),
    text("caption", { required: true, rows: 2 }),
    text("captionPhone", { required: true, rows: 2 }),
    objList(
      "screens",
      "entScreen",
      [
        str("label", { required: true, description: "The caption above the frame." }),
        str("status", { list: [{ title: "Beta", value: "beta" }] }),
        typed("shot", "productShot", { required: true }),
      ],
      { required: true, max: 2, preview: { select: { title: "label", subtitle: "status" } } },
    ),
    screen("phoneScreen", { required: true }),
  ],
  { description: "2026-11 design: the raised band under the hero." },
);

export const entNext = defineSection("entNext", "Enterprise: previous and next", [], {
  description: "The group's previous / next cards, from the product bar's data.",
});

export const entTimeline = defineSection(
  "entTimeline",
  "Enterprise: from sign-up to live",
  [
    label(),
    obj(
      "legend",
      [
        str("with", { required: true }),
        str("apart", { required: true }),
        str("label", { required: true, description: 'Accessible name of the key ("Key").' }),
      ],
      { required: true },
    ),
    obj("columns", [str("step", { required: true }), str("does", { required: true })], {
      required: true,
    }),
    objList(
      "phases",
      "entPhase",
      [
        str("label", { required: true }),
        pct("at", { required: true, description: "% of the track." }),
        bool("low", { description: "On the lower line." }),
        bool("current", { description: "The phase the product works in." }),
      ],
      { required: true, preview: { select: { title: "label", subtitle: "at" } } },
    ),
    objList(
      "steps",
      "entTimelineStep",
      [
        iconField("icon", { required: true }),
        str("label", { required: true }),
        text("note", {
          required: true,
          rows: 2,
          description: "{provider} marks where the provider's mark and name go.",
        }),
        obj("provider", [str("key", { required: true }), str("name", { required: true })], {
          description: "The provider named in the note.",
        }),
        pct("withStart", { required: true }),
        pct("withWidth", { required: true }),
        pct("apartStart"),
        pct("apartWidth"),
        str("apartNote", { description: "Words in place of the dotted line (no such step)." }),
      ],
      { required: true, preview: { select: { title: "label", subtitle: "note" } } },
    ),
    obj(
      "goLive",
      [
        iconField("icon", { required: true }),
        str("label", { required: true }),
        text("note", { required: true, rows: 2 }),
        str("check", { required: true }),
        str("checkPhone", { description: "Phones: the shorter pill." }),
        pct("checkAt", { required: true }),
        str("live", { required: true }),
        pct("liveAt", { required: true }),
      ],
      { required: true },
    ),
    text("chartLabel", { required: true, description: "What the chart says, for screen readers." }),
    str("sample", { required: true }),
    text("footnote", { required: true, rows: 2 }),
  ],
  { requireTitle: true, description: "2026-11 design: the set-up path, illustrative." },
);

export const entLevel = defineSection(
  "entLevel",
  "Enterprise: the organization level",
  [
    label(),
    objList(
      "cards",
      "entLevelCard",
      [
        str("title", { required: true }),
        text("body", { required: true }),
        str("status", {
          list: [
            { title: "Coming", value: "coming" },
            { title: "Beta", value: "beta" },
          ],
        }),
        typed("shot", "productShot", { required: true }),
        obj("crop", [num("width"), num("start")], {
          description: "Where the cut screen sits on the card (px): its width and start inset.",
        }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "status" } } },
    ),
    text("caption", { rows: 2 }),
  ],
  { requireTitle: true },
);

export const entSecurity = defineSection(
  "entSecurity",
  "Enterprise: security and residency",
  [
    label(),
    strList("checks", { required: true }),
    typedList("links", "linkRef", { max: 2 }),
    str("ledgerLabel", { required: true, description: "Accessible name of the ledger." }),
    str("ledgerAnchor", { description: 'The ledger\'s anchor ("data-residency").' }),
    obj("ledgerHead", [str("what", { required: true }), str("where", { required: true })], {
      required: true,
      description: "The ledger's column heads.",
    }),
    objList(
      "ledger",
      "entLedgerRow",
      [
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
        str("where", { required: true }),
        str("whereNote"),
        bool("flag", { description: "Show the live data region's flag." }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "where" } } },
    ),
    obj(
      "never",
      [str("title", { required: true }), str("note"), strList("items", { required: true })],
      { required: true },
    ),
    obj(
      "cert",
      [
        str("title", { required: true }),
        str("chip", { required: true }),
        strList("paragraphs", { required: true, multiline: true }),
      ],
      { required: true },
    ),
  ],
  { requireTitle: true, description: "The trust wording is being rewritten by the design lane." },
);

export const entCases = defineSection(
  "entCases",
  "Enterprise: sample stories",
  [
    label(),
    str("sample", { required: true, description: 'The chip on every card ("Sample").' }),
    str("previous", { required: true }),
    str("next", { required: true }),
    str("listLabel", { required: true }),
    objList(
      "cases",
      "entCase",
      [
        str("kicker", { required: true }),
        str("title", { required: true }),
        text("body", { required: true }),
        str("status", { list: [{ title: "Beta", value: "beta" }] }),
        typed("shot", "productShot", { required: true }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "kicker" } } },
    ),
  ],
  { requireTitle: true },
);

export const entContact = defineSection(
  "entContact",
  "Enterprise: talk to us (form)",
  [
    label(),
    strList("steps", { required: true }),
    obj(
      "plan",
      [
        str("label", { required: true }),
        objList(
          "rows",
          "entPlanRow",
          [str("term", { required: true }), str("value", { required: true })],
          { required: true, preview: { select: { title: "term", subtitle: "value" } } },
        ),
      ],
      { required: true, description: "Values come from the price book in code." },
    ),
    obj(
      "form",
      [
        str("organization", { required: true }),
        str("organizationPlaceholder", { required: true }),
        str("emailPlaceholder", { required: true }),
        str("role", { required: true }),
        str("rolePlaceholder", { required: true }),
        option("roles", "entRole", "The roles a visitor picks from."),
        str("academies", { required: true }),
        option("academyOptions", "entAcademies", "How many academies."),
        str("message", { required: true }),
        str("optional", { required: true }),
        text("messagePlaceholder", { required: true, rows: 2 }),
        str("consent", { required: true }),
        str("submit", { required: true }),
        str("note", { required: true }),
        str("successTitle", { required: true }),
        text("successBody", {
          required: true,
          rows: 2,
          description: "{email} is the visitor's address.",
        }),
        obj(
          "errors",
          [
            str("organization", { required: true }),
            str("role", { required: true }),
            str("academies", { required: true }),
            str("consent", { required: true }),
          ],
          { required: true },
        ),
      ],
      { required: true },
    ),
  ],
  { requireTitle: true },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  entHero,
  entSays,
  entTimeline,
  entLevel,
  entSecurity,
  entCases,
  entContact,
  entNext,
];
