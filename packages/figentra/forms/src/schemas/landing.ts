import { z } from "../core/zod";

import { defineForm } from "../core/define-form";

/*
 * Landing forms (apps/academorix/landing): waitlist (/ai), mobile beta (/download), book-a-demo (/demo),
 * Enterprise enquiry (/enterprise), DPA request (/trust), the contact form (/contact) and the
 * newsletter sign-up (/resources, articles and /resources/changelog).
 * One schema per form, used by the client form AND the route handler that receives it, so
 * the browser and the server agree on every rule and message. Outputs are trimmed.
 *
 * Messages are the ones the landing already shows — changing one here changes it there.
 */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^\+?[\d\s()-]{7,20}$/;
const WORK_EMAIL = "Enter a work email, like name@academy.com.";

const workEmail = z.string().check(z.trim(), z.regex(EMAIL, WORK_EMAIL));

/** Countries the landing forms offer (GCC first, then "Somewhere else"). */
export const LANDING_COUNTRIES = [
  "United Arab Emirates",
  "Saudi Arabia",
  "Bahrain",
  "Qatar",
  "Kuwait",
  "Oman",
  "Somewhere else",
] as const;

export const DEMO_ROLES = [
  { id: "owner", label: "Owner or director" },
  { id: "admin", label: "Admin or finance" },
  { id: "coach", label: "Head coach" },
  { id: "other", label: "Something else" },
] as const;

/** When the visitor would like the call, in their own time (ACA-2153). Optional. */
export const DEMO_TIMES = [
  { id: "morning", label: "Morning, 9:00 – 12:00" },
  { id: "afternoon", label: "Afternoon, 12:00 – 16:00" },
  { id: "evening", label: "Evening, 16:00 – 19:00" },
] as const;

export const DEMO_SIZES = [
  { id: "lt50", label: "Fewer than 50 athletes" },
  { id: "50-150", label: "50 – 150 athletes" },
  { id: "150-750", label: "150 – 750 athletes" },
  { id: "gt750", label: "More than 750 athletes" },
] as const;

const ids = <T extends readonly { id: string }[]>(xs: T) =>
  xs.map((x) => x.id) as unknown as [T[number]["id"], ...T[number]["id"][]];

const country = z.enum(LANDING_COUNTRIES, { error: "Choose a country." });

// --- waitlist (/ai) ----------------------------------------------------------------------

export const waitlistSchema = z.object({
  name: z.string().check(z.trim(), z.minLength(2, "Enter your name.")),
  email: workEmail,
  /** Role ids come from the CMS section, so any non-empty id is accepted. */
  role: z.string({ error: "Choose your role." }).check(z.minLength(1, "Choose your role.")),
  assistants: z.array(z.string()).check(z.minLength(1, "Choose at least one assistant.")),
  consent: z.literal(true, { error: "We need your permission to email you about the waitlist." }),
});
export type WaitlistInput = z.input<typeof waitlistSchema>;
export type WaitlistRequest = z.output<typeof waitlistSchema>;

export const WAITLIST_EMPTY = { name: "", email: "", role: null, assistants: [], consent: false };

/** Waitlist fields; role and assistant options come from the CMS section. */
export const waitlistForm = defineForm<
  typeof waitlistSchema,
  {
    roles: readonly { id: string; label: string }[];
    assistants: readonly { id: string; label: string }[];
  }
>({
  id: "landing.waitlist",
  schema: waitlistSchema,
  fields: (c) => [
    { name: "name", label: "Name", kind: "text", required: true, autoComplete: "name" },
    {
      name: "email",
      label: "Work email",
      kind: "email",
      required: true,
      autoComplete: "email",
      placeholder: "name@academy.com",
    },
    { name: "role", label: "Your role", kind: "select", required: true, options: c.roles },
    {
      name: "assistants",
      label: "Assistants",
      kind: "multiselect",
      required: true,
      options: c.assistants,
    },
    {
      name: "consent",
      label: "Academorix may email me about the waitlist.",
      kind: "switch",
      required: true,
    },
  ],
});

// --- mobile beta (/download) -------------------------------------------------------------

/**
 * What the beta form offers: the store testing programmes (TestFlight for iOS, Google Play
 * testing) and, until the desktop installers are public, "email me when it's ready" for the
 * Mac and Windows apps.
 */
export const BETA_PLATFORMS = ["ios", "android", "mac", "windows"] as const;

