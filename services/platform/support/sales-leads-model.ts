/**
 * The Ops sales lead model (ACA-2636, board `OpsLeads`): a school or club the sales team talks to
 * before an academy exists. Pure: no Encore, no database, so every rule here is unit-tested.
 *
 * Stages, in funnel order: `new` (a demo request or a contact someone added), `contacted`,
 * `demo_booked`, `invited` (an academy invite went to the contact) and `signed_up` (that invite
 * was redeemed). The last two are never set by hand: `invited` is set when the lead's invitation
 * is issued (`sales-leads.ts` `inviteSalesLead`), and `signed_up` is read from the invite's own
 * status at list time, so the board can never claim a sign-up the invite does not show.
 *
 * The prospect's contact (name, role, email, phone) is personal data of someone who is not a
 * member: operators on the roster with `support` only, never in the operator trail, a log line,
 * a notification or analytics; deleted on request and after {@link SALES_LEAD_KEEP_DAYS} days
 * without a change (see the support AGENTS.md PII table).
 */

// The closed words are written out as explicit unions: Encore's parser refuses a `(typeof LIST)[number]`
// type once an endpoint's request or response type reaches it (`SalesLeadWire.stage`; precedent:
// academy/workforce/rules.ts). Each list is checked against its union below, so a word added to one
// and not the other fails the typecheck.

/** A lead's stage, in the board's funnel order. */
export type SalesLeadStage = "new" | "contacted" | "demo_booked" | "invited" | "signed_up";
/** Funnel order of the board's columns. */
export const SALES_LEAD_STAGES = [
  "new",
  "contacted",
  "demo_booked",
  "invited",
  "signed_up",
] as const satisfies readonly SalesLeadStage[];

/** A stage an operator moves a lead to by hand. */
export type ManualSalesLeadStage = "new" | "contacted" | "demo_booked";
/** The stages an operator moves a lead between by hand. */
export const MANUAL_SALES_LEAD_STAGES = [
  "new",
  "contacted",
  "demo_booked",
] as const satisfies readonly ManualSalesLeadStage[];

/** Where the lead came from. */
export type SalesLeadSource = "website_demo" | "referral" | "event" | "outbound" | "other";
/** Where the lead came from, in the form's order. */
export const SALES_LEAD_SOURCES = [
  "website_demo",
  "referral",
  "event",
  "outbound",
  "other",
] as const satisfies readonly SalesLeadSource[];

/** `true` when the list holds every member of the union (not exported: no endpoint type reaches it). */
type Complete<U, L extends readonly unknown[]> = [Exclude<U, L[number]>] extends [never]
  ? true
  : false;
const listsAreComplete: [
  Complete<SalesLeadStage, typeof SALES_LEAD_STAGES>,
  Complete<ManualSalesLeadStage, typeof MANUAL_SALES_LEAD_STAGES>,
  Complete<SalesLeadSource, typeof SALES_LEAD_SOURCES>,
] = [true, true, true];
void listsAreComplete;

/** A lead with no change for this long is deleted (prospect data is not kept open-ended). */
export const SALES_LEAD_KEEP_DAYS = 730;

export const SALES_LEAD_LIMITS = {
  academyName: 120,
  contactName: 120,
  contactRole: 80,
  email: 254,
  phone: 32,
  athletes: 100_000,
  branches: 1_000,
} as const;

/** What an operator sends to add or edit a lead (every field optional on an edit). */
export interface SalesLeadDraft {
  academyName?: string;
  contactName?: string | null;
  contactRole?: string | null;
  email?: string | null;
  phone?: string | null;
  /** ISO 3166-1 alpha-2. */
  country?: string | null;
  athletes?: number | null;
  branches?: number | null;
  source?: string;
  /** When the demo is booked (ISO time), or null. */
  demoAt?: string | null;
  /** The plan talked about (`@academorix/domain` plan id), or null. */
  plan?: string | null;
}

/** A clean, bounded set of fields: only the keys the draft carried. */
export interface SalesLeadFields {
  academyName?: string;
  contactName?: string | null;
  contactRole?: string | null;
  email?: string | null;
  phone?: string | null;
  country?: string | null;
  athletes?: number | null;
  branches?: number | null;
  source?: SalesLeadSource;
  demoAt?: string | null;
  plan?: string | null;
}

/** Why a draft was refused; the endpoint turns it into a coded `invalid_argument`. */
export type SalesLeadProblem =
  | "academy_name"
  | "contact_name"
  | "contact_role"
  | "email"
  | "phone"
  | "country"
  | "athletes"
  | "branches"
  | "source"
  | "demo_at"
  | "plan";

export type Cleaned =
  | { ok: true; fields: SalesLeadFields }
  | { ok: false; problem: SalesLeadProblem };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9 ()-]{6,32}$/;
const COUNTRY_RE = /^[A-Z]{2}$/;

const has = (d: object, k: string): boolean => Object.prototype.hasOwnProperty.call(d, k);

/** A control character (C0 or DEL) anywhere in the text: never stored. */
function hasControl(v: string): boolean {
  for (let i = 0; i < v.length; i++) {
    const c = v.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) return true;
  }
  return false;
}

function isSource(v: unknown): v is SalesLeadSource {
  return typeof v === "string" && (SALES_LEAD_SOURCES as readonly string[]).includes(v);
}

