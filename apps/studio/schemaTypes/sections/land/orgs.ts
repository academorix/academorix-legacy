/**
 * New section types of the "orgs" area (`/enterprise`, the Enterprise page) — mirrors
 * `apps/web/lib/marketing/content/schema/land/orgs.ts` field for field.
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
} from "../../helpers";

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
    obj(
      "scene",
      [
        typed("back", "productShot", { required: true }),
        typed("front", "productShot", { required: true }),
        str("backPin", { description: 'The pill on the back screen, e.g. "Organization home".' }),
        str("frontPin", { description: 'The pill on the front screen, e.g. "Command centre".' }),
      ],
      { required: true, description: "The tilted scene on wide screens." },
    ),
    obj(
      "phoneScene",
      [
        typed("back", "productShot", { required: true }),
        typed("front", "productShot", { required: true }),
      ],
      { required: true, description: "The same two screens as the phone shows them." },
    ),
    text("caption", { required: true, rows: 2 }),
    str("saysLabel", {
      required: true,
      description: "Accessible name of the band under the hero.",
    }),
    objList(
      "says",
      "entSay",
      [str("title", { required: true }), text("text", { required: true, rows: 2 })],
      { required: true, max: 3, preview: { select: { title: "title", subtitle: "text" } } },
    ),
  ],
  { requireTitle: true, description: "2026-11 design: the Enterprise page's hero." },
);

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
      ],
      { required: true, preview: { select: { title: "label", subtitle: "at" } } },
    ),
    objList(
      "steps",
      "entTimelineStep",
      [
        iconField("icon", { required: true }),
        str("label", { required: true }),
        text("note", { required: true, rows: 2 }),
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
  entTimeline,
  entLevel,
  entSecurity,
  entCases,
  entContact,
];
