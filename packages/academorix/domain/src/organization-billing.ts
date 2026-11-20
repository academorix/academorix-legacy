/*
 * Organization billing (row 2.72, owner decision 8.13, 2026-10-18) — what an ORGANIZATION (the
 * account above its academies) pays Academorix. Pure rules; the tenancy service feeds them.
 *
 *   - One subscription per organization. Its plan (the single catalogue, `ACADEMY_PLANS`) sets the
 *     limits — academies, branches, active athletes, staff seats — across every academy, and the
 *     features.
 *   - Academies and branches past the allowance are add-on seats, billed automatically each period
 *     and quoted before checkout (`addOnQuote`).
 *   - One invoice per organization with a line per academy and per branch; an academy with its own
 *     billing entity (own VAT / CR) gets its own invoice for its lines (`organizationInvoices`).
 *   - Usage credits (AI, SMS, WhatsApp) are one pool per organization; each academy may be capped
 *     (an academy setting; 0 = no cap) — `creditRoom`.
 *
 * Money is integer minor units of the price list's currency.
 */

import { seatMonthlyMinor } from "./pricing-catalogue";
import {
  ACADEMY_PLAN_CURRENCY,
  ACADEMY_PLANS,
  ANNUAL_MONTHS_CHARGED,
  aiTokenCreditAllowance,
  isAcademyPlanId,
  videoAnalysisAllowance,
  type AcademyPlanId,
  type BillingInterval,
} from "./academy-plans";

export type OrganizationLimitKind = "academies" | "branches" | "activeAthletes" | "staffSeats";

export type AddOnSeatKind = "academy" | "branch";

/** One academy of the organization as billing sees it. Order = seat order (oldest first). */
export interface OrganizationAcademy {
  tenantId: string;
  name: string;
  /** The academy's own billing entity (own VAT / CR, own invoice); null = the organization's. */
  billingEntityId: string | null;
  /** Live branches, oldest first. */
  branches: readonly { scopeId: string; name: string }[];
  /** null = the count's owner was unavailable (counted as 0, flagged `partial`). */
  activeAthletes: number | null;
  staffSeats: number | null;
}

export interface OrganizationUsage {
  academies: number;
  branches: number;
  activeAthletes: number;
  staffSeats: number;
  /** True when some academy's athlete or staff count was unavailable. */
  partial: boolean;
}

export function organizationUsage(academies: readonly OrganizationAcademy[]): OrganizationUsage {
  let branches = 0;
  let activeAthletes = 0;
  let staffSeats = 0;
  let partial = false;
  for (const a of academies) {
    branches += a.branches.length;
    activeAthletes += a.activeAthletes ?? 0;
    staffSeats += a.staffSeats ?? 0;
    if (a.activeAthletes === null || a.staffSeats === null) partial = true;
  }
  return { academies: academies.length, branches, activeAthletes, staffSeats, partial };
}

/** The organization-wide limits a plan sets (`null` = unlimited). */
export function organizationLimits(
  plan: AcademyPlanId,
): Readonly<Record<OrganizationLimitKind, number | null>> {
  const def = ACADEMY_PLANS[plan];
  return {
    academies: def.organization.academies,
    branches: def.limits.branches,
    activeAthletes: def.limits.athletes,
    staffSeats: def.limits.staffLogins,
  };
}

const included = (plan: AcademyPlanId, kind: AddOnSeatKind): number | null =>
  kind === "academy"
    ? ACADEMY_PLANS[plan].organization.academies
    : ACADEMY_PLANS[plan].limits.branches;

/** Add-on seats in use: academies and branches past the plan's allowance. */
export function addOnSeats(
  plan: AcademyPlanId,
  usage: Pick<OrganizationUsage, "academies" | "branches">,
): Record<AddOnSeatKind, number> {
  const over = (kind: AddOnSeatKind, used: number) => {
    const max = included(plan, kind);
    return max === null ? 0 : Math.max(0, used - max);
  };
  return { academy: over("academy", usage.academies), branch: over("branch", usage.branches) };
}

/**
 * One add-on seat's price for a billing period (yearly = `ANNUAL_MONTHS_CHARGED` months), in the
 * academy's price-book currency (L4: the catalogue's AED / SAR / USD, QAR on the AED digits);
 * null when the plan doesn't sell it or the currency has no seat price yet (quoted by sales).
 */
export function addOnPeriodPriceMinor(
  plan: AcademyPlanId,
  kind: AddOnSeatKind,
  interval: BillingInterval,
  currency: string = ACADEMY_PLAN_CURRENCY,
): number | null {
  const monthly = seatMonthlyMinor(plan, kind, currency);
  if (monthly === null) return null;
  return interval === "month" ? monthly : monthly * ANNUAL_MONTHS_CHARGED;
}

export interface AddOnQuote {
  /** New add-on seats adding `adding` more would start billing. */
  seats: number;
  /** What those seats add per billing period. */
  periodMinor: number;
  /** False when the plan sells no add-ons and the allowance is full (upgrade or contact sales). */
  allowed: boolean;
}

/**
 * What adding `adding` more academies or branches costs, shown before checkout: 0 seats inside the
 * allowance; past it, one add-on seat each at the plan's add-on price.
 */
export function addOnQuote(
  plan: AcademyPlanId,
  usage: Pick<OrganizationUsage, "academies" | "branches">,
  kind: AddOnSeatKind,
  adding = 1,
  interval: BillingInterval = "month",
  currency: string = ACADEMY_PLAN_CURRENCY,
): AddOnQuote {
  const used = kind === "academy" ? usage.academies : usage.branches;
  const max = included(plan, kind);
  const seats = max === null ? 0 : Math.max(0, used + adding - Math.max(max, used));
  if (seats === 0) return { seats: 0, periodMinor: 0, allowed: true };
  const price = addOnPeriodPriceMinor(plan, kind, interval, currency);
  if (price === null) return { seats, periodMinor: 0, allowed: false };
  return { seats, periodMinor: seats * price, allowed: true };
}

