/** Core sections — mirrors `apps/academorix/landing/src/constants/marketing/content/schema/core.constant.ts` field for field. */
import { defineArrayMember, defineField } from "sanity";

import {
  bool,
  ctaList,
  defineSection,
  iconField,
  num,
  objList,
  pictogramField,
  str,
  strList,
  text,
  typed,
  typedList,
  PRICE_TOKEN_NOTE,
} from "../helpers.constant";
import { HERO_VISUALS, PATTERNS } from "../lists.constant";
import { demoBookingCopy } from "./land/demo.constant";

const columns = num("columns", { list: [2, 3, 4] });

export const hero = defineSection(
  "hero",
  "Hero",
  [
    text("body", { required: true }),
    ctaList("ctas"),
    strList("bullets"),
    str("badge", { description: 'Shown above the headline, e.g. "New".' }),
    pictogramField(),
    str("pattern", { list: PATTERNS }),
    str("visual", { list: HERO_VISUALS, description: "Which illustrative mockup to show." }),
    typed("shot", "productShot", {
      description: "A product shot beside the words (replaces the mockup).",
    }),
    typed("photo", "photoRef", {
      description: "A library photo beside the words; with a shot too, the photo sits behind it.",
    }),
    str("note", { description: 'One quiet line under the actions ("The trial needs no card.").' }),
  ],
  { requireTitle: true },
);

export const anchorNav = defineSection(
  "anchorNav",
  "In-page navigation",
  [
    str("label", { required: true, description: 'Accessible name, e.g. "Feature areas".' }),
    typedList("items", "linkRef", {
      required: true,
      description: 'Each link points at a section anchor on this page, e.g. "#schedule".',
    }),
  ],
  { description: "A row of chips linking to sections further down the page." },
);

export const demoBooking = defineSection(
  "demoBooking",
  "Demo booking",
  [
    text("body", { required: true }),
    str("expectTitle", { required: true, title: "What-to-expect heading" }),
    strList("expect", { required: true, title: "What to expect" }),
    demoBookingCopy,
  ],
  {
    requireTitle: true,
    description:
      "Pitch + what to expect beside the coded demo request form (?plan= preselects a plan).",
  },
);

export const appBeta = defineSection(
  "appBeta",
  "App beta (download)",
  [text("body", { required: true }), strList("points", { required: true })],
  {
    requireTitle: true,
    description:
      "Store buttons (listings from the site config) beside the coded beta sign-up form (posted to /api/forms/beta). Form copy: Site settings → Forms → Mobile beta.",
  },
);

export const appDownloads = defineSection(
  "appDownloads",
  "App downloads (all platforms)",
  [
    str("leadTitle", { required: true, description: "For a recognised device. {platform}" }),
    str("leadFallback", { required: true, description: "Heading while the device is unknown." }),
    text("leadFallbackBody", { required: true }),
    objList(
      "platforms",
      "appPlatform",
      [
        str("platform", {
          required: true,
          list: ["mac", "windows", "ios", "android"],
          description: "One entry per platform. The link comes from the site config.",
        }),
        str("name", { required: true, description: 'e.g. "Mac", "iPhone and iPad".' }),
        str("audience", { required: true, description: "Who it is for, one line." }),
        text("requirements", { required: true, description: "System requirements, one line." }),
      ],
      {
        required: true,
        min: 4,
        max: 4,
        preview: { select: { title: "name", subtitle: "requirements" } },
      },
    ),
    str("download", { required: true, description: "Desktop button. {platform}" }),
    str("comingSoon", { required: true }),
    str("notify", {
      required: true,
      description: "Desktop button while no installer is public: opens the form on the page.",
    }),
    str("requirementsLabel", { required: true }),
    str("benefitsTitle", { required: true }),
    strList("benefits", { required: true, min: 2, max: 3 }),
    str("firstLaunchTitle", { required: true }),
    strList("firstLaunch", { required: true, multiline: true }),
  ],
  {
    requireTitle: true,
    description:
      "The button for the visitor's device, then Mac, Windows, iPhone / iPad and Android with requirements. Links come from the site config; a desktop app with no public installer shows Coming soon and the email option.",
  },
);

export const desktopDownloads = defineSection(
  "desktopDownloads",
  "Desktop downloads",
  [
    text("body", { required: true }),
    str("checksumLabel", { required: true, description: 'Before each checksum, e.g. "SHA-256".' }),
    text("unavailable", {
      required: true,
      description: "Shown instead of the installers while no production desktop release exists.",
    }),
  ],
  {
    requireTitle: true,
    description:
      "The desktop console's installers and SHA-256 checksums, read from the newest production GitHub release (desktop-v…).",
  },
);

