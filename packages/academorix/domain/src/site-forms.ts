import type { SiteLocale } from "./site";

/*
 * Website forms (plan sites-builder Stage 4 §9, canvas SiteTrialBook / SiteTrialCode /
 * SiteTrialInstant / SiteTrialDone / SiteChallenge / SiteRegister / EmbedForms / EditorForms):
 * the one shape the public site, the widgets, the console's form settings and marketing's
 * `POST /sites/forms` share.
 *
 * A form answer is personal data. It never rides a URL, never reaches analytics or a log, and is
 * stored only by marketing (UAE) until the contact is confirmed, then handed to people as a lead
 * (`source = website`). A web trial is a request that takes no place, unless the academy turned
 * "Confirm automatically while places are open" on (open decision B, recommended option plus the
 * setting the board SiteTrialInstant shows).
 */

/** What a public form asks for. */
export type SiteFormKind = "trial" | "register" | "enquiry";
export const SITE_FORM_KINDS = [
  "trial",
  "register",
  "enquiry",
] as const satisfies readonly SiteFormKind[];

/** How a confirmation code travels. */
export type SiteFormChannel = "email" | "sms";

/** The academy's choice in EditorForms: one channel, or the family picks. */
export type SiteFormConfirmBy = "email" | "sms" | "choose";

/** SiteTrialInstant: staff confirm each request (default), or book at once while places are open. */
export type SiteTrialMode = "staff" | "auto";

/** The academy's form settings (EditorForms; stored per academy by marketing). */
export interface SiteFormSettings {
  /** "all": every programme the website shows; "chosen": only `programmes`. */
  bookable: "all" | "chosen";
  /** Team refs (`tem_…`) the academy ticked when `bookable` is "chosen". */
  programmes: string[];
  confirmBy: SiteFormConfirmBy;
  trialMode: SiteTrialMode;
  /** Places kept for staff in each trial session: automatic bookings stop when only these are left. */
  keptPlaces: number;
  /** Email the coach when a trial is booked (automatic bookings only). */
  coachEmail: boolean;
  /** One notice every 15 minutes with how many came in. */
  staffNotice: boolean;
  /** Who gets it: the academy's enrolment team, and named members (`usr_…`). */
  noticeTeam: boolean;
  noticeUserIds: string[];
}

export const SITE_FORM_DEFAULTS: SiteFormSettings = {
  bookable: "all",
  programmes: [],
  confirmBy: "choose",
  trialMode: "staff",
  keptPlaces: 1,
  coachEmail: true,
  staffNotice: true,
  noticeTeam: true,
  noticeUserIds: [],
};

export const SITE_FORM_MAX_KEPT_PLACES = 20;
export const SITE_FORM_MAX_NOTICE_USERS = 10;
export const SITE_FORM_MAX_PROGRAMMES = 50;

const REF = /^[a-z]{3}_[A-Za-z0-9]{6,40}$/;

/** Any stored or typed value → valid settings (unknown keys dropped, bad values take the default). */
export function normaliseFormSettings(raw: unknown): SiteFormSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = SITE_FORM_DEFAULTS;
  const refs = (v: unknown, max: number) =>
    Array.isArray(v)
      ? [...new Set(v.filter((x): x is string => typeof x === "string" && REF.test(x)))].slice(
          0,
          max,
        )
      : [];
  const kept = Number(r.keptPlaces);
  return {
    bookable: r.bookable === "chosen" ? "chosen" : d.bookable,
    programmes: refs(r.programmes, SITE_FORM_MAX_PROGRAMMES),
    confirmBy: r.confirmBy === "email" || r.confirmBy === "sms" ? r.confirmBy : d.confirmBy,
    trialMode: r.trialMode === "auto" ? "auto" : d.trialMode,
    keptPlaces:
      Number.isInteger(kept) && kept >= 0 && kept <= SITE_FORM_MAX_KEPT_PLACES
        ? kept
        : d.keptPlaces,
    coachEmail: typeof r.coachEmail === "boolean" ? r.coachEmail : d.coachEmail,
    staffNotice: typeof r.staffNotice === "boolean" ? r.staffNotice : d.staffNotice,
    noticeTeam: typeof r.noticeTeam === "boolean" ? r.noticeTeam : d.noticeTeam,
    noticeUserIds: refs(r.noticeUserIds, SITE_FORM_MAX_NOTICE_USERS),
  };
}