export const betaSchema = z.object({
  name: z.string().check(z.trim(), z.minLength(2, "Enter your name.")),
  email: z
    .string()
    .check(z.trim(), z.regex(EMAIL, "Enter an email address, like name@example.com.")),
  /** Role ids come from the CMS section, so any non-empty id is accepted. */
  role: z.string({ error: "Choose your role." }).check(z.minLength(1, "Choose your role.")),
  platforms: z
    .array(z.enum(BETA_PLATFORMS, { error: "Choose at least one device." }))
    .check(z.minLength(1, "Choose at least one device.")),
  consent: z.literal(true, { error: "We need your permission to email you the beta invitation." }),
});
export type BetaRequest = z.output<typeof betaSchema>;

// --- book a demo (/demo) -----------------------------------------------------------------

export const demoSchema = z.object({
  name: z.string().check(z.trim(), z.minLength(2, "Enter your full name.")),
  email: workEmail,
  phone: z.string().check(
    z.trim(),
    z.refine(
      (v) => v === "" || PHONE.test(v),
      "Enter a phone number with digits only, or leave it empty.",
    ),
  ),
  academy: z.string().check(z.trim(), z.minLength(2, "Enter your academy's name.")),
  role: z.enum(ids(DEMO_ROLES), { error: "Choose your role." }),
  size: z.enum(ids(DEMO_SIZES), { error: "Choose the closest size." }),
  country,
  /** Registry sport keys, or "other". */
  sports: z.array(z.string()).check(z.minLength(1, "Choose at least one sport.")),
  message: z.string().check(z.trim(), z.maxLength(2000, "Keep it under 2,000 characters.")),
  /** Preferred time for the call (`DEMO_TIMES`); none chosen is sent as null or left out. */
  time: z.pipe(
    z.nullish(
      z.enum(ids(DEMO_TIMES), { error: "Choose a time from the list, or leave it empty." }),
    ),
    z.transform((v) => v ?? undefined),
  ),
  consent: z.literal(true, { error: "We need your permission to contact you about the demo." }),
  /**
   * Marketing opt-in (ACA-2153): unticked unless the visitor ticks it. Separate from `consent`,
   * which only covers contact about this demo. Recorded with the lead; nothing is sent from it.
   */
  marketing: z._default(z.boolean(), false),
  /** Pricing plan the visitor came from (`/demo?plan=pro`); ids of the pricing page's plans. */
  plan: z.optional(z.enum(["starter", "pro", "business", "enterprise"])),
});
export type DemoInput = z.input<typeof demoSchema>;
export type DemoRequest = z.output<typeof demoSchema>;

export const DEMO_EMPTY = {
  name: "",
  email: "",
  phone: "",
  academy: "",
  role: null,
  size: null,
  country: null,
  sports: [],
  message: "",
  time: null,
  consent: false,
  marketing: false,
};

export const demoForm = defineForm<
  typeof demoSchema,
  { sports: readonly { id: string; label: string }[] }
>({
  id: "landing.demo",
  schema: demoSchema,
  fields: (c) => [
    {
      name: "name",
      label: "Full name",
      kind: "text",
      required: true,
      autoComplete: "name",
      placeholder: "Your name",
    },
    {
      name: "email",
      label: "Work email",
      kind: "email",
      required: true,
      autoComplete: "email",
      placeholder: "name@academy.com",
    },
    {
      name: "phone",
      label: "Phone (optional)",
      kind: "phone",
      autoComplete: "tel",
      placeholder: "+971 50 000 0000",
    },
    {
      name: "academy",
      label: "Academy name",
      kind: "text",
      required: true,
      autoComplete: "organization",
      placeholder: "Your academy",
    },
    { name: "role", label: "Your role", kind: "select", required: true, options: DEMO_ROLES },
    { name: "size", label: "Academy size", kind: "select", required: true, options: DEMO_SIZES },
    {
      name: "country",
      label: "Country",
      kind: "select",
      required: true,
      wide: true,
      options: LANDING_COUNTRIES.map((name) => ({ id: name, label: name })),
    },
    {
      name: "sports",
      label: "Sports you run",
      kind: "multiselect",
      required: true,
      options: c.sports,
    },
    {
      name: "message",
      label: "Anything we should know? (optional)",
      kind: "textarea",
      placeholder: "Branches, programmes, what you use today…",
      description: "For example: three branches, football and swimming, invoices in a spreadsheet.",
    },
    {
      name: "consent",
      label: "Academorix may contact me about this demo. No newsletters unless I ask.",
      kind: "switch",
      required: true,
    },
  ],
});

// --- Enterprise enquiry (/enterprise) ----------------------------------------------------

