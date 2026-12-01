/**
 * New section types of the "company" area (`/about`, `/contact`, `/careers`, `/press`) — mirrors
 * `apps/web/lib/marketing/content/schema/land/company.ts` field for field.
 */
import {
  bool,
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
import {
  COMPANY_ICON_KEYS,
  CONTACT_AUDIENCE_IDS,
  PRESS_COLOURS,
  PRESS_MARKS,
  PRESS_PATTERNS,
  PRESS_TYPE_FACES,
} from "../../../../web/lib/marketing/content/schema/land/company";
import { ICONS, SHIP_STATUSES } from "../../lists";
import { playerCardFields, playerCardLabelFields } from "./home";

const FLAGS = ["AE", "SA", "QA"];

/** The shared icons plus the few the company boards draw that the shared set lacks. */
const companyIcon = () => str("icon", { list: [...ICONS, ...COMPANY_ICON_KEYS] });

/** The press kit's ZIPs (`apps/web/lib/marketing/press-files.ts`): their size fills `{mb}`. */
const PRESS_FILE_KEYS = ["full", "logos", "pictures"];
const pressFile = (description: string, name = "file") =>
  str(name, { list: PRESS_FILE_KEYS, description });

const linkFields = [str("label", { required: true }), str("href", { required: true })];

/** The contact form's words (`ContactFormCopy`). */
const contactFormFields = () => [
  str("title", { required: true }),
  str("reply", { required: true }),
  str("name", { required: true }),
  str("namePlaceholder"),
  str("email", { required: true }),
  str("emailPlaceholder"),
  str("topic", { required: true }),
  objList(
    "topics",
    "contactTopic",
    [
      str("id", { required: true, description: "The value the form endpoint accepts." }),
      str("label", { required: true }),
    ],
    { preview: { select: { title: "label", subtitle: "id" } } },
  ),
  str("message", { required: true }),
  text("messagePlaceholder", { rows: 2 }),
  str("submit", { required: true }),
  str("alternative", { required: true, description: "{email} becomes the mail link." }),
  str("alternativeEmail", { required: true }),
  str("successTitle", { required: true, description: "{name}: the sender's name." }),
  text("successBody", { required: true, rows: 2, description: "{email}: the sender." }),
  obj("errors", [
    str("topic", { required: true }),
    str("message", { required: true }),
    str("email", { description: "The address note; the site's common one when empty." }),
  ]),
  obj(
    "states",
    [
      str("reference", { required: true, description: "{ref}: the request's reference." }),
      typed("next", "linkRef", { required: true }),
      str("errorTitle", { required: true }),
      text("errorBody", { required: true, rows: 2 }),
      str("retry", { required: true }),
      str("stuck", { required: true, description: "{email} becomes the mail link." }),
      str("limitTitle", { required: true }),
      text("limitBody", { required: true, rows: 2 }),
      str("retryIn", { required: true, description: "{time}: the wait left, m:ss." }),
      str("sending", { required: true, description: "For assistive technology." }),
    ],
    { description: "The form's states: sent, server error, too many tries." },
  ),
  str("presetNote", {
    description: "Under the topic chips while the topic came from the picker above.",
  }),
  text("childNote", {
    rows: 2,
    description:
      'Above the fields while "Worried about a child" is chosen. Safeguarding wording: the owner approves a change.',
  }),
];

export const companyHero = defineSection(
  "companyHero",
  "Company hero (words beside the page's card)",
  [
    text("body", { required: true, rows: 3 }),
    objList(
      "actions",
      "companyHeroAction",
      [
        ...linkFields,
        str("variant", {
          list: ["primary", "secondary", "tertiary", "link"],
          description: "Primary is the lime action (one per page). Link: the quiet arrow link.",
        }),
        companyIcon(),
        bool("download", { description: "On for a file to save." }),
      ],
      { max: 3, preview: { select: { title: "label", subtitle: "href" } } },
    ),
    str("note", {
      description: "A fine line under the actions. {mb}, {files}, {date}: read from noteFile.",
    }),
    pressFile("Press: the ZIP the note's {mb} and {files} describe.", "noteFile"),
    str("bottom", {
      list: ["tight", "short"],
      description: "Bottom padding as the board draws it (tight: Contact; short: 48 px).",
    }),
    obj(
      "mission",
      [
        str("label", { required: true, description: "What the card shows, read out." }),
        str("eyebrow", { required: true }),
        text("quote", { required: true, rows: 2 }),
        objList(
          "people",
          "companyHeroPerson",
          [
            str("role", { required: true }),
            companyIcon(),
            str("photo", {
              description:
                "Library id of a real official portrait, only once the person agreed. Never a sample academy's person.",
            }),
          ],
          {
            max: 6,
            description: "Not drawn when the chapter index is set.",
            preview: { select: { title: "role", subtitle: "photo" } },
          },
        ),
        objList(
          "index",
          "companyHeroIndexItem",
          [
            str("label", { required: true }),
            str("href", { required: true, description: 'An anchor on the page ("#families").' }),
            companyIcon(),
          ],
          {
            max: 8,
            description:
              "The page's chapters as numbered links, drawn instead of the team (About story).",
            preview: { select: { title: "label", subtitle: "href" } },
          },
        ),
        strList("tags"),
      ],
      { description: "About: the mission, and the chapter index or the team by role." },
    ),
    obj(
      "values",
      [
        str("label", { required: true }),
        str("eyebrow", { required: true }),
        objList(
          "items",
          "companyHeroValue",
          [str("title", { required: true }), text("body", { rows: 2 }), companyIcon()],
          { max: 6, preview: { select: { title: "title", subtitle: "body" } } },
        ),
      ],
      { description: "Careers: what we value." },
    ),
    obj(
      "kit",
      [
        str("label", { required: true, description: "What the stage shows, read out." }),
        objList(
          "grounds",
          "companyHeroKitGround",
          [
            str("ground", {
              required: true,
              list: ["light", "dark"],
              radio: true,
              description: "LOGO.md: paper and night.",
            }),
            str("caption", { required: true, description: '"Paper", "Night".' }),
          ],
          { required: true, max: 2, preview: { select: { title: "caption", subtitle: "ground" } } },
        ),
      ],
      { description: "Press: the wordmark on its two grounds, on the slash field." },
    ),
  ],
  { requireTitle: true },
);

export const companyFacts = defineSection(
  "companyFacts",
  "Company facts (strip, columns, grid or place)",
  [
    str("layout", {
      list: ["strip", "columns", "grid", "place", "flight"],
      radio: true,
      description:
        "Strip: the About page's ruled strip under the heading. Columns: three columns, each with an icon. Grid: cards with the title in display type (a number in it rolls once). Place: the drawn plate of where we are beside the facts (the contact page). Flight: the night-flight map from the visitor's time zone to our office in Dubai, its instruments and the facts under it (the contact page, ACA-2941).",
    }),
    obj(
      "flight",
      [
        str("screenLabel", { required: true, description: "The screen's name, read out." }),
        text("mapHome", {
          required: true,
          rows: 2,
          description: "The map, read out, with no route.",
        }),
        text("mapRoute", {
          required: true,
          rows: 2,
          description: "The map, read out, with a route: keep {origin} and {distance}.",
        }),
        str("dubai", { required: true }),
        str("office", { required: true, description: '"Our office".' }),
        str("doha", { required: true }),
        str("stored", { required: true, description: '"Academy data stored".' }),
        str("yourZone", { required: true, description: '"Your time zone".' }),
        str("gulfTime", { required: true, description: '"Gulf time, GMT+4".' }),
        str("working", { required: true }),
        str("weekend", { required: true }),
        str("destination", { required: true }),
        str("destinationValue", { required: true }),
        str("timeIn", { required: true }),
        str("zone", { required: true, description: '"GMT+4".' }),
        str("yourTime", { required: true }),
        str("ahead", { required: true }),
        str("behind", { required: true }),
        str("same", { required: true }),
        str("hours", { required: true, description: 'Keep {n}: "{n} h".' }),
        str("distance", { required: true }),
        str("km", { required: true, description: 'Keep {n}: "{n} km".' }),
        str("reply", { required: true }),
        str("replyValue", { required: true }),
        obj(
          "week",
          [
            str("label", { required: true, description: "The week in words, read out." }),
            objList(
              "days",
              "companyFlightWeekDay",
              [str("name", { required: true }), bool("on", { description: "A working day." })],
              { max: 7, preview: { select: { title: "name" } } },
            ),
          ],
          { required: true, description: "Our working week, Monday first." },
        ),
        text("privacy", { required: true, rows: 2 }),
        typed("write", "linkRef", { required: true }),
      ],
      { description: "Layout flight: the night-flight map's words; the map is drawn by code." },
    ),
    obj(
      "place",
      [
        str("title", { required: true }),
        text("body", { rows: 2 }),
        str("zone", { description: 'The time zone in the plate\'s corner ("GMT+4").' }),
      ],
      { description: "Layout place: the plate's caption, the place in words." },
    ),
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
        companyIcon(),
        typed("link", "linkRef"),
        obj(
          "week",
          [
            str("label", { required: true, description: "The week in words, read out." }),
            objList(
              "days",
              "companyWeekDay",
              [str("name", { required: true }), bool("on", { description: "A working day." })],
              { max: 7, preview: { select: { title: "name" } } },
            ),
          ],
          { description: "Layout place: the working week drawn as seven days." },
        ),
        text("note", {
          rows: 2,
          description: "Layout flight: a quieter line under the body (the local options).",
        }),
      ],
      { required: true, max: 6, preview: { select: { title: "title", subtitle: "body" } } },
    ),
  ],
);