/**
 * The channels a family may use: the academy's choice, minus SMS while the academy has no
 * verified text message provider (EditorForms "Text messages not set up": codes go by email).
 */
export function formChannels(confirmBy: SiteFormConfirmBy, smsReady: boolean): SiteFormChannel[] {
  if (confirmBy === "email" || !smsReady) return ["email"];
  return confirmBy === "sms" ? ["sms"] : ["sms", "email"];
}

// --- timings and limits (one place: the API enforces, the pages say them) ---------------------

export const SITE_FORM_CODE_LENGTH = 6;
/** "The code works for 10 minutes." */
export const SITE_FORM_CODE_MINUTES = 10;
/** "You can ask for a new code every 60 seconds." */
export const SITE_FORM_RESEND_SECONDS = 60;
/** Three wrong codes pause codes for 15 minutes. */
export const SITE_FORM_TRIES = 3;
export const SITE_FORM_PAUSE_MINUTES = 15;
/** An unconfirmed request (and its details) is removed after 24 hours. */
export const SITE_FORM_KEEP_HOURS = 24;
/** An unconverted website lead is deleted after 12 months. */
export const SITE_FORM_RETENTION_MONTHS = 12;
/** Automatic bookings stop this close to the session. */
export const SITE_FORM_AUTO_CUTOFF_HOURS = 12;
/** Staff notices are batched: at most one per academy per 15 minutes. */
export const SITE_FORM_NOTICE_MINUTES = 15;
/** Codes sent per request before it must start again. */
export const SITE_FORM_MAX_SENDS = 5;

export const SITE_FORM_LIMITS = {
  name: 80,
  email: 254,
  phone: 20,
  firstName: 40,
  message: 1000,
  answer: 200,
} as const;

// --- the details a family types ----------------------------------------------------------------

/** "8-11": a trial or programme age band (inclusive years). */
export type SiteAgeBand = string;

export function ageBand(
  minAge: number | null | undefined,
  maxAge: number | null | undefined,
): SiteAgeBand | null {
  const lo = Number.isInteger(minAge) ? (minAge as number) : null;
  const hi = Number.isInteger(maxAge) ? (maxAge as number) : null;
  if (lo == null && hi == null) return null;
  return `${lo ?? ""}-${hi ?? ""}`;
}

export function parseAgeBand(
  band: string | null | undefined,
): { min: number | null; max: number | null } | null {
  const m = /^(\d{1,2})?-(\d{1,2})?$/.exec(band ?? "");
  if (!m || (!m[1] && !m[2])) return null;
  return { min: m[1] ? Number(m[1]) : null, max: m[2] ? Number(m[2]) : null };
}

/** True when an item with these ages suits the band (an item without ages suits every band). */
export function bandFits(
  band: SiteAgeBand | null | undefined,
  item: { minAge?: number | null; maxAge?: number | null },
): boolean {
  const b = parseAgeBand(band);
  if (!b) return true;
  const lo = item.minAge ?? null;
  const hi = item.maxAge ?? null;
  if (b.min != null && hi != null && hi < b.min) return false;
  if (b.max != null && lo != null && lo > b.max) return false;
  return true;
}

export interface SiteFormDetails {
  /** Parent or guardian (trial, register for a child), or the adult themself. */
  name: string;
  email: string | null;
  phone: string | null;
  /** Optional, first name only: never a family name. */
  childFirstName: string | null;
  ageBand: SiteAgeBand | null;
  /** Register (SiteRegister "Year of birth"): the child's, or the adult's own. */
  birthYear: number | null;
  message: string | null;
}