/** The Enterprise contact form's roles (ids match the CMS section `entContact.form.roles`). */
export const ENTERPRISE_ROLES = [
  { id: "owner", label: "Owner or director" },
  { id: "operations", label: "Operations or academy manager" },
  { id: "finance", label: "Finance" },
  { id: "official", label: "Federation or authority official" },
  { id: "it", label: "IT or data protection" },
] as const;

/** How many academies (ids match the CMS section `entContact.form.academyOptions`). */
export const ENTERPRISE_ACADEMIES = [
  { id: "branches", label: "One academy, several branches" },
  { id: "2-5", label: "2 to 5 academies" },
  { id: "gt5", label: "More than 5 academies" },
  { id: "authority", label: "A federation or authority" },
] as const;

export const enterpriseSchema = z.object({
  name: z.string().check(z.trim(), z.minLength(2, "Enter your full name.")),
  email: workEmail,
  organization: z.string().check(z.trim(), z.minLength(2, "Enter your organization's name.")),
  role: z.enum(ids(ENTERPRISE_ROLES), { error: "Choose your role." }),
  academies: z.enum(ids(ENTERPRISE_ACADEMIES), { error: "Choose how many academies." }),
  message: z.optional(
    z.string().check(z.trim(), z.maxLength(2000, "Keep it under 2,000 characters.")),
  ),
  consent: z.literal(true, {
    error: "We need your permission to contact you about this request.",
  }),
});
export type EnterpriseInput = z.input<typeof enterpriseSchema>;
export type EnterpriseRequest = z.output<typeof enterpriseSchema>;

export const ENTERPRISE_EMPTY = {
  name: "",
  email: "",
  organization: "",
  role: null,
  academies: null,
  message: "",
  consent: false,
};

export const enterpriseForm = defineForm({
  id: "landing.enterprise",
  schema: enterpriseSchema,
  fields: [
    { name: "name", label: "Full name", kind: "text", required: true, autoComplete: "name" },
    { name: "email", label: "Work email", kind: "email", required: true, autoComplete: "email" },
    {
      name: "organization",
      label: "Organization",
      kind: "text",
      required: true,
      autoComplete: "organization",
    },
    { name: "role", label: "Your role", kind: "select", required: true, options: ENTERPRISE_ROLES },
    {
      name: "academies",
      label: "Academies",
      kind: "select",
      required: true,
      options: ENTERPRISE_ACADEMIES,
    },
    { name: "message", label: "Message (optional)", kind: "textarea" },
    {
      name: "consent",
      label: "Academorix may contact me about this request. No newsletters unless I ask.",
      kind: "switch",
      required: true,
    },
  ],
});

// --- Oversight briefing request (/oversight) ----------------------------------------------

/** What the official does (ids match the CMS section `ovsBriefing.form.roles`). */
export const OVERSIGHT_ROLES = [
  { id: "licensing", label: "Licensing" },
  { id: "inspection", label: "Inspection" },
  { id: "safeguarding", label: "Safeguarding" },
  { id: "leadership", label: "Leadership" },
  { id: "it-data-protection", label: "IT or data protection" },
] as const;

/** What the visitor oversees (ids match `ovsBriefing.form.scopes`). */
export const OVERSIGHT_SCOPES = [
  { id: "one-office", label: "One office" },
  { id: "several-offices", label: "Several offices" },
  { id: "federation", label: "A federation" },
] as const;

/**
 * The Oversight page's "Request a briefing" form: an official of an authority or federation. Names
 * and a work address only, never a child or an academy's record; the optional message is free text
 * the page tells the visitor not to put a person in.
 */
export const oversightSchema = z.object({
  name: z
    .string()
    .check(
      z.trim(),
      z.minLength(2, "Enter your full name."),
      z.maxLength(120, "Keep it under 120 characters."),
    ),
  email: workEmail,
  organization: z
    .string()
    .check(
      z.trim(),
      z.minLength(2, "Enter your authority or federation."),
      z.maxLength(200, "Keep it under 200 characters."),
    ),
  role: z.enum(ids(OVERSIGHT_ROLES), { error: "Choose your role." }),
  scope: z.enum(ids(OVERSIGHT_SCOPES), { error: "Choose what you oversee." }),
  message: z.optional(
    z.string().check(z.trim(), z.maxLength(2000, "Keep it under 2,000 characters.")),
  ),
  consent: z.literal(true, {
    error: "We need your permission to contact you about this request.",
  }),
});
export type OversightInput = z.input<typeof oversightSchema>;
export type OversightRequest = z.output<typeof oversightSchema>;

// --- DPA request (/trust) ----------------------------------------------------------------

