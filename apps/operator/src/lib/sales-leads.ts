import type {
  AcademyInviteStatus,
  ManualSalesLeadStage,
  OperatorSalesLead,
  SalesLeadInput,
  SalesLeadSource,
  SalesLeadStage,
} from "@academorix/api";

/*
 * The Ops sales board (ACA-2636, board `OpsLeads`): a lead is a school or club the sales team talks
 * to before an academy exists. Five columns in funnel order; New, Contacted and Demo booked are set
 * by hand, Invited by the lead drawer's Send invitation and Signed up by the server once that
 * invitation was used. Pure: the form rules, the columns, the figures and the invitation word, so
 * every one is unit-tested. The server re-checks every field.
 */

export const SALES_BOARD_STAGES = [
  "new",
  "contacted",
  "demo_booked",
  "invited",
  "signed_up",
] as const satisfies readonly SalesLeadStage[];

export const MANUAL_STAGES = [
  "new",
  "contacted",
  "demo_booked",
] as const satisfies readonly ManualSalesLeadStage[];

export const LEAD_SOURCES = [
  "website_demo",
  "referral",
  "event",
  "outbound",
  "other",
] as const satisfies readonly SalesLeadSource[];

export function isManualStage(v: string): v is ManualSalesLeadStage {
  return (MANUAL_STAGES as readonly string[]).includes(v);
}

export function isLeadSource(v: string): v is SalesLeadSource {
  return (LEAD_SOURCES as readonly string[]).includes(v);
}

/** What the Leads page shows: the sales board, or academies already trying Academorix. */
export type LeadsSection = "sales" | "trials";
export const LEADS_SECTIONS = ["sales", "trials"] as const satisfies readonly LeadsSection[];

/** A saved section word read back: anything else is the sales board. */
export function parseLeadsSection(value: unknown): LeadsSection {
  return value === "trials" ? "trials" : "sales";
}

export interface SalesBoardColumn<L> {
  stage: SalesLeadStage;
  leads: L[];
}

/**
 * The board's columns, newest lead first in each (the board's ages count up down a column). A lead
 * whose stage this build does not know is left out, never put in a wrong column.
 */
export function salesBoardColumns<L extends Pick<OperatorSalesLead, "stage" | "createdAt" | "id">>(
  leads: readonly L[],
): SalesBoardColumn<L>[] {
  return SALES_BOARD_STAGES.map((stage) => ({
    stage,
    leads: leads
      .filter((l) => l.stage === stage)
      .sort((a, b) =>
        a.createdAt !== b.createdAt
          ? a.createdAt > b.createdAt
            ? -1
            : 1
          : a.id.localeCompare(b.id),
      ),
  }));
}

/** The page's figures: open leads (not signed up), demo requests among them, booked, invited. */
export function salesFigures(leads: readonly Pick<OperatorSalesLead, "stage" | "source">[]): {
  open: number;
  demoRequests: number;
  demoBooked: number;
  invited: number;
} {
  const open = leads.filter((l) => l.stage !== "signed_up");
  return {
    open: open.length,
    demoRequests: open.filter((l) => l.source === "website_demo").length,
    demoBooked: leads.filter((l) => l.stage === "demo_booked").length,
    invited: leads.filter((l) => l.stage === "invited").length,
  };
}

/** Whole days since `iso` (never negative). */
export function ageDays(iso: string, now: number = Date.now()): number {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : Math.max(0, Math.floor((now - t) / 86_400_000));
}

/** Search across the academy, the contact, the address and the country code. */
export function matchesLead(
  query: string,
  l: Pick<OperatorSalesLead, "academyName" | "contactName" | "email" | "country">,
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [l.academyName, l.contactName, l.email, l.country].some(
    (v) => v !== null && v.toLowerCase().includes(q),
  );
}

/**
 * The invitation word on the drawer's Recent invitations: open → Sent, redeemed → Accepted,
 * expired, revoked; null (older than the invite list keeps) → Sent, which is all that is known.
 */
export type InvitationWord = "sent" | "accepted" | "expired" | "revoked";
export function invitationWord(status: AcademyInviteStatus | null): InvitationWord {
  if (status === "redeemed") return "accepted";
  if (status === "expired") return "expired";
  if (status === "revoked") return "revoked";
  return "sent";
}

/** The newest invitations sent from leads, for the drawer's Recent invitations. */
export function recentInvitations<L extends Pick<OperatorSalesLead, "id" | "invitation">>(
  leads: readonly L[],
  max = 5,
): L[] {
  return leads
    .filter((l) => l.invitation !== null)
    .sort((a, b) => {
      const x = a.invitation?.sentAt ?? "";
      const y = b.invitation?.sentAt ?? "";
      return x !== y ? (x > y ? -1 : 1) : a.id.localeCompare(b.id);
    })
    .slice(0, max);
}