/** The oldest year of birth a form takes (an adult joining) and how young a child may be. */
export const SITE_FORM_BIRTH_YEAR_MIN = 1930;
export const SITE_FORM_MIN_AGE_YEARS = 2;

/** The years a "Year of birth" select offers, newest first (pure on `now`). */
export function birthYears(now: Date, forWhom: "child" | "self"): number[] {
  const y = now.getUTCFullYear();
  const hi = forWhom === "self" ? y - 18 : y - SITE_FORM_MIN_AGE_YEARS;
  const lo = forWhom === "self" ? SITE_FORM_BIRTH_YEAR_MIN : y - 19;
  const out: number[] = [];
  for (let v = hi; v >= lo; v--) out.push(v);
  return out;
}

export type SiteFormField =
  | "name"
  | "email"
  | "phone"
  | "contact"
  | "ageBand"
  | "birthYear"
  | "message"
  | "channel"
  | "consent"
  | "answers";

export type SiteFormFieldError =
  | "name_missing"
  | "name_long"
  | "contact_missing"
  | "email_invalid"
  | "phone_invalid"
  | "first_name_long"
  | "age_invalid"
  | "birth_year_invalid"
  | "message_long"
  | "answer_missing"
  | "answer_invalid"
  | "channel_unavailable"
  | "consent_missing";

const EMAIL = /^[^\s@<>()[\]\\,;:"]{1,64}@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;

export const isFormEmail = (v: string): boolean =>
  v.length <= SITE_FORM_LIMITS.email && EMAIL.test(v);

/** A mobile number as E.164 (`+9715…`), or null. Spaces, dashes and brackets are dropped; `00` becomes `+`. */
export function normaliseFormPhone(raw: string | null | undefined): string | null {
  const v = (raw ?? "").replace(/[\s().-]/g, "").replace(/^00/, "+");
  return /^\+[1-9]\d{7,14}$/.test(v) ? v : null;
}

const trimOrNull = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim();
  return t ? t.slice(0, max + 1) : null;
};

/** Raw form fields → trimmed details (lengths kept one over the limit so the check can refuse). */
export function formDetailsFrom(raw: Record<string, unknown>): SiteFormDetails {
  const msg = typeof raw.message === "string" ? raw.message.trim() : "";
  return {
    name: trimOrNull(raw.name, SITE_FORM_LIMITS.name) ?? "",
    email: trimOrNull(raw.email, SITE_FORM_LIMITS.email)?.toLowerCase() ?? null,
    phone: trimOrNull(raw.phone, SITE_FORM_LIMITS.phone + 10),
    childFirstName: trimOrNull(raw.childFirstName, SITE_FORM_LIMITS.firstName),
    ageBand: trimOrNull(raw.ageBand, 5),
    birthYear: /^\d{4}$/.test(String(raw.birthYear ?? "").trim())
      ? Number(String(raw.birthYear).trim())
      : null,
    message: msg ? msg.slice(0, SITE_FORM_LIMITS.message + 1) : null,
  };
}

/**
 * The field errors of a details form, in the order the form shows its fields. A channel the
 * family picked needs its contact: a code by text needs a mobile number, by email an email.
 */
