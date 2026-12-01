/**
 * New section types of the "founding" area (`/founding`) — mirrors
 * `apps/academorix/landing/src/constants/marketing/content/schema/land/founding.constant.ts` field for field.
 *
 * Numbers are never typed: words carry `{tokens}` the site fills from the founding offer's Ops
 * settings and the price book (`{plan}`, `{list}`, `{months}` free months, `{places}`,
 * `{noticeDays}`, `{trialDays}`, `{freeMonths}` months free on yearly billing, `{left}`,
 * `{athletes}`, `{branches}`, `{staff}`, `{credits}`, `{storage}`). `{left}` (places left) shows
 * only when the server returns it. The offer is free for its months, then the list price; there is
 * no founding price and no closing date (ACA-2135).
 */
import {
  bool,
  defineSection,
  iconField,
  obj,
  objList,
  str,
  strList,
  text,
  typed,
  typedList,
  PRICE_TOKEN_NOTE,
} from "#constants/schema-types/helpers.constant";

const TOKENS =
  "Numbers are tokens the site fills from the offer's settings: {plan}, {list}, {months}, {places}, {noticeDays}, {trialDays}, {freeMonths}, {left}.";

const term = (member: string, withBody: boolean) =>
  objList(
    withBody ? "rows" : "terms",
    member,
    [
      iconField(),
      str("label", { required: true }),
      str("value", {
        required: true,
        description: withBody ? "The bold start of the line." : "The value.",
      }),
      ...(withBody ? [text("body", { rows: 2, description: "The rest of the line." })] : []),
    ],
    { required: true, preview: { select: { title: "label", subtitle: "value" } } },
  );

const placesLeft = (name: string, example: string) =>
  str(name, {
    required: true,
    description: `${example} Shown only when the server returns the number of places left; never guessed.`,
  });

export const foundingHero = defineSection(
  "foundingHero",
  "Founding offer (hero)",
  [
    text("body", { required: true, rows: 2 }),
    str("placesChip", {
      required: true,
      description: 'Chip beside the eyebrow: "{places} places".',
    }),
    strList("points", { required: true, description: TOKENS }),
    typedList("links", "linkRef"),
    obj(
      "card",
      [
        str("badge", { required: true }),
        str("free", {
          required: true,
          description: 'Beside the large figure (the free months): "months free on {plan}".',
        }),
        str("after", { required: true, description: '"Then {list} a month, no VAT charged".' }),
        term("offerTerm", false),
        placesLeft("placesLeft", '"{left} of {places} places left".'),
        str("placesSource", { required: true }),
        typed("apply", "linkRef", { required: true }),
        str("note", { required: true }),
      ],
      { required: true, title: "Offer card" },
    ),
    typedList("photos", "photoRef", { max: 3 }),
    str("photosLabel", { description: "Accessible name of the pictures strip." }),
    bool("placesTaken", {
      description:
        "Turn on once all places are held (granted offers plus open invitations). The page then shows the closed state, and the home bar and the pricing callout disappear. There is no closing date.",
    }),
    obj(
      "closed",
      [
        str("chip", { required: true }),
        obj(
          "full",
          [
            str("title", { required: true }),
            str("titleMark"),
            text("body", { required: true, rows: 2 }),
            str("invitedTitle", { required: true }),
            text("invitedBody", { required: true, rows: 2 }),
            text("invitedNote", { required: true, rows: 2 }),
          ],
          { required: true, title: "All places taken" },
        ),
        typedList("actions", "ctaLink", { required: true }),
      ],
      { required: true, title: "Closed state (all places taken)" },
    ),
    obj(
      "bar",
      [
        str("chip", { required: true }),
        str("text", { required: true }),
        placesLeft("placesLeft", '"{left} places left."'),
        typed("link", "linkRef", { required: true }),
        str("label", { required: true }),
        str("dismiss", { required: true }),
      ],
      { required: true, title: "Home announcement bar" },
    ),
    obj(
      "callout",
      [
        str("chip", { required: true }),
        str("title", { required: true }),
        str("body", { required: true }),
        placesLeft("placesLeft", '"{left} places left."'),
        typed("link", "linkRef", { required: true }),
      ],
      { required: true, title: "Pricing callout above Pro" },
    ),
  ],
  {
    requireTitle: true,
    description:
      "The founding academies offer: title, points and the offer card; its closed state; the words of the home bar and the pricing callout.",
  },
);

