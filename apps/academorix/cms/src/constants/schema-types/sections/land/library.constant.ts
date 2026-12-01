/**
 * New section types of the "library" area (`/resources`, the resource hubs, the article, playbook
 * and template pages, `/legal`) — mirrors `apps/academorix/landing/src/constants/marketing/content/schema/land/library.constant.ts`
 * field for field: `libraryLatest`, `libraryShelf`, `libraryKit` (covers, words and each
 * document's extras, read by the resource pages), `libraryHubTop`, `libraryMore`, `libraryHelp`,
 * `libraryNewsletter` and `libraryChangelogTop` (canvas v43, PAGE-TYPES section 6).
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
} from "#constants/schema-types/helpers.constant";
import { LIBRARY_COLLECTIONS } from "#constants/schema-types/lists.constant";

export const libraryLatest = defineSection(
  "libraryLatest",
  "Library: newest documents",
  [
    strList("collections", {
      required: true,
      // Not the changelog (no entry pages), case studies or webinars (withdrawn until real content
      // exists) or help (the Help Centre app): none of them has documents with a page here.
      list: LIBRARY_COLLECTIONS.filter(
        (c) => !["changelog", "caseStudies", "webinars", "help"].includes(c.value),
      ),
      description: "Which collections to take the newest documents from.",
    }),
    num("limit", {
      integer: true,
      min: 1,
      max: 6,
      description: "How many cards (3 by default, one row on a wide screen).",
    }),
    typed("link", "linkRef", { description: "A quiet link under the cards." }),
  ],
  {
    description:
      "The newest documents across some resource collections, one card each. Shows nothing while they are empty.",
  },
);

/** The types that can have an index page of their own (PAGE-TYPES section 6). */
const SHELF_COLLECTIONS = LIBRARY_COLLECTIONS.filter((c) =>
  ["blog", "guides", "templates", "changelog"].includes(c.value),
);

export const libraryShelf = defineSection(
  "libraryShelf",
  "Library: shelf on the Resources hub",
  [
    str("collection", {
      required: true,
      list: SHELF_COLLECTIONS,
      description:
        "Which type of the library. Below six published items the shelf lists every item and the type's own index address redirects here; from six on it shows the newest and links to the index.",
    }),
    num("limit", {
      integer: true,
      min: 1,
      max: 6,
      description: "With an index page of its own: how many of the newest items (3 by default).",
    }),
    str("allLabel", {
      description: "The quiet link to the type's own index page, shown only when it has one.",
    }),
    objList(
      "links",
      "libraryShelfLink",
      [str("label", { required: true }), str("href", { required: true })],
      {
        description: "Quiet links beside the heading (All templates, See the changelog, RSS).",
      },
    ),
  ],
  {
    description:
      "One type of the resource library on /resources: templates with their first page, releases with their screen. Shows nothing while the type is empty.",
  },
);

/* ---------------------------------------------------------------------------- the kit */

const ILLUSTRATION = {
  description:
    "A brand illustration's name (@academorix/brand/illustrations), e.g. academy, plan, security.",
};

const band = (name: string) =>
  obj(
    name,
    [
      str("eyebrow"),
      str("title", { required: true }),
      str("titleMark"),
      text("body", { required: true, rows: 2 }),
    ],
    { description: "The closing band's words; the actions are the Resources page's band." },
  );

const related = (name: string) =>
  obj(
    name,
    [
      str("eyebrow"),
      str("title", { required: true }),
      str("titleMark"),
      strList("items", { required: true, description: "Slugs of posts, guides or templates." }),
    ],
    { description: "Keep going: the cards under the page." },
  );

const helpLink = obj("help", [str("label", { required: true }), str("path", { required: true })], {
  description: "A Help Centre article: its path inside help.academorix.com, without the language.",
});