/* ------------------------------------------------------------------ the About story (ACA-2336) */

const STATUS_KINDS = ["ok", "new", "warn", "neutral"];

/** A sample screen's status chip: an icon and a word, never colour alone. */
const statusField = (name: string, o: { required?: boolean } = {}) =>
  obj(
    name,
    [
      str("kind", { required: true, list: STATUS_KINDS }),
      str("label", { required: true }),
      str("icon", { list: ICONS, description: "Default by kind: check, clock, bell, lock." }),
    ],
    { required: o.required },
  );

const rowFields = () => [str("title", { required: true }), str("detail"), statusField("status")];

export const aboutProblem = defineSection("aboutProblem", "About: the problem (prologue)", [
  obj(
    "before",
    [
      str("label", { required: true }),
      objList(
        "fragments",
        "aboutFragment",
        [
          str("source", { required: true, description: 'Where the line lives ("Group chat").' }),
          str("line", { required: true }),
          str("warning", { description: 'A short warning chip ("No receipt").' }),
        ],
        { required: true, max: 6, preview: { select: { title: "line", subtitle: "source" } } },
      ),
    ],
    { required: true, title: "Before: the patchwork" },
  ),
  obj(
    "after",
    [
      str("label", { required: true }),
      str("title", { required: true }),
      objList("rows", "aboutRow", rowFields(), {
        required: true,
        max: 5,
        preview: { select: { title: "title", subtitle: "detail" } },
      }),
    ],
    { required: true, title: "After: one place" },
  ),
  str("caption", { required: true, description: '"Sample academy and data."' }),
]);