export const dpaSchema = z.object({
  name: z.string().check(z.trim(), z.minLength(2, "Enter your full name.")),
  email: workEmail,
  organisation: z.string().check(z.trim(), z.minLength(2, "Enter your organisation's name.")),
  country,
  consent: z.literal(true, { error: "We need your permission to email you the DPA." }),
});
export type DpaInput = z.input<typeof dpaSchema>;
export type DpaRequest = z.output<typeof dpaSchema>;

export const DPA_EMPTY = { name: "", email: "", organisation: "", country: null, consent: false };

export const dpaForm = defineForm({
  id: "landing.dpa",
  schema: dpaSchema,
  fields: [
    { name: "name", label: "Full name", kind: "text", required: true, autoComplete: "name" },
    { name: "email", label: "Work email", kind: "email", required: true, autoComplete: "email" },
    {
      name: "organisation",
      label: "Organisation",
      kind: "text",
      required: true,
      autoComplete: "organization",
    },
    {
      name: "country",
      label: "Country",
      kind: "select",
      required: true,
      options: LANDING_COUNTRIES.map((c) => ({ id: c, label: c })),
    },
    { name: "consent", label: "Academorix may email me the DPA.", kind: "switch", required: true },
  ],
});

// --- contact (/contact) ------------------------------------------------------------------

/** What a contact message is about (ids match the CMS section's `form.topics`). */
export const CONTACT_TOPICS = [
  { id: "sales", label: "Sales and demos" },
  { id: "academy-help", label: "Help for academies" },
  { id: "family-help", label: "Help for families" },
  { id: "privacy", label: "Data and privacy" },
  { id: "press", label: "Press and partners" },
  { id: "other", label: "Something else" },
] as const;

/**
 * The contact form: anyone may write (a family too), so any email address is accepted. The
 * message is free text: it reaches the team inbox only, never the CRM (AGENTS.md, "Website
 * leads in the CRM").
 */
export const contactSchema = z.object({
  name: z.string().check(z.trim(), z.minLength(2, "Enter your name.")),
  email: z
    .string()
    .check(z.trim(), z.regex(EMAIL, "Enter an email address, like name@example.com.")),
  topic: z.enum(ids(CONTACT_TOPICS), { error: "Choose what you are asking about." }),
  message: z
    .string()
    .check(
      z.trim(),
      z.minLength(2, "Write a few words so we know how to help."),
      z.maxLength(2000, "Keep it under 2,000 characters."),
    ),
});
export type ContactInput = z.input<typeof contactSchema>;
export type ContactRequest = z.output<typeof contactSchema>;

export const CONTACT_EMPTY = { name: "", email: "", topic: null, message: "" };

export const contactForm = defineForm({
  id: "landing.contact",
  schema: contactSchema,
  fields: [
    { name: "name", label: "Name", kind: "text", required: true, autoComplete: "name" },
    { name: "email", label: "Email", kind: "email", required: true, autoComplete: "email" },
    { name: "topic", label: "Topic", kind: "select", required: true, options: CONTACT_TOPICS },
    { name: "message", label: "Message", kind: "textarea", required: true },
  ],
});

// --- newsletter (/resources, articles, /resources/changelog) -----------------------------

/** The add-on pages' "Tell me when it is ready" lists: one per add-on, `addon-<slug>`. */
export const ADDON_NOTIFY_LISTS = [
  "addon-own-domain",
  "addon-white-label",
  "addon-email-sender",
  "addon-whatsapp-number",
  "addon-sms-sender",
  "addon-store-app",
  "addon-video-analysis",
  "addon-payroll-wps",
  "addon-e-signatures",
  "addon-developer-api",
  "addon-live-streaming",
  "addon-ads-connector",
  "addon-background-check",
  "addon-showcase-studio",
  "addon-shop",
  "addon-operations",
] as const;

/**
 * The lists a visitor can join: the monthly academy letter, an email per release, or the one
 * email the day a Coming add-on opens (`addon-<slug>`, from that add-on's page).
 */
export const NEWSLETTER_LISTS = ["letter", "releases", ...ADDON_NOTIFY_LISTS] as const;

/**
 * A newsletter sign-up: the address and the list. Joining is the visitor's own opt-in (they
 * typed the address into a form that names the list); no other field is taken.
 */
export const newsletterSchema = z.object({
  email: z
    .string()
    .check(z.trim(), z.regex(EMAIL, "Enter an email address, like name@example.com.")),
  list: z.enum(NEWSLETTER_LISTS, { error: "Choose a list." }),
});
export type NewsletterInput = z.input<typeof newsletterSchema>;
export type NewsletterRequest = z.output<typeof newsletterSchema>;