export const facts = defineSection("facts", "Facts strip", [
  objList("items", "fact", [str("value", { required: true }), str("label", { required: true })], {
    required: true,
    preview: { select: { title: "value", subtitle: "label" } },
  }),
]);

export const featureGrid = defineSection("featureGrid", "Feature grid", [
  objList(
    "items",
    "featureItem",
    [
      str("title", { required: true }),
      text("body", { required: true }),
      iconField(),
      pictogramField(),
      str("badge"),
      str("href"),
    ],
    { required: true },
  ),
  columns,
  typed("link", "linkRef"),
]);

export const audienceGrid = defineSection("audienceGrid", "Audience grid", [
  objList(
    "items",
    "audience",
    [
      str("who", { required: true }),
      str("headline", { required: true }),
      strList("points", { required: true }),
      iconField("icon", { required: true }),
      str("where", { required: true }),
      str("href", { required: true }),
    ],
    { required: true, preview: { select: { title: "who", subtitle: "headline" } } },
  ),
]);

export const faq = defineSection("faq", "FAQ", [
  objList(
    "items",
    "faqItem",
    [
      str("q", { title: "Question", required: true }),
      text("a", { description: PRICE_TOKEN_NOTE, title: "Answer", required: true }),
    ],
    {
      required: true,
      preview: { select: { title: "q", subtitle: "a" } },
    },
  ),
  bool("structuredData", {
    description: "Emit FAQPage JSON-LD for these questions (one per page).",
  }),
]);

export const cta = defineSection(
  "cta",
  "Call to action",
  [
    text("body", { required: true }),
    typed("primary", "ctaLink", { required: true }),
    typed("secondary", "ctaLink"),
    text("fine"),
  ],
  { requireTitle: true },
);

export const prose = defineSection("prose", "Prose", [
  str("tocLabel", {
    title: "Contents label",
    description: "When set, a contents list with this label links to every block with an anchor.",
  }),
  objList(
    "blocks",
    "proseBlock",
    [
      str("heading"),
      str("anchor", {
        description: "In-page anchor for the heading (#anchor); listed in the contents.",
        regex: { pattern: /^[a-z0-9-]+$/, name: "kebab-case" },
      }),
      bool("boxed", { description: "Render the block in a box (a summary or a notice)." }),
      strList("paragraphs", { required: true, multiline: true }),
      strList("bullets"),
    ],
    { required: true, preview: { select: { title: "heading" } } },
  ),
]);

export const accountDeletionRequest = defineSection(
  "accountDeletionRequest",
  "Account deletion request",
  [
    text("body", { required: true }),
    str("emailLabel", { required: true }),
    str("emailPlaceholder", { required: true }),
    str("submit", { required: true }),
    text("note", { required: true }),
    str("sentTitle", { required: true }),
    text("sentBody", { required: true, description: "{email} is the address typed." }),
    str("again", { required: true }),
    str("invalidEmail", { required: true }),
    str("limited", { required: true, description: "{seconds} is the wait left." }),
    str("failed", { required: true }),
  ],
  {
    requireTitle: true,
    description:
      "The delete-account page's form (ACA-2557): the coded form posts the address to /api/account-deletion and identity emails a single-use link. The legal page is served from the repo, so this mirror is read-only there.",
  },
);

export const linkGrid = defineSection("linkGrid", "Link grid", [
  objList(
    "items",
    "linkGridItem",
    [
      str("title", { required: true }),
      text("body", { required: true }),
      str("href", { required: true }),
      str("badge"),
      iconField(),
      pictogramField(),
    ],
    { required: true },
  ),
  columns,
]);

export const table = defineSection("table", "Table", [
  str("caption", { required: true }),
  strList("columns", { required: true }),
  typedList("rows", "tableRow", { required: true }),
  text("note"),
]);

export const stats = defineSection("stats", "Stats", [
  objList("items", "stat", [str("value", { required: true }), str("label", { required: true })], {
    required: true,
    preview: { select: { title: "value", subtitle: "label" } },
  }),
  text("note", {
    required: true,
    description: 'Required honesty note, e.g. "Illustrative example — not a measured result."',
  }),
]);

export const comparison = defineSection("comparison", "Comparison table", [
  objList(
    "columns",
    "comparisonColumn",
    [str("key", { required: true }), str("label", { required: true }), bool("highlight")],
    { required: true, preview: { select: { title: "label", subtitle: "key" } } },
  ),
  objList(
    "rows",
    "comparisonRow",
    [
      str("feature", { required: true }),
      defineField({
        name: "values",
        type: "array",
        description: "One cell per column, in column order.",
        of: [defineArrayMember({ type: "comparisonCell" })],
        validation: (r) => r.required().min(1),
      }),
    ],
    { required: true, preview: { select: { title: "feature" } } },
  ),
  text("note"),
]);