export const aboutChapters = defineSection("aboutChapters", "About: the chapters", [
  str("railLabel", { required: true, description: 'The chapter rail\'s name ("Chapters").' }),
  str("painLabel", { required: true }),
  str("builtLabel", { required: true }),
  objList(
    "items",
    "aboutChapter",
    [
      str("anchor", { required: true, description: 'The chapter\'s anchor ("families").' }),
      companyIcon(),
      str("segment", { required: true }),
      text("pain", { required: true, rows: 2, description: "The chapter's heading." }),
      text("painBody", { required: true, rows: 2 }),
      strList("built", {
        required: true,
        max: 4,
        description: "Only claims the site already makes on the role, safety and home pages.",
      }),
      typed("link", "linkRef"),
      obj(
        "proof",
        [
          str("kind", {
            required: true,
            list: ["pickup", "register", "schedule", "invoices", "playerCard", "concern"],
          }),
          text("alt", { required: true, rows: 3, description: "The whole screen in words." }),
          str("caption", { required: true, description: "Says it is a sample." }),
          str("bar"),
          str("title"),
          str("meta"),
          objList("rows", "aboutProofRow", rowFields(), {
            max: 5,
            preview: { select: { title: "title", subtitle: "detail" } },
          }),
          str("note"),
          obj("notice", [str("title", { required: true }), str("detail", { required: true })]),
          obj("code", [
            str("title", { required: true }),
            str("value", { required: true, description: "One character per cell." }),
            str("label", { required: true, description: "The code read out." }),
            statusField("status", { required: true }),
            str("expires", { required: true }),
          ]),
          obj(
            "money",
            [
              str("currency", { required: true }),
              num("overdue", { required: true, integer: true }),
              num("item", { required: true, integer: true }),
            ],
            { description: "Integer minor units: {amount} in line and invoice." },
          ),
          str("line"),
          str("action"),
          str("invoice"),
          objList(
            "states",
            "aboutProofState",
            [
              str("kind", { required: true, list: STATUS_KINDS }),
              str("label", { required: true }),
              str("icon", { list: ICONS }),
            ],
            { max: 4, description: "Played once, in order; rests on the last." },
          ),
          obj("card", playerCardFields(), {
            description: "The player card (its labels come from the sport registry).",
          }),
          obj("cardLabels", playerCardLabelFields()),
        ],
        { required: true },
      ),
    ],
    { required: true, max: 8, preview: { select: { title: "segment", subtitle: "pain" } } },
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
      companyIcon(),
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
      companyIcon(),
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

export const contactHero = defineSection(
  "contactHero",
  "Contact hero (the words, the safeguarding strip and the audience picker)",
  [
    text("body", { required: true, rows: 2 }),
    str("reply", { required: true, description: "The reply promise, drawn as a chip." }),
    obj(
      "notice",
      [
        text("text", { required: true, rows: 2 }),
        typed("link", "linkRef", { description: "Where concerns are explained." }),
      ],
      { description: "The safeguarding strip: always shown, never animated." },
    ),
    obj("picker", [
      str("label", { required: true, description: 'The group\'s visible label ("I am…").' }),
      str("hint", { description: 'Beside the label ("Choose one").' }),
      text("foot", { rows: 2, description: "Under the options." }),
      objList(
        "audiences",
        "contactAudience",
        [
          str("id", {
            required: true,
            list: [...CONTACT_AUDIENCE_IDS],
            description: "Also the URL hash (#owner …).",
          }),
          str("label", { required: true }),
          companyIcon(),
          str("route", { required: true, description: "The id of a route of the contact desk." }),
          text("lead", { rows: 2, description: "One line for this audience above the route." }),
          strList("also", { description: "Ids of other desk routes shown under it." }),
          str("topic", {
            description: "The form topic id this choice fills; none for a child at risk.",
          }),
          str("tone", { list: ["warning"], description: "Warning: the safeguarding choice." }),
        ],
        { required: true, max: 6, preview: { select: { title: "label", subtitle: "id" } } },
      ),
    ]),
  ],
  { requireTitle: true },
);

export const contactDesk = defineSection(
  "contactDesk",
  "Contact desk (the route that fits, the form, the always-on band)",
  [
    str("label", { required: true, description: "Accessible name of the desk." }),
    str("yourRoute", { required: true }),
    str("everyRoute", { required: true }),
    text("everyHint", { required: true, rows: 2 }),
    str("pinnedHint", { required: true }),
    objList(
      "routes",
      "contactDeskRoute",
      [
        str("id", { required: true, description: "What an audience names it by (sales …)." }),
        str("title", { required: true }),
        text("body", { required: true, rows: 2 }),
        companyIcon(),
        typed("action", "linkRef", { description: "A secondary button. Never the lime action." }),
        objList(
          "links",
          "contactDeskRouteLink",
          [
            str("label", { required: true }),
            str("href", { required: true }),
            str("status", { list: SHIP_STATUSES }),
          ],
          { preview: { select: { title: "label", subtitle: "href" } } },
        ),
        str("email", {
          regex: { pattern: /^[^@\s]+@[^@\s]+\.[a-z]+$/, name: "an email address" },
        }),
        text("notice", { rows: 2, description: "A warning, drawn large with its icon." }),
        bool("pinned", {
          description: "Always on: in the band under the desk, whatever the visitor chose.",
        }),
      ],
      { required: true, max: 8, preview: { select: { title: "title", subtitle: "id" } } },
    ),
    obj("form", contactFormFields(), { description: "Write to us." }),
    obj(
      "always",
      [
        str("anchor"),
        str("eyebrow"),
        str("title", { required: true }),
        str("titleMark"),
        str("copy", { required: true }),
        str("copied", { required: true }),
      ],
      { description: "The band of the pinned routes." },
    ),
  ],
);

export const helpChatBand = defineSection(
  "helpChatBand",
  "Help chat band",
  [
    str("button", { required: true, description: 'The button\'s words ("Ask a question").' }),
    str("href", {
      description: "Where the button goes while the help chat is not on (the help centre).",
    }),
    str("note", { description: "One quiet line beside the button." }),
    str("status", {
      list: SHIP_STATUSES,
      description: "Coming: the button is replaced by the chip.",
    }),
    typed("shot", "productShot"),
  ],
  { requireTitle: true },
);

const linkRef = (name: string, description?: string, required = false) =>
  typed(name, "linkRef", { description, required });

export const careersRoles = defineSection("careersRoles", "Careers: open roles", [
  str("allTeams", { required: true, description: 'The filter\'s first option ("All teams").' }),
  str("filterLabel", {
    required: true,
    description: 'Accessible name of the team filter ("Show roles for").',
  }),
  str("salaryPattern", {
    required: true,
    description: 'How a salary range reads, with {min} and {max} ("{min} to {max} a month").',
  }),
  objList(
    "roles",
    "careersRole",
    [
      str("title", { required: true }),
      str("team", { required: true, description: "The team as the filter names it." }),
      text("body", { required: true, rows: 2 }),
      str("location", { required: true }),
      str("hours", { required: true, description: '"Full time".' }),
      obj("salary", [
        str("currency", { required: true, description: "ISO code, e.g. AED." }),
        num("min", { required: true, integer: true, min: 0, description: "Minor units a month." }),
        num("max", { required: true, integer: true, min: 0, description: "Minor units a month." }),
      ]),
      str("href", { required: true, description: "The role's page." }),
    ],
    { preview: { select: { title: "title", subtitle: "team" } } },
  ),
  text("note", { rows: 2, description: "One quiet line under the roles." }),
  obj(
    "empty",
    [
      str("title", { required: true }),
      text("body", { required: true, rows: 3 }),
      iconField(),
      linkRef("primary", "The card's button.", true),
      linkRef("secondary", "A quiet link beside the button."),
      str("note"),
    ],
    { required: true, description: "Shown while no role is open." },
  ),
]);

export const careersHiring = defineSection("careersHiring", "Careers: how we hire", [
  objList("items", "careersHiringStep", [str("title", { required: true }), text("body")], {
    required: true,
    max: 6,
    preview: { select: { title: "title", subtitle: "body" } },
  }),
]);

export const pressDownloads = defineSection("pressDownloads", "Press kit: downloads", [
  objList(
    "items",
    "pressDownload",
    [
      str("title", { required: true }),
      text("body", { required: true, rows: 2 }),
      companyIcon(),
      str("format", {
        required: true,
        description: 'Kind and size: "ZIP · {mb} MB" ({mb} read from the file), "Page".',
      }),
      pressFile("The ZIP whose size and file count fill {mb} and {files}."),
      str("href", { required: true, description: "The file, a page or #brand-guide." }),
      str("linkLabel", { description: '"Download", "Open the page".' }),
      bool("download", { description: "On for a file to save (adds the new-tab mark)." }),
    ],
    { required: true, max: 6, preview: { select: { title: "title", subtitle: "format" } } },
  ),
]);

const logoFile = objList(
  "files",
  "pressLogoFile",
  [
    str("label", { required: true, description: '"English, SVG".' }),
    str("href", { required: true, description: "A file under /press/logos." }),
  ],
  { preview: { select: { title: "label", subtitle: "href" } } },
);

export const pressLogos = defineSection("pressLogos", "Press kit: the logo", [
  obj("grounds", [str("light", { required: true }), str("dark", { required: true })], {
    required: true,
    description: 'The two grounds\' names under each mark ("Paper", "Night").',
  }),
  objList(
    "marks",
    "pressLogoMark",
    [
      str("mark", {
        required: true,
        list: [...PRESS_MARKS],
        description: "The wordmark, the Arabic wordmark or the symbol, drawn on paper and night.",
      }),
      str("label", { required: true }),
      { ...logoFile, description: "The mark's files (shipped under /press/logos)." },
    ],
    { required: true, max: 3, preview: { select: { title: "label", subtitle: "mark" } } },
  ),
  obj(
    "clearSpace",
    [
      str("title", { required: true }),
      text("body", { required: true, rows: 2 }),
      str("slash", { required: true, description: 'The wordmark\'s unit ("1 slash").' }),
      str("x", { required: true, description: 'The symbol\'s unit ("x").' }),
    ],
    { required: true },
  ),
  obj(
    "minSize",
    [
      str("title", { required: true }),
      text("body", { required: true, rows: 2 }),
      str("value", { required: true, description: "{px} and {mm} come from LOGO.md." }),
    ],
    { required: true },
  ),
  obj("dos", [str("title", { required: true }), strList("items", { required: true })], {
    required: true,
  }),
  obj("donts", [str("title", { required: true }), strList("items", { required: true })], {
    required: true,
  }),
]);

export const pressPictures = defineSection("pressPictures", "Press kit: product pictures", [
  typedList("items", "productShot", { required: true, max: 9 }),
]);

export const pressFacts = defineSection("pressFacts", "Press kit: facts and boilerplate", [
  objList(
    "facts",
    "pressFact",
    [
      str("label", { required: true }),
      str("value", { required: true }),
      str("flag", { list: FLAGS, description: "A flag before the value (a country)." }),
    ],
    { required: true, max: 10, preview: { select: { title: "label", subtitle: "value" } } },
  ),
  obj(
    "boilerplate",
    [
      str("heading", {
        required: true,
        description: "{count} is the paragraph's word count, counted on the page.",
      }),
      text("text", { required: true, rows: 5 }),
      str("copy", { required: true, description: 'The button ("Copy text").' }),
      str("copied", { required: true, description: 'After copying ("Copied").' }),
    ],
    { required: true },
  ),
  obj(
    "contact",
    [
      str("heading", { required: true }),
      text("body", { required: true, rows: 2 }),
      str("email", {
        required: true,
        regex: { pattern: /^[^@\s]+@[^@\s]+\.[a-z]+$/, name: "an email address" },
      }),
    ],
    { required: true },
  ),
]);

const pressAnchors = (name: string, description: string) =>
  objList(
    name,
    "pressAnchor",
    [str("label", { required: true }), str("href", { required: true })],
    {
      required: true,
      max: 12,
      description,
      preview: { select: { title: "label", subtitle: "href" } },
    },
  );

const pressColour = (name: string, description?: string) =>
  str(name, { required: true, list: [...PRESS_COLOURS], description });

export const pressGuide = defineSection("pressGuide", "Press kit: the brand guide (head)", [
  str("jumpLabel", { required: true, description: 'The jump bar\'s label ("On this page").' }),
  pressAnchors("jump", "Every part of the page, in order (#anchor)."),
  pressAnchors("parts", "The guide's own parts, numbered on the page."),
]);

export const pressColours = defineSection("pressColours", "Press kit: colours", [
  objList(
    "swatches",
    "pressSwatch",
    [
      pressColour("colour", "Values are read from tokens.css."),
      str("name", { required: true }),
      str("role", { required: true }),
    ],
    { required: true, max: 9, preview: { select: { title: "name", subtitle: "colour" } } },
  ),
  str("scaleLabel", { required: true, description: "The scale's accessible name." }),
  objList("scale", "pressScaleStep", [pressColour("colour"), str("label", { required: true })], {
    required: true,
    max: 7,
    preview: { select: { title: "label", subtitle: "colour" } },
  }),
  objList(
    "pairs",
    "pressContrastPair",
    [
      pressColour("fg", "The text."),
      pressColour("bg", "The ground."),
      str("label", { required: true }),
    ],
    { required: true, max: 6, preview: { select: { title: "label" } } },
  ),
  str("pass", { required: true, description: 'After a ratio that meets AA ("text").' }),
  str("fail", { required: true, description: 'After a ratio under AA ("never text").' }),
  str("copy", { required: true, description: '"Copy HEX".' }),
  str("copied", { required: true, description: '"Copied".' }),
]);

export const pressType = defineSection("pressType", "Press kit: type", [
  objList(
    "rows",
    "pressTypeRow",
    [
      str("face", {
        required: true,
        list: [...PRESS_TYPE_FACES],
        description: "Families, weights and licence come from the brand files.",
      }),
      str("role", { required: true }),
      text("sample", { required: true, rows: 2, description: "**word** is set bold." }),
      text("sampleBody", { rows: 2, description: "A second line at reading size." }),
    ],
    { required: true, max: 6, preview: { select: { title: "role", subtitle: "face" } } },
  ),
  str("linkLabel", { required: true, description: '"Get it from Google Fonts".' }),
]);

export const pressSlash = defineSection("pressSlash", "Press kit: the slash", [
  str("label", { required: true, description: "The stage's accessible name." }),
  objList(
    "patterns",
    "pressPatternTile",
    [
      str("pattern", { required: true, list: [...PRESS_PATTERNS] }),
      str("title", { required: true }),
      str("body", { required: true }),
    ],
    { required: true, max: 4, preview: { select: { title: "title", subtitle: "pattern" } } },
  ),
]);

export const pressDrawings = defineSection("pressDrawings", "Press kit: drawings", [
  objList(
    "drawings",
    "pressDrawing",
    [
      str("name", { required: true, description: "A drawing of @academorix/brand/illustrations." }),
      str("label", { required: true }),
    ],
    { required: true, max: 12, preview: { select: { title: "label", subtitle: "name" } } },
  ),
  obj(
    "pictograms",
    [
      str("title", { required: true }),
      objList(
        "items",
        "pressPictogram",
        [
          str("name", {
            required: true,
            description: "A pictogram of @academorix/brand/pictograms.",
          }),
          str("label", { required: true }),
        ],
        { required: true, max: 16, preview: { select: { title: "label", subtitle: "name" } } },
      ),
    ],
    { required: true },
  ),
  obj("aiMark", [str("title", { required: true }), text("body", { required: true, rows: 2 })], {
    required: true,
  }),
]);

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  aboutProblem,
  aboutChapters,
  companyHero,
  companyFacts,
  aboutTeam,
  careersBand,
  contactRoutes,
  contactHero,
  contactDesk,
  helpChatBand,
  careersRoles,
  careersHiring,
  pressDownloads,
  pressLogos,
  pressPictures,
  pressFacts,
  pressGuide,
  pressColours,
  pressType,
  pressSlash,
  pressDrawings,
];