export const libraryKit = defineSection(
  "libraryKit",
  "Library: covers, words and extras of the resource pages",
  [
    objList(
      "covers",
      "libraryCover",
      [
        str("slug", { required: true }),
        str("tone", {
          required: true,
          list: [
            { title: "Illustration on night", value: "night" },
            { title: "Illustration on pale lime", value: "lime" },
            { title: "Picture on the tray", value: "tray" },
          ],
        }),
        str("art", ILLUSTRATION),
        typed("shot", "productShot"),
        str("label", { required: true }),
        str("category"),
        strList("tags"),
        str("coverTitle"),
        str("coverMark"),
      ],
      { required: true },
    ),
    obj("words", [
      str("resources", { required: true }),
      str("articles", { required: true }),
      str("playbooks", { required: true }),
      str("templates", { required: true }),
      str("whatsNew", { required: true }),
      str("article", { required: true }),
      str("playbook", { required: true }),
      str("template", { required: true }),
      str("tasks", { required: true, description: "{count}" }),
      str("steps", { required: true, description: "{count}" }),
      str("pages", { required: true, description: "{count}" }),
      str("onePage", { required: true }),
      strList("formats", { required: true }),
      typed("allResources", "linkRef", { required: true }),
      str("breadcrumb", { required: true }),
    ]),
    obj("article", [
      str("contents", { required: true }),
      str("contentsNow", {
        required: true,
        description: "{n}, {total} and {title} of the section being read (phones).",
      }),
      str("progress", { required: true, description: "{percent} and {minutes}" }),
      str("readingProgress", { required: true }),
      str("share", { required: true }),
      str("shareLabel", { required: true }),
      str("copyLink", { required: true }),
      str("copied", { required: true }),
      str("whatsapp", { required: true }),
      str("x", { required: true }),
      str("linkedin", { required: true }),
      str("email", { required: true }),
      str("filedUnder", { required: true }),
      str("team", { required: true }),
      text("authorBio", { required: true, rows: 3 }),
      str("useful", { required: true }),
      str("usefulBody", { required: true }),
      str("yes", { required: true }),
      str("no", { required: true }),
      str("thanks", { required: true }),
      str("step", { required: true, description: "{n}" }),
      str("checklist", { required: true }),
      str("useTemplate", { required: true }),
      str("preview", { required: true }),
    ]),
    objList("articles", "libraryArticleExtra", [
      str("slug", { required: true }),
      bool("steps", {
        description: "Number the article's sections (Step 1) above their headings.",
      }),
      objList("inserts", "libraryArticleInsert", [
        str("kind", {
          required: true,
          list: [
            { title: "Screen", value: "shot" },
            { title: "Quote", value: "quote" },
            { title: "Checklist", value: "checklist" },
            { title: "Template card", value: "template" },
          ],
        }),
        num("after", {
          integer: true,
          min: 0,
          description: "After which section (0 = the intro).",
        }),
        typed("shot", "productShot"),
        str("captionTitle"),
        text("text", { rows: 2 }),
        str("by"),
        str("title"),
        strList("items"),
        str("template", { description: "A template's slug." }),
        text("body", { rows: 2 }),
      ]),
      related("related"),
      band("band"),
    ]),
    obj("playbook", [
      str("progress", { required: true }),
      str("stepsDone", { required: true, description: "{done} and {total}" }),
      str("tasksDone", { required: true, description: "{done} and {total}" }),
      str("saved", { required: true }),
      str("reset", { required: true }),
      str("start", { required: true, description: "{step}" }),
      str("continue", { required: true, description: "{step}" }),
      str("print", { required: true }),
      str("printPlaybook", { required: true }),
      str("done", { required: true }),
      str("inProgress", { required: true, description: "{done} and {total}" }),
      str("todo", { required: true }),
      str("doThis", { required: true }),
      str("templateForStep", { required: true }),
      str("getIt", { required: true }),
      text("ticksNote", { required: true, rows: 2 }),
      str("stepTasks", { required: true, description: "{step}" }),
      str("stepsLabel", { required: true }),
      obj("facts", [
        str("time", { required: true }),
        str("tasks", { required: true }),
        str("tasksValue", { required: true, description: "{tasks} and {steps}" }),
        str("templates", { required: true }),
        str("by", { required: true }),
        str("updated", { required: true }),
      ]),
      str("stepN", { required: true, description: "{n}" }),
    ]),
    objList("playbooks", "libraryPlaybookExtra", [
      str("slug", { required: true }),
      str("time"),
      objList("steps", "libraryPlaybookStep", [
        typed("shot", "productShot"),
        typed("lift", "productShot"),
        str("template", { description: "A template's slug offered at this step." }),
        helpLink,
      ]),
      related("related"),
      band("band"),
    ]),
    obj("template", [
      str("previewEyebrow", { required: true }),
      str("previewTitle", { required: true }),
      str("previewMark"),
      str("previewBody", { required: true }),
      str("print", { required: true }),
      str("insideEyebrow", { required: true }),
      str("insideTitle", { required: true }),
      str("howEyebrow", { required: true }),
      str("useEyebrow", { required: true }),
      str("moreEyebrow", { required: true }),
      str("moreTitle", { required: true }),
      str("moreMark"),
      typed("allTemplates", "linkRef", { required: true }),
      str("free", { required: true }),
      str("pageCaption", { required: true, description: "{n} and {title}" }),
      str("updated", { required: true, description: "{date}" }),
      str("pagesPaper", { required: true, description: "{pages} and {paper}" }),
      str("downloadFor", { required: true, description: "{format}" }),
      obj(
        "files",
        [
          str("label", { required: true, description: "The accessible name of the buttons." }),
          str("word", { required: true, description: '"Download for Word".' }),
          str("googleDocs", { required: true }),
          str("pdf", { required: true }),
          str("meta", { required: true, description: "{ext} and {size}" }),
          str("kb", { required: true, description: "{n}" }),
          str("mb", { required: true, description: "{n}" }),
          str("googleDocsMeta", { required: true }),
        ],
        { description: "The buttons for a template's files, one per format." },
      ),
    ]),
    objList("templates", "libraryTemplateExtra", [
      str("slug", { required: true }),
      num("pages", { integer: true, min: 1, required: true }),
      str("paper"),
      str("time"),
      typed("fan", "productShot"),
      typed("thumb", "productShot", {
        description: "Small: the template offered at a playbook's step.",
      }),
      typed("card", "productShot", { description: "The template card inside an article." }),
      objList("pageShots", "libraryTemplatePage", [
        str("title", { required: true }),
        typed("shot", "productShot", { required: true }),
      ]),
      obj("inside", [
        str("title", { required: true }),
        str("titleMark"),
        objList("items", "libraryTemplatePart", [
          iconField(),
          str("title", { required: true }),
          text("body", { required: true, rows: 2 }),
        ]),
      ]),
      obj("how", [
        str("title", { required: true }),
        str("titleMark"),
        objList("steps", "libraryTemplateHow", [
          str("title", { required: true }),
          text("body", { required: true, rows: 2 }),
        ]),
        typed("link", "linkRef"),
      ]),
      obj("use", [
        str("title", { required: true }),
        str("titleMark"),
        text("body", { required: true, rows: 3 }),
        strList("checks"),
        typed("link", "linkRef", { required: true }),
        typed("shot", "productShot", { required: true }),
      ]),
      band("band"),
    ]),
    obj("changelog", [
      str("latest", { required: true }),
      str("read", { required: true }),
      str("all", { required: true }),
      str("filters", { required: true }),
      typed("rss", "linkRef", { required: true }),
    ]),
    objList("releases", "libraryReleaseExtra", [
      str("slug", { required: true }),
      str("area"),
      typed("shot", "productShot"),
      str("art", ILLUSTRATION),
    ]),
  ],
  {
    description:
      "Draws nothing: what the article, playbook, template and changelog pages draw around the library's documents, by slug.",
  },
);