export type OrganizationInvoiceLineKind = "plan" | "academy" | "branch";

export interface OrganizationInvoiceLine {
  kind: OrganizationInvoiceLineKind;
  /** The academy the line is for (null on the plan line). */
  tenantId: string | null;
  /** The branch the line is for (branch lines only). */
  scopeId: string | null;
  label: string;
  /** True when the line is an add-on seat (past the plan's allowance). */
  addOn: boolean;
  amountMinor: number;
}

export interface OrganizationInvoice {
  /** null = the organization's invoice; else the academy's own billing entity. */
  billingEntityId: string | null;
  lines: OrganizationInvoiceLine[];
  totalMinor: number;
}

/**
 * The invoices one billing period produces. The plan line and every academy on the organization's
 * entity go on the organization's invoice; an academy with its own billing entity gets an invoice
 * of its own with its academy and branch lines (add-on seats it uses, 0 for included ones). Seats
 * are handed out in the order given (oldest first), so the earliest academies / branches are the
 * included ones.
 */
export function organizationInvoices(
  plan: AcademyPlanId,
  interval: BillingInterval,
  planPeriodMinor: number,
  academies: readonly OrganizationAcademy[],
  currency: string = ACADEMY_PLAN_CURRENCY,
): OrganizationInvoice[] {
  const academyMax = included(plan, "academy");
  const branchMax = included(plan, "branch");
  const academyPrice = addOnPeriodPriceMinor(plan, "academy", interval, currency) ?? 0;
  const branchPrice = addOnPeriodPriceMinor(plan, "branch", interval, currency) ?? 0;
  const drafts = new Map<string | null, OrganizationInvoice>();
  const draft = (entity: string | null) => {
    let d = drafts.get(entity);
    if (!d) drafts.set(entity, (d = { billingEntityId: entity, lines: [], totalMinor: 0 }));
    return d;
  };
  const push = (d: OrganizationInvoice, line: OrganizationInvoiceLine) => {
    d.lines.push(line);
    d.totalMinor += line.amountMinor;
  };
  push(draft(null), {
    kind: "plan",
    tenantId: null,
    scopeId: null,
    label: ACADEMY_PLANS[plan].name,
    addOn: false,
    amountMinor: planPeriodMinor,
  });
  let branchSeat = 0;
  academies.forEach((a, i) => {
    const d = draft(a.billingEntityId);
    const academyAddOn = academyMax !== null && i >= academyMax;
    push(d, {
      kind: "academy",
      tenantId: a.tenantId,
      scopeId: null,
      label: a.name,
      addOn: academyAddOn,
      amountMinor: academyAddOn ? academyPrice : 0,
    });
    for (const b of a.branches) {
      const branchAddOn = branchMax !== null && branchSeat >= branchMax;
      branchSeat += 1;
      push(d, {
        kind: "branch",
        tenantId: a.tenantId,
        scopeId: b.scopeId,
        label: b.name,
        addOn: branchAddOn,
        amountMinor: branchAddOn ? branchPrice : 0,
      });
    }
  });
  return [...drafts.values()];
}

// ── Usage credits ───────────────────────────────────────────────────────────────────────────

/**
 * `video` (owner decision 2026-11-12): Video Analytics, metered in videos, pooled like the others.
 * `ai` is the Sidekick allowance (answers while `ai.credits.tokenPriced` is off, credits on).
 */
export type UsageCreditChannel = "ai" | "sms" | "whatsapp" | "video";

export const USAGE_CREDIT_CHANNELS: readonly UsageCreditChannel[] = [
  "ai",
  "sms",
  "whatsapp",
  "video",
];

/** The academy setting holding an academy's monthly cap on the organization's pool (0 = no cap). */
export const CREDIT_CAP_SETTING: Readonly<Record<UsageCreditChannel, string>> = {
  ai: "billing.credits.ai.academyCap",
  sms: "billing.credits.sms.academyCap",
  whatsapp: "billing.credits.whatsapp.academyCap",
  video: "billing.credits.video.academyCap",
};

/**
 * The organization's monthly pool for a channel (`null` = unlimited). No plan record or an unknown
 * id is unlimited, as with the limits (sales-provisioned).
 */
export function organizationCreditPool(
  plan: string | null,
  channel: UsageCreditChannel,
  opts: { tokenPriced?: boolean; pinnedVersion?: number | null } = {},
): number | null {
  if (!isAcademyPlanId(plan)) return null;
  const def = ACADEMY_PLANS[plan];
  // M5: a live subscription pinned before price-book version 4 keeps that version's allowances.
  if (channel === "video") return videoAnalysisAllowance(plan, "active", opts.pinnedVersion);
  if (channel === "ai")
    return opts.tokenPriced
      ? aiTokenCreditAllowance(plan, "active", opts.pinnedVersion)
      : def.aiCreditsPerMonth;
  return def.managedMessagesPerMonth;
}

/**
 * Credits an academy may still use this month: what is left of the organization's pool, and of
 * the academy's own cap (`academyCap` 0 or null = no cap). `null` = unlimited.
 */
export function creditRoom(r: {
  pool: number | null;
  poolUsed: number;
  academyCap: number | null;
  academyUsed: number;
}): number | null {
  const fromPool = r.pool === null ? null : Math.max(0, r.pool - r.poolUsed);
  const fromCap = r.academyCap ? Math.max(0, r.academyCap - r.academyUsed) : null;
  if (fromPool === null) return fromCap;
  return fromCap === null ? fromPool : Math.min(fromPool, fromCap);
}