/** A testimonial as the Studio holds it while it is edited. */
interface TestimonialDraft {
  illustrative?: boolean;
  consent?: { reference?: string; signedOn?: string };
}

const SIGNED_ON = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The publishing guard on one testimonial (ACA-124): a real quote needs its signed consent (the
 * form's reference and the signing date, not in the future); an invented one is ticked Illustrative
 * and has no consent record. The landing applies the same rule again before it draws anything.
 */
function testimonialConsentRule(item: TestimonialDraft | undefined): true | string {
  if (!item) return true;
  const reference = item.consent?.reference?.trim() ?? "";
  const signedOn = item.consent?.signedOn ?? "";
  const anyConsent = reference !== "" || signedOn !== "";
  if (item.illustrative === true) {
    return anyConsent
      ? "An illustrative quote has no consent record: clear the consent, or untick Illustrative for a real, signed quote."
      : true;
  }
  if (!anyConsent) {
    return "Add the signed consent (reference and date) or tick Illustrative. A quote with neither is never shown.";
  }
  if (reference.length < 3) return "Consent reference: where the signed form is filed.";
  if (!SIGNED_ON.test(signedOn)) return "Consent signed on: the day the form was signed.";
  if (signedOn > new Date().toISOString().slice(0, 10)) {
    return "Consent signed on cannot be in the future.";
  }
  return true;
}

export const testimonials = defineSection("testimonials", "Testimonials", [
  defineField({
    name: "items",
    type: "array",
    description:
      "No quote goes live without a signed consent on file. Follow the testimonial publishing checklist (apps/academorix/docs/src/internal/policies/legal/testimonial-publishing-checklist.en.md).",
    of: [
      defineArrayMember({
        type: "object",
        name: "testimonial",
        fields: [
          text("quote", { required: true }),
          str("name", { required: true }),
          str("role", { required: true }),
          bool("illustrative", {
            description:
              'An invented example, not a real academy\'s words. Shown with an "Illustrative" label.',
          }),
          defineField({
            name: "consent",
            type: "object",
            title: "Signed consent",
            description:
              "The signed testimonial and logo consent form behind a real quote. Without it the quote is never shown.",
            fields: [
              str("reference", {
                description:
                  "Where the signed form is filed, e.g. its e-signature request id. Never a person's name.",
                max: 120,
              }),
              defineField({
                name: "signedOn",
                type: "date",
                title: "Signed on",
                options: { dateFormat: "YYYY-MM-DD" },
              }),
            ],
          }),
        ],
        validation: (r) => r.custom((item) => testimonialConsentRule(item as TestimonialDraft)),
        preview: {
          select: {
            title: "name",
            subtitle: "role",
            illustrative: "illustrative",
            reference: "consent.reference",
          },
          prepare: ({ title, subtitle, illustrative, reference }) => ({
            title,
            subtitle: illustrative
              ? `Illustrative · ${subtitle ?? ""}`
              : reference
                ? `${subtitle ?? ""} · consent ${reference}`
                : `${subtitle ?? ""} · not shown: no signed consent`,
          }),
        },
      }),
    ],
    validation: (r) => r.required().min(1),
  }),
  text("note"),
]);

export const pricingTeaser = defineSection("pricingTeaser", "Pricing teaser", [
  typed("link", "linkRef", { required: true }),
]);

export const appShowcase = defineSection(
  "appShowcase",
  "App showcase",
  [
    str("carouselLabel", { required: true, description: "Accessible name of the carousel." }),
    objList(
      "slides",
      "appSlide",
      [
        str("persona", {
          required: true,
          list: ["coach", "family", "athlete"].map((v) => ({ title: v, value: v })),
          description: "Which coded phone screen the slide shows.",
        }),
        str("title", { required: true }),
        str("caption", { required: true }),
        str("screenLabel", {
          required: true,
          description: "Accessible description of the screen.",
        }),
      ],
      { required: true, preview: { select: { title: "title", subtitle: "caption" } } },
    ),
  ],
  { description: "Phone showcase: the screens are coded; headings and captions are content." },
);

export const CORE_SECTIONS = [
  hero,
  anchorNav,
  demoBooking,
  appBeta,
  appDownloads,
  desktopDownloads,
  facts,
  featureGrid,
  audienceGrid,
  faq,
  cta,
  prose,
  accountDeletionRequest,
  linkGrid,
  table,
  stats,
  comparison,
  testimonials,
  pricingTeaser,
  appShowcase,
];
