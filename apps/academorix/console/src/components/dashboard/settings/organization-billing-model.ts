/*
 * Organization → Billing, the view model (R1-107), pure: no React, no router, no aliases. It reads
 * the server's `GET /account/billing` answer and only arranges it for the page: one meter per
 * organization limit, the quote for one more academy or branch, and the next period's invoices
 * with the organization's first. It never prices anything itself, never decides who may see it,
 * and never adds amounts across currencies: every amount here is in the answer's one `currency`,
 * and each invoice keeps the total the server worked out.
 */

/** The parts of the server's answer this model reads (the `OrganizationBilling` contract). */
export interface BillingAnswer {
  plan: string | null;
  name: string;
  interval: "month" | "year";
  currency: string;
  limits: Readonly<Record<LimitKind, number | null>> | null;
  usage: Readonly<Record<LimitKind, number>> & { partial: boolean };
  addOnSeats: { academy: number; branch: number };
  nextAddOn: { academy: QuoteAnswer; branch: QuoteAnswer };
  invoices: readonly InvoiceAnswer[];
}

export interface QuoteAnswer {
  seats: number;
  periodMinor: number;
  allowed: boolean;
}

export interface InvoiceAnswer {
  billingEntityId: string | null;
  lines: readonly {
    kind: "plan" | "academy" | "branch";
    tenantId: string | null;
    scopeId: string | null;
    label: string;
    addOn: boolean;
    amountMinor: number;
  }[];
  totalMinor: number;
}

export const LIMIT_KINDS = ["academies", "branches", "activeAthletes", "staffSeats"] as const;
export type LimitKind = (typeof LIMIT_KINDS)[number];

/**
 * The organization is told from 80 % (board OrgMap: "warned at 80% and 100%, never cut off"). Past
 * the allowance is `danger`: add-on seats are billed (academies, branches) or the plan is exceeded.
 */
export const WARN_AT = 0.8;

export type MeterTone = "ok" | "warning" | "danger";

export interface UsageMeter {
  kind: LimitKind;
  used: number;
  /** null = no limit on the plan. */
  limit: number | null;
  /** Whole percent of the limit used (may pass 100); null without a limit. */
  percent: number | null;
  tone: MeterTone;
}

/** One meter per organization limit, in the board's order. */
export function usageMeters(b: Pick<BillingAnswer, "limits" | "usage">): UsageMeter[] {
  return LIMIT_KINDS.map((kind) => {
    const used = b.usage[kind];
    const limit = b.limits ? b.limits[kind] : null;
    if (limit === null) return { kind, used, limit, percent: null, tone: "ok" };
    const ratio = limit > 0 ? used / limit : used > 0 ? 1 : 0;
    const tone: MeterTone = ratio > 1 ? "danger" : ratio >= WARN_AT ? "warning" : "ok";
    return { kind, used, limit, percent: Math.round(ratio * 100), tone };
  });
}

export type QuoteView =
  /** Inside the plan's allowance: nothing more to pay. */
  | { kind: "included" }
  /** Past the allowance: add-on seats at this price per billing period. */
  | { kind: "addOn"; seats: number; periodMinor: number }
  /** The plan sells no add-on and the allowance is full: upgrade or ask sales. */
  | { kind: "notSold" };

/** What one more academy or branch costs, as the server quoted it. */
export function quoteView(q: QuoteAnswer): QuoteView {
  if (!q.allowed) return { kind: "notSold" };
  if (q.seats === 0) return { kind: "included" };
  return { kind: "addOn", seats: q.seats, periodMinor: q.periodMinor };
}

export interface InvoiceLineView {
  id: string;
  kind: "plan" | "academy" | "branch";
  label: string;
  addOn: boolean;
  amountMinor: number;
}

export interface InvoiceView {
  id: string;
  /** `organization`: the organization's own invoice; `entity`: an academy's own billing entity. */
  kind: "organization" | "entity";
  billingEntityId: string | null;
  /** The academies whose lines it carries, in line order (no repeats). */
  academyNames: string[];
  lines: InvoiceLineView[];
  /** The server's total for this invoice (never re-added here). */
  totalMinor: number;
  /** How much of it is add-on seats, for the "of which add-ons" line. */
  addOnMinor: number;
}

/** The next period's invoices, the organization's first, each with its own lines and total. */
export function invoiceViews(invoices: readonly InvoiceAnswer[]): InvoiceView[] {
  const views = invoices.map((inv, i): InvoiceView => {
    const academyNames: string[] = [];
    for (const l of inv.lines)
      if (l.kind === "academy" && !academyNames.includes(l.label)) academyNames.push(l.label);
    return {
      id: inv.billingEntityId ?? `organization-${i}`,
      kind: inv.billingEntityId === null ? "organization" : "entity",
      billingEntityId: inv.billingEntityId,
      academyNames,
      lines: inv.lines.map((l, n) => ({
        id: `${l.kind}:${l.scopeId ?? l.tenantId ?? "plan"}:${n}`,
        kind: l.kind,
        label: l.label,
        addOn: l.addOn,
        amountMinor: l.amountMinor,
      })),
      totalMinor: inv.totalMinor,
      addOnMinor: inv.lines.filter((l) => l.addOn).reduce((n, l) => n + l.amountMinor, 0),
    };
  });
  return [
    ...views.filter((v) => v.kind === "organization"),
    ...views.filter((v) => v.kind === "entity"),
  ];
}

export interface BillingView {
  /** No plan record: a plan agreed with sales, with no limits, add-ons or preview here. */
  custom: boolean;
  planName: string;
  interval: "month" | "year";
  currency: string;
  meters: UsageMeter[];
  /** Some academy's counts could not be read: the figures may be low. */
  partial: boolean;
  /** Add-on seats billed now. */
  addOnSeats: { academy: number; branch: number };
  quotes: { academy: QuoteView; branch: QuoteView };
  invoices: InvoiceView[];
}

export function billingView(b: BillingAnswer): BillingView {
  return {
    custom: b.plan === null,
    planName: b.name,
    interval: b.interval,
    currency: b.currency,
    meters: usageMeters(b),
    partial: b.usage.partial,
    addOnSeats: { ...b.addOnSeats },
    quotes: { academy: quoteView(b.nextAddOn.academy), branch: quoteView(b.nextAddOn.branch) },
    invoices: invoiceViews(b.invoices),
  };
}
