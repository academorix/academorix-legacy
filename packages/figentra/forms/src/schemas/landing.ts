import { z } from "zod";

import { defineForm } from "../core/define-form";

/*
 * Landing forms (apps/web): waitlist (/ai), book-a-demo (/demo) and DPA request (/trust).
 * One schema per form, used by the client form AND the route handler that receives it, so
 * the browser and the server agree on every rule and message. Outputs are trimmed.
 *
 * Messages are the ones the landing already shows — changing one here changes it there.
 */

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^\+?[\d\s()-]{7,20}$/;
const WORK_EMAIL = "Enter a work email, like name@academy.com.";

const workEmail = z.string().trim().regex(EMAIL, WORK_EMAIL);

/**
 * Countries the landing forms offer (GCC first, then "Somewhere else"). The submitted value is
 * the ISO 3166-1 alpha-2 code (`other` for the rest), whatever the page language.
 */
export const LANDING_COUNTRIES = [
  { id: "AE", label: "United Arab Emirates" },
  { id: "SA", label: "Saudi Arabia" },
  { id: "BH", label: "Bahrain" },
  { id: "QA", label: "Qatar" },
  { id: "KW", label: "Kuwait" },
  { id: "OM", label: "Oman" },
  { id: "other", label: "Somewhere else" },
] as const;

/** English names the forms sent before codes (pages cached from before still post them). */
const LEGACY_COUNTRY: Record<string, string> = Object.fromEntries(
  LANDING_COUNTRIES.map((c) => [c.label, c.id]),
);

export const DEMO_ROLES = [
  { id: "owner", label: "Owner or director" },
  { id: "admin", label: "Admin or finance" },
  { id: "coach", label: "Head coach" },
  { id: "other", label: "Something else" },
] as const;

export const DEMO_SIZES = [
  { id: "lt50", label: "Fewer than 50 athletes" },
  { id: "50-150", label: "50 – 150 athletes" },
  { id: "150-750", label: "150 – 750 athletes" },
  { id: "gt750", label: "More than 750 athletes" },
] as const;

const ids = <T extends readonly { id: string }[]>(xs: T) =>
  xs.map((x) => x.id) as unknown as [T[number]["id"], ...T[number]["id"][]];

const country = z.preprocess(
  (v) => (typeof v === "string" ? (LEGACY_COUNTRY[v] ?? v) : v),
  z.enum(ids(LANDING_COUNTRIES), { error: "Choose a country." }),
);

// --- waitlist (/ai) ----------------------------------------------------------------------

export const waitlistSchema = z.object({
  name: z.string().trim().min(2, "Enter your name."),
  email: workEmail,
  /** Role ids come from the CMS section, so any non-empty id is accepted. */
  role: z.string({ error: "Choose your role." }).min(1, "Choose your role."),
  assistants: z.array(z.string()).min(1, "Choose at least one assistant."),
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

/** Store testing programmes the beta form offers: TestFlight (iOS), Play internal testing. */
export const BETA_PLATFORMS = ["ios", "android"] as const;

export const betaSchema = z.object({
  name: z.string().trim().min(2, "Enter your name."),
  email: z.string().trim().regex(EMAIL, "Enter an email address, like name@example.com."),
  /** Role ids come from the CMS section, so any non-empty id is accepted. */
  role: z.string({ error: "Choose your role." }).min(1, "Choose your role."),
  platforms: z
    .array(z.enum(BETA_PLATFORMS, { error: "Choose iPhone, Android or both." }))
    .min(1, "Choose iPhone, Android or both."),
  consent: z.literal(true, { error: "We need your permission to email you the beta invitation." }),
});
export type BetaRequest = z.output<typeof betaSchema>;

// --- book a demo (/demo) -----------------------------------------------------------------

export const demoSchema = z.object({
  name: z.string().trim().min(2, "Enter your full name."),
  email: workEmail,
  phone: z
    .string()
    .trim()
    .refine(
      (v) => v === "" || PHONE.test(v),
      "Enter a phone number with digits only, or leave it empty.",
    ),
  academy: z.string().trim().min(2, "Enter your academy's name."),
  role: z.enum(ids(DEMO_ROLES), { error: "Choose your role." }),
  size: z.enum(ids(DEMO_SIZES), { error: "Choose the closest size." }),
  country,
  /** Registry sport keys, or "other". */
  sports: z.array(z.string()).min(1, "Choose at least one sport."),
  message: z.string().trim().max(2000, "Keep it under 2,000 characters."),
  consent: z.literal(true, { error: "We need your permission to contact you about the demo." }),
  /** Pricing plan the visitor came from (`/demo?plan=pro`); ids of the pricing page's plans. */
  plan: z.enum(["starter", "pro", "business", "enterprise"]).optional(),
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
  consent: false,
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
      options: LANDING_COUNTRIES,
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

// --- DPA request (/trust) ----------------------------------------------------------------

export const dpaSchema = z.object({
  name: z.string().trim().min(2, "Enter your full name."),
  email: workEmail,
  organisation: z.string().trim().min(2, "Enter your organisation's name."),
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
      options: LANDING_COUNTRIES,
    },
    { name: "consent", label: "Academorix may email me the DPA.", kind: "switch", required: true },
  ],
});