export function validateFormDetails(
  d: SiteFormDetails,
  o: { channel: SiteFormChannel; channels: readonly SiteFormChannel[]; consent?: boolean },
): { field: SiteFormField; code: SiteFormFieldError }[] {
  const out: { field: SiteFormField; code: SiteFormFieldError }[] = [];
  if (!d.name) out.push({ field: "name", code: "name_missing" });
  else if (d.name.length > SITE_FORM_LIMITS.name) out.push({ field: "name", code: "name_long" });
  if (d.email && !isFormEmail(d.email)) out.push({ field: "email", code: "email_invalid" });
  if (d.phone && !normaliseFormPhone(d.phone)) out.push({ field: "phone", code: "phone_invalid" });
  if (!d.email && !d.phone) out.push({ field: "contact", code: "contact_missing" });
  if (d.childFirstName && d.childFirstName.length > SITE_FORM_LIMITS.firstName)
    out.push({ field: "name", code: "first_name_long" });
  if (d.ageBand && !parseAgeBand(d.ageBand)) out.push({ field: "ageBand", code: "age_invalid" });
  const year = new Date().getUTCFullYear();
  if (d.birthYear != null && (d.birthYear < SITE_FORM_BIRTH_YEAR_MIN || d.birthYear > year))
    out.push({ field: "birthYear", code: "birth_year_invalid" });
  if (d.message && d.message.length > SITE_FORM_LIMITS.message)
    out.push({ field: "message", code: "message_long" });
  if (!o.channels.includes(o.channel)) out.push({ field: "channel", code: "channel_unavailable" });
  else if (o.channel === "sms" && !d.phone && d.email)
    out.push({ field: "phone", code: "contact_missing" });
  else if (o.channel === "email" && !d.email && d.phone)
    out.push({ field: "email", code: "contact_missing" });
  if (o.consent === false) out.push({ field: "consent", code: "consent_missing" });
  return out;
}

/** "fa•••@family.example": enough to recognise, never the whole address. */
export function maskFormEmail(email: string): string {
  const [user = "", domain = ""] = email.split("@");
  return `${user.slice(0, 2)}${"•".repeat(Math.max(1, Math.min(3, user.length - 2)))}@${domain}`;
}

/** "+971 50 ••• ••48". */
export function maskFormPhone(phone: string): string {
  const p = normaliseFormPhone(phone) ?? phone;
  const cc = p.startsWith("+971") ? "+971" : p.slice(0, 3);
  const rest = p.slice(cc.length);
  return `${cc} ${rest.slice(0, 2)} ••• ••${rest.slice(-2)}`;
}

/** "TR-4821": the short reference a family quotes (per academy, never a database id). */
export function formReference(kind: SiteFormKind, n: number): string {
  const prefix = kind === "trial" ? "TR" : kind === "register" ? "RG" : "EQ";
  return `${prefix}-${String(Math.max(1, Math.trunc(n))).padStart(4, "0")}`;
}

// --- the wire between the sites Worker and marketing ------------------------------------------

/** What the Worker learns about an academy's forms before drawing one. */
export interface SiteFormsConfig {
  /** False: the form pages fall back to the academy's own links and contact details. */
  on: boolean;
  channels: SiteFormChannel[];
  trialMode: SiteTrialMode;
  /** Public keys of the programmes a family may pick; null = every programme the site shows. */
  programmes: string[] | null;
  /** The Turnstile site key (public), or null when the challenge is not configured. */
  challengeKey: string | null;
  /** The per-render signed stamp (timestamp + nonce, HMAC per host) the form posts back. */
  stamp: string;
  /**
   * Register only: the academy's own questions (SiteRegister "A few questions from the academy"),
   * from the form it assigned to registrations (platform/forms, ADR 0027), or null for none.
   */
  questions: SiteFormQuestions | null;
}

/** One of the academy's questions, as the public form draws it. */
export interface SiteFormQuestion {
  /** The field key in the academy's form. */
  id: string;
  /** text | textarea | email | phone | number | date | select | multiselect | switch */
  kind: string;
  label: Record<string, string>;
  description: Record<string, string> | null;
  required: boolean;
  options: { id: string; label: Record<string, string> }[];
  maxLength: number | null;
}

export interface SiteFormQuestions {
  key: string;
  version: number;
  fields: SiteFormQuestion[];
}

/** Question kinds the public form draws (the rest of the academy's form waits for the app). */
export const SITE_FORM_QUESTION_KINDS = [
  "text",
  "textarea",
  "email",
  "phone",
  "number",
  "date",
  "select",
  "multiselect",
  "switch",
] as const;