export function isSalesLeadStage(v: unknown): v is SalesLeadStage {
  return typeof v === "string" && (SALES_LEAD_STAGES as readonly string[]).includes(v);
}

/** Trimmed text; "" and whitespace become null. Control characters are refused (null + flag). */
function text(v: unknown): { value: string | null; bad: boolean } {
  if (v === null || v === undefined) return { value: null, bad: false };
  if (typeof v !== "string") return { value: null, bad: true };
  if (hasControl(v)) return { value: null, bad: true };
  const t = v.trim().replace(/\s+/g, " ");
  return { value: t === "" ? null : t, bad: false };
}

function count(v: unknown, max: number): { value: number | null; bad: boolean } {
  if (v === null || v === undefined) return { value: null, bad: false };
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > max)
    return { value: null, bad: true };
  return { value: v, bad: false };
}

/**
 * Clean a draft. `create` needs an academy name; an edit changes only the keys it carries. The
 * plan is checked against `plans` (the domain's plan ids) so a stale client cannot store a word
 * the console does not know.
 */
export function cleanSalesLead(
  draft: SalesLeadDraft,
  mode: "create" | "update",
  plans: readonly string[],
): Cleaned {
  const f: SalesLeadFields = {};
  const fail = (problem: SalesLeadProblem): Cleaned => ({ ok: false, problem });

  if (mode === "create" || has(draft, "academyName")) {
    const n = text(draft.academyName);
    if (n.bad || !n.value || n.value.length > SALES_LEAD_LIMITS.academyName)
      return fail("academy_name");
    f.academyName = n.value;
  }
  for (const [key, problem, max] of [
    ["contactName", "contact_name", SALES_LEAD_LIMITS.contactName],
    ["contactRole", "contact_role", SALES_LEAD_LIMITS.contactRole],
  ] as const) {
    if (!has(draft, key)) continue;
    const v = text(draft[key]);
    if (v.bad || (v.value && v.value.length > max)) return fail(problem);
    f[key] = v.value;
  }
  if (has(draft, "email")) {
    const v = text(draft.email);
    if (v.bad) return fail("email");
    const email = v.value?.toLowerCase() ?? null;
    if (email && (email.length > SALES_LEAD_LIMITS.email || !EMAIL_RE.test(email)))
      return fail("email");
    f.email = email;
  }
  if (has(draft, "phone")) {
    const v = text(draft.phone);
    if (v.bad || (v.value && !PHONE_RE.test(v.value))) return fail("phone");
    f.phone = v.value;
  }
  if (has(draft, "country")) {
    const v = text(draft.country);
    const c = v.value?.toUpperCase() ?? null;
    if (v.bad || (c && !COUNTRY_RE.test(c))) return fail("country");
    f.country = c;
  }
  if (has(draft, "athletes")) {
    const v = count(draft.athletes, SALES_LEAD_LIMITS.athletes);
    if (v.bad) return fail("athletes");
    f.athletes = v.value;
  }
  if (has(draft, "branches")) {
    const v = count(draft.branches, SALES_LEAD_LIMITS.branches);
    if (v.bad) return fail("branches");
    f.branches = v.value;
  }
  if (mode === "create" || has(draft, "source")) {
    const s = draft.source ?? "other";
    if (!isSource(s)) return fail("source");
    f.source = s;
  }
  if (has(draft, "demoAt")) {
    const v = draft.demoAt;
    if (v === null || v === undefined || v === "") f.demoAt = null;
    else if (typeof v !== "string" || Number.isNaN(Date.parse(v))) return fail("demo_at");
    else f.demoAt = new Date(v).toISOString();
  }
  if (has(draft, "plan")) {
    const v = text(draft.plan);
    if (v.bad || (v.value && !plans.includes(v.value))) return fail("plan");
    f.plan = v.value;
  }
  return { ok: true, fields: f };
}

/** A stage an operator may set by hand (`invited` and `signed_up` come from the invitation). */
export function isManualStage(v: unknown): v is ManualSalesLeadStage {
  return typeof v === "string" && (MANUAL_SALES_LEAD_STAGES as readonly string[]).includes(v);
}

/** The status an academy invite reports (tenancy `opsListAcademyInvites`). */
export type InviteStatus = "open" | "redeemed" | "revoked" | "expired";

/**
 * The stage the board shows. A redeemed invitation is a sign-up whatever the stored stage says;
 * a stored `invited` whose invitation is gone from the list (older than the list keeps) stays
 * `invited`. An unknown stored word reads as `new`, never as a later stage.
 */
export function effectiveStage(stored: string, inviteStatus: InviteStatus | null): SalesLeadStage {
  if (inviteStatus === "redeemed") return "signed_up";
  return isSalesLeadStage(stored) ? stored : "new";
}

/** Whether a lead can be sent an invitation now: it needs an address and no open invitation. */
export function inviteRefusal(lead: {
  email: string | null;
  inviteStatus: InviteStatus | null;
}): "no_email" | "already_invited" | "signed_up" | null {
  if (lead.inviteStatus === "redeemed") return "signed_up";
  if (lead.inviteStatus === "open") return "already_invited";
  if (!lead.email) return "no_email";
  return null;
}

/**
 * The note the academy invite carries, so the Invites page shows which lead it came from: the
 * academy's name only (never the contact), cut to the invite note's 200 characters.
 */
export function inviteNoteFor(academyName: string): string {
  return academyName.slice(0, 200);
}