export const libraryHubTop = defineSection(
  "libraryHubTop",
  "Library: top of the Resources hub",
  [
    text("body", { required: true, rows: 2 }),
    str("search", { required: true }),
    str("searchEmpty", { required: true, description: "Under the empty search's title." }),
    str("emptyTitle", { required: true, description: "{query}" }),
    str("clear", { required: true }),
    str("suggestMeta", { required: true, description: "{kind} and {detail}" }),
    str("filters", { required: true }),
    str("all", { required: true }),
    obj("featured", [
      str("slug", { required: true, description: "A guide's slug." }),
      str("pill", { required: true }),
      str("cta", { required: true }),
      str("note", { required: true }),
    ]),
    strList("side", { required: true, max: 2, description: "Two article slugs." }),
  ],
  {
    requireTitle: true,
    description: "The masthead (search, filters) over the featured playbook and two articles.",
  },
);

export const libraryMore = defineSection(
  "libraryMore",
  "Library: more to read",
  [typed("link", "linkRef")],
  { description: "Every article and playbook the top of the hub does not show." },
);

export const libraryHelp = defineSection(
  "libraryHelp",
  "Library: Help Centre band",
  [
    text("body", { required: true, rows: 2 }),
    str("search", { required: true }),
    str("listTitle", { required: true }),
    str("listLabel", { required: true }),
    objList("items", "libraryHelpItem", [
      str("title", { required: true }),
      str("area", { required: true }),
      str("path", { required: true, description: "Path inside the Help Centre." }),
    ]),
    objList("languages", "libraryHelpLanguage", [
      str("label", { required: true }),
      str("locale", {
        required: true,
        list: [
          { title: "English", value: "en" },
          { title: "Arabic", value: "ar" },
          { title: "Russian", value: "ru" },
        ],
      }),
    ]),
  ],
  {
    description:
      "The Help Centre (help.academorix.com): search, languages, articles to start with.",
  },
);

const subscribeWords = [
  str("label", { required: true }),
  str("placeholder", { required: true }),
  str("submit", { required: true }),
  str("fine", { required: true }),
  str("done", { required: true, description: "The sent line's body." }),
  str("invalid", { required: true }),
  obj(
    "states",
    [
      str("sending", { required: true, description: "For assistive technology." }),
      str("sentTitle", { required: true }),
      str("alreadyTitle", { required: true }),
      str("alreadyBody", { required: true, description: "{email}" }),
      str("error", { required: true }),
      str("retry", { required: true }),
    ],
    { description: "Sent, already on the list, error." },
  ),
];

export const libraryNewsletter = defineSection(
  "libraryNewsletter",
  "Library: the academy letter",
  [text("body", { required: true, rows: 2 }), ...subscribeWords],
  { description: "One email a month: the sign-up beside the illustration." },
);

export const libraryChangelogTop = defineSection(
  "libraryChangelogTop",
  "Library: top of the changelog",
  [text("body", { required: true, rows: 2 }), obj("subscribe", subscribeWords)],
  {
    requireTitle: true,
    description: "The h1, each release by email or RSS, and the latest release with its screen.",
  },
);

export const SECTIONS: ReturnType<typeof defineSection>[] = [
  libraryLatest,
  libraryShelf,
  libraryKit,
  libraryHubTop,
  libraryMore,
  libraryHelp,
  libraryNewsletter,
  libraryChangelogTop,
];