/** A request's choices: keys only (the site's public keys), never a person. */
export interface SiteFormChoice {
  /** The trial session's public key (`SiteLiveItem.key`); null = "No date suits me". */
  trial: string | null;
  /** The programme's public key (register, or the trial's group when known). */
  programme: string | null;
  branch: string | null;
  sport: string | null;
}

/**
 * A form step sent from a widget frame (the Worker sets it from the frame's own address): the
 * publishable key and the embedding page's origin, so the academy's Usage tab counts "started",
 * "sent" and "confirmed" per site. Never a person.
 */
export interface SiteFormEmbed {
  /** `pk_live_…` / `pk_test_…` (public). */
  key: string;
  /** The embedding page's origin, `https://www.example.com`. */
  parent: string;
}

export interface SiteFormStartRequest {
  host: string;
  kind: SiteFormKind;
  locale: SiteLocale;
  stamp: string;
  challenge: string | null;
  /** The Worker's per-submit key (hash of the form's stamp): a double submit is one request. */
  idempotencyKey: string;
  channel: SiteFormChannel;
  choice: SiteFormChoice;
  details: SiteFormDetails;
  /** Register: "child" or "self"; answers to the academy's own questions (≤ 10, ≤ 200 chars). */
  forWhom?: "child" | "self";
  answers?: { id: string; value: string }[];
  /** Register: the version of the academy's questions the family answered. */
  questionsKey?: string | null;
  questionsVersion?: number | null;
  /** Register: the ids of the consent boxes ticked ("guardian", "terms"); the server decides which are required. */
  ticked?: string[];
  /** Set when the form runs in a widget frame. */
  embed?: SiteFormEmbed | null;
}

/** Why a form step did not go through (the page shows a state for each; enumerated, no echo). */
export type SiteFormError =
  | "invalid"
  | "rate_limited"
  | "challenge_failed"
  | "stale"
  | "form_off"
  | "not_found"
  | "session_full"
  | "session_started"
  | "code_wrong"
  | "code_expired"
  | "paused"
  | "expired"
  | "resend_wait"
  | "unavailable";

export const SITE_FORM_ERRORS = [
  "invalid",
  "rate_limited",
  "challenge_failed",
  "stale",
  "form_off",
  "not_found",
  "session_full",
  "session_started",
  "code_wrong",
  "code_expired",
  "paused",
  "expired",
  "resend_wait",
  "unavailable",
] as const satisfies readonly SiteFormError[];

export const isSiteFormError = (v: unknown): v is SiteFormError =>
  typeof v === "string" && (SITE_FORM_ERRORS as readonly string[]).includes(v);

/** What happened to a confirmed request. */
export type SiteFormOutcome = "requested" | "booked" | "waits";

/** A request as its own confirm and done pages see it (by its handle; masked contacts only). */
export interface SiteFormView {
  kind: SiteFormKind;
  status: "pending" | "paused" | "sent" | "expired";
  channel: SiteFormChannel;
  /** The masked address or number the code went to. */
  to: string;
  /** The other channel the family could switch to, or null. */
  other: SiteFormChannel | null;
  /** ISO instants. */
  resendAt: string | null;
  pausedUntil: string | null;
  codeExpiresAt: string | null;
  triesLeft: number;
  outcome: SiteFormOutcome | null;
  reference: string | null;
  sentAt: string | null;
  /**
   * The masked copy the done page names ("We sent a copy by text message to …"): the proved contact
   * only (the channel the code was confirmed on), and empty until the form is sent.
   */
  copies: { channel: SiteFormChannel; to: string }[];
  choice: SiteFormChoice;
  ageBand: SiteAgeBand | null;
  /** True when this request was already sent (a second confirm of the same form). */
  duplicate: boolean;
}

export interface SiteFormStepResult {
  ok: boolean;
  error: SiteFormError | null;
  /** Field errors of a details step (no values). */
  fields: { field: SiteFormField; code: SiteFormFieldError }[];
  /** The request's opaque handle (32 url-safe characters), when one exists. */
  handle: string | null;
  view: SiteFormView | null;
}