/** Why Send invitation is not offered for a lead, or null when it is. */
export function sendRefusal(
  l: Pick<OperatorSalesLead, "email" | "invitation" | "stage">,
): "noEmail" | "open" | "signedUp" | null {
  if (l.stage === "signed_up" || l.invitation?.status === "redeemed") return "signedUp";
  if (l.invitation?.status === "open") return "open";
  if (!l.email) return "noEmail";
  return null;
}

/** The add / edit form as typed (numbers and the demo time are text until sent). */
export interface LeadForm {
  academyName: string;
  contactName: string;
  contactRole: string;
  email: string;
  phone: string;
  country: string;
  athletes: string;
  branches: string;
  source: SalesLeadSource;
  /** `YYYY-MM-DDTHH:mm` from a datetime-local field, in the operator's own time zone. */
  demoAt: string;
  plan: string;
}

export const EMPTY_LEAD_FORM: LeadForm = {
  academyName: "",
  contactName: "",
  contactRole: "",
  email: "",
  phone: "",
  country: "",
  athletes: "",
  branches: "",
  source: "website_demo",
  demoAt: "",
  plan: "",
};

export type LeadFormProblem =
  | "academyName"
  | "email"
  | "phone"
  | "country"
  | "athletes"
  | "branches"
  | "demoAt";

const COUNT = /^\d{1,6}$/;

/** The first field the server would refuse, or null. */
export function leadFormProblem(f: LeadForm): LeadFormProblem | null {
  const name = f.academyName.trim();
  if (!name || name.length > 120) return "academyName";
  const email = f.email.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "email";
  const phone = f.phone.trim();
  if (phone && !/^\+?[0-9 ()-]{6,32}$/.test(phone)) return "phone";
  if (f.country && !/^[A-Za-z]{2}$/.test(f.country)) return "country";
  if (f.athletes.trim() && !(COUNT.test(f.athletes.trim()) && Number(f.athletes) <= 100_000))
    return "athletes";
  if (f.branches.trim() && !(COUNT.test(f.branches.trim()) && Number(f.branches) <= 1_000))
    return "branches";
  if (f.demoAt && Number.isNaN(new Date(f.demoAt).getTime())) return "demoAt";
  return null;
}

const textOrNull = (v: string): string | null => (v.trim() ? v.trim() : null);
const countOrNull = (v: string): number | null => (v.trim() ? Number(v.trim()) : null);
/** A datetime-local value is the operator's wall time: `new Date` reads it as local time. */
const demoOrNull = (v: string): string | null => (v ? new Date(v).toISOString() : null);

/** Every field of a valid form, as the server takes it. */
export function leadInput(f: LeadForm): SalesLeadInput & { academyName: string } {
  return {
    academyName: f.academyName.trim(),
    contactName: textOrNull(f.contactName),
    contactRole: textOrNull(f.contactRole),
    email: textOrNull(f.email),
    phone: textOrNull(f.phone),
    country: f.country ? f.country.toUpperCase() : null,
    athletes: countOrNull(f.athletes),
    branches: countOrNull(f.branches),
    source: f.source,
    demoAt: demoOrNull(f.demoAt),
    plan: f.plan || null,
  };
}

/** `YYYY-MM-DDTHH:mm` in local time for a datetime-local field ("" for none). */
export function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** The form for an existing lead. */
export function formOf(l: OperatorSalesLead): LeadForm {
  return {
    academyName: l.academyName,
    contactName: l.contactName ?? "",
    contactRole: l.contactRole ?? "",
    email: l.email ?? "",
    phone: l.phone ?? "",
    country: l.country ?? "",
    athletes: l.athletes === null ? "" : String(l.athletes),
    branches: l.branches === null ? "" : String(l.branches),
    source: l.source,
    demoAt: toLocalInput(l.demoAt),
    plan: l.plan ?? "",
  };
}

/** Only what changed against the lead (an edit sends nothing else). */
export function leadChanges(l: OperatorSalesLead, f: LeadForm): SalesLeadInput {
  const next = leadInput(f);
  const out: SalesLeadInput = {};
  if (next.academyName !== l.academyName) out.academyName = next.academyName;
  if (next.contactName !== l.contactName) out.contactName = next.contactName;
  if (next.contactRole !== l.contactRole) out.contactRole = next.contactRole;
  if (next.email !== l.email) out.email = next.email;
  if (next.phone !== l.phone) out.phone = next.phone;
  if (next.country !== l.country) out.country = next.country;
  if (next.athletes !== l.athletes) out.athletes = next.athletes;
  if (next.branches !== l.branches) out.branches = next.branches;
  if (next.source !== l.source) out.source = next.source;
  // Compared at the minute the field shows, so an untouched demo time is not resent.
  if (f.demoAt !== toLocalInput(l.demoAt)) out.demoAt = next.demoAt;
  if (next.plan !== l.plan) out.plan = next.plan;
  return out;
}
