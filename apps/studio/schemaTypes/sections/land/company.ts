/**
 * New section types of the "company" area (`/about`, `/contact`, `/careers`) — mirrors
 * `apps/web/lib/marketing/content/schema/land/company.ts` field for field.
 */
import { defineSection, iconField, objList, str, strList, text, typed } from "../../helpers";
import { SHIP_STATUSES } from "../../lists";

const FLAGS = ["AE", "SA"];

export const companyFacts = defineSection("companyFacts", "Company facts (strip or columns)", [
  str("layout", {
    list: ["strip", "columns"],
    radio: true,
    description:
      "Strip: the About page's ruled strip under the heading. Columns: three columns, each with an icon (the contact page).",
  }),
  objList(
    "items",
    "companyFact",
    [
      str("title", { required: true }),
      text("body", { required: true, rows: 2 }),
      strList("flags", {
        list: FLAGS,
        description: "Flags drawn beside the words; the country is always named too.",
      }),
      iconField(),
      typed("link", "linkRef"),
    ],
    { required: true, max: 4, preview: { select: { title: "title", subtitle: "body" } } },
  ),
]);

export const aboutTeam = defineSection("aboutTeam", "About: the team", [
  objList(
    "items",
    "aboutTeamMember",
    [
      str("role", { required: true }),
      str("name", {
        description:
          "Only once the person has agreed to their name being shown. Never a made-up person.",
      }),
      text("body", { required: true, rows: 2 }),
      iconField(),
    ],
    { required: true, max: 8, preview: { select: { title: "role", subtitle: "name" } } },
  ),
]);

export const careersBand = defineSection(
  "careersBand",
  "Careers band",
  [
    text("body", { required: true, rows: 2 }),
    str("status", { description: 'The chip beside the eyebrow, e.g. "No open roles right now".' }),
    iconField(),
    typed("cta", "linkRef", { required: true }),
    str("note", { description: 'One quiet line under the action ("We read every message.").' }),
    typed("secondary", "linkRef", { description: "A quiet link beside the card's action." }),
    typed("link", "linkRef", {
      description: "Shown only while careers are visible (Site settings: careers visible).",
    }),
  ],
  { requireTitle: true },
);

export const contactRoutes = defineSection("contactRoutes", "Contact routes", [
  str("label", {
    description: 'Accessible name of the cards when the section has no title ("Ways to reach us").',
  }),
  objList(
    "items",
    "contactRoute",
    [
      str("title", { required: true }),
      text("body", { required: true, rows: 2 }),
      iconField(),
      typed("action", "linkRef", {
        description: "A button at the foot of the card. Never the page's lime action.",
      }),
      objList(
        "links",
        "contactRouteLink",
        [
          str("label", { required: true }),
          str("href", { required: true }),
          str("status", {
            list: SHIP_STATUSES,
            description: "Coming: the words show with a Coming chip and no link.",
          }),
        ],
        { preview: { select: { title: "label", subtitle: "href" } } },
      ),
      str("email", {
        description: "An address at the foot, drawn as a mailto link.",
        regex: { pattern: /^[^@\s]+@[^@\s]+\.[a-z]+$/, name: "an email address" },
      }),
      text("notice", { rows: 2, description: "A warning line inside the card." }),
    ],
    { required: true, max: 8, preview: { select: { title: "title", subtitle: "body" } } },
  ),
]);

export const helpChatBand = defineSection(
  "helpChatBand",
  "Help chat band",
  [
    str("button", { required: true, description: 'The button\'s words ("Ask a question").' }),
    str("note", { description: "One quiet line beside the button." }),
    str("status", {
      list: SHIP_STATUSES,
      description: "Coming: the button is replaced by the chip (the help chat is off).",
    }),
    typed("shot", "productShot"),
  ],
  { requireTitle: true },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  companyFacts,
  aboutTeam,
  careersBand,
  contactRoutes,
  helpChatBand,
];