export const foundingBenefits = defineSection(
  "foundingBenefits",
  "Founding offer: what you get",
  [
    objList(
      "items",
      "foundingBenefit",
      [
        iconField(),
        str("title", { required: true }),
        text("body", { required: true, rows: 2, description: TOKENS }),
        bool("hostingFlag", {
          description: "Show the flag of the hosting country (Qatar) before the title.",
        }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "body" } } },
    ),
    typed("shot", "productShot"),
  ],
  { description: "Cards beside a shot of the plan step. Only what is promised today." },
);

export const foundingTerms = defineSection(
  "foundingTerms",
  "Founding offer: plain terms",
  [term("foundingTermRow", true)],
  { requireTitle: true, description: "The offer's terms, one line each." },
);

export const foundingApply = defineSection(
  "foundingApply",
  "Founding offer: apply",
  [
    str("nextTitle", { required: true }),
    strList("next", { required: true }),
    str("notice", { required: true }),
    placesLeft("noticePlaces", '"{left} of {places} places left."'),
    str("trialPrompt", { required: true }),
    typed("trial", "linkRef", { required: true }),
    obj(
      "form",
      [
        str("title", { required: true }),
        str("size", { required: true }),
        str("sportsHint", { required: true }),
        strList("sports", {
          required: true,
          description: 'Sport registry keys offered as chips; "Other sport" is added.',
        }),
        str("today", { required: true }),
        objList(
          "todayOptions",
          "foundingTodayOption",
          [
            str("id", {
              required: true,
              regex: { pattern: /^[a-z0-9-]+$/, name: "kebab-case" },
            }),
            str("label", { required: true }),
          ],
          { required: true, preview: { select: { title: "label", subtitle: "id" } } },
        ),
        str("whyNow", { required: true }),
        str("whyNowPlaceholder", { required: true }),
        str("whyNowHint", { required: true }),
        str("optional", { required: true }),
        str("consent", { required: true }),
        str("consentError", { required: true }),
        str("submit", { required: true }),
        str("submitNote", { required: true }),
        text("privacyNote", {
          required: true,
          rows: 2,
          description: "{link} is replaced by the privacy link.",
        }),
        typed("privacy", "linkRef", { required: true }),
        str("close", {
          required: true,
          description:
            "Accessible name of the close button of a list opened as a sheet on a phone.",
        }),
        str("noMatches", {
          required: true,
          description:
            '"No matches for "{query}"": a searched list with no option for what was typed.',
        }),
        str("clearSearch", {
          required: true,
          description:
            'Accessible name of the icon-only clear button in the search field of a searched list ("Clear search").',
        }),
      ],
      {
        required: true,
        title: "Form",
        description:
          "Shared labels (name, email, country, role, sizes) are in Site settings, Forms.",
      },
    ),
    obj(
      "success",
      [
        str("chip", { required: true }),
        str("reference", {
          description:
            '"Reference {ref}" beside the chip; shown only when the server returns the reference.',
        }),
        str("title", { required: true }),
        str("titleMark"),
        text("body", { required: true, rows: 2, description: "{email} is filled in." }),
        strList("next", { required: true }),
        typed("link", "linkRef", { required: true }),
      ],
      { required: true, title: "After sending" },
    ),
  ],
  {
    requireTitle: true,
    description:
      "The application form (posted to the demo form endpoint with a founding marker). Hidden once every place is taken.",
  },
);

export const foundingFaq = defineSection(
  "foundingFaq",
  "Founding offer: questions",
  [
    str("help", { description: '"Something else?" before the help link.' }),
    typed("helpLink", "linkRef"),
    objList(
      "items",
      "faqItem",
      [
        str("q", { title: "Question", required: true }),
        text("a", { description: PRICE_TOKEN_NOTE, title: "Answer", required: true }),
      ],
      { required: true, preview: { select: { title: "q", subtitle: "a" } } },
    ),
    bool("structuredData", {
      description: "Emit FAQPage JSON-LD for these questions (one per page).",
    }),
  ],
  { requireTitle: true, description: "Questions with the head on the reading-start side." },
);

export const SECTIONS = [foundingHero, foundingBenefits, foundingTerms, foundingApply, foundingFaq];
