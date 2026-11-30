/*
 * Settings, Money as two tabs (R1-19) and ZATCA states (R1-68). Pure and display only: nothing here
 * decides what may be charged or sent. `money-model.test.ts` runs it with `node:test`.
 * Icons are named, not imported, so the file has no UI dependency; the screens map the names.
 */

export type MoneyTab = "payments" | "invoicing";

export const MONEY_TABS: readonly MoneyTab[] = ["payments", "invoicing"];

/** The route of a tab. Payments keeps `/settings/payments`, Invoicing `/settings/invoicing`. */
export const moneyTabHref = (tab: MoneyTab): string => `/settings/${tab}`;

/**
 * Which tab an address belongs to. `pay` (Academorix Pay) is part of Payments; `sales-billing`
 * (the old Sales & invoicing page) is part of Invoicing. Anything else: not a Money tab.
 */
export function moneyTabOf(pathname: string): MoneyTab | null {
  const seg = pathname.replace(/^\/settings\/?/, "").split(/[/?#]/)[0] ?? "";
  if (seg === "payments" || seg === "pay") return "payments";
  if (seg === "invoicing" || seg === "sales-billing") return "invoicing";
  return null;
}

/** A framework page (or some of its groups) drawn by the Shared Renderer inside a tab. */
export interface MoneySection {
  page: string;
  groups?: readonly string[];
}

/**
 * What each tab draws from the settings framework. Between them the two tabs hold everything the old
 * Sales & invoicing page drew, so folding that page away loses no key.
 */
export const MONEY_SECTIONS: Readonly<Record<MoneyTab, readonly MoneySection[]>> = {
  payments: [{ page: "payments", groups: ["methods"] }, { page: "currency" }],
  invoicing: [
    { page: "tax" },
    { page: "invoices" },
    { page: "refunds" },
    { page: "documents" },
    { page: "financeEmails" },
  ],
};

// --- ZATCA ------------------------------------------------------------------------------------

export type ZatcaTone = "success" | "warning" | "danger" | "default";
export type ZatcaIconName = "check" | "clock" | "alert";

export interface ZatcaStateView {
  /** `pending` · `cleared` · `reported` · `rejected` · `failed`; anything else is `unknown`. */
  state: "pending" | "cleared" | "reported" | "rejected" | "failed" | "unknown";
  tone: ZatcaTone;
  icon: ZatcaIconName;
}

const STATES: Readonly<Record<string, ZatcaStateView>> = {
  cleared: { state: "cleared", tone: "success", icon: "check" },
  reported: { state: "reported", tone: "success", icon: "check" },
  pending: { state: "pending", tone: "warning", icon: "clock" },
  rejected: { state: "rejected", tone: "danger", icon: "alert" },
  failed: { state: "failed", tone: "danger", icon: "alert" },
};

/** How a clearance / reporting status is worded and coloured: an icon and a word, never colour alone. */
export const zatcaStateView = (status: string): ZatcaStateView =>
  STATES[status.toLowerCase()] ?? { state: "unknown", tone: "default", icon: "clock" };

export interface SubmissionLike {
  documentId: string;
  /** `invoice` or `creditNote`; a row without it is taken as an invoice's. */
  documentKind?: string;
  number: string;
  status: string;
}

/**
 * The submission of each invoice, found by its id or its number. The server returns a row only for
 * documents it signed, so an invoice without one has no ZATCA state to show. The queue is newest
 * first, so the first row of a document wins. A credit note's row is found by its own id only: its
 * number may equal an invoice's and must never give that invoice a state.
 */
export function zatcaStateIndex(rows: readonly SubmissionLike[] | undefined): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of rows ?? []) {
    if (!out.has(r.documentId)) out.set(r.documentId, r.status);
    const isInvoice = !r.documentKind || r.documentKind === "invoice";
    if (isInvoice && r.number && !out.has(r.number)) out.set(r.number, r.status);
  }
  return out;
}

/** The most submissions the ZATCA queue answers (the server's newest-first page). */
export const ZATCA_LIST_CAP = 100;

/**
 * An invoice's ZATCA state. Missing from a complete list: it has no submission (null, a dash).
 * Missing from a list cut at its cap: it may be an older one, even a rejected one, so "unknown",
 * never a blank (lead verdict Y5).
 */
export function zatcaStateOf(
  index: ReadonlyMap<string, string>,
  invoice: { id: string; number: string },
  complete = true,
): ZatcaStateView | null {
  const status = index.get(invoice.id) ?? index.get(String(invoice.number));
  if (status !== undefined) return zatcaStateView(status);
  return complete ? null : zatcaStateView("unknown");
}

/** The sandbox check, in words: `ok`, `warning` (passed with messages), `error` or `unknown`. */
export interface SandboxResultLike {
  status: string;
  httpStatus: number;
  messages: readonly string[];
}

export interface SandboxWords {
  outcome: "ok" | "warning" | "error" | "unknown";
  tone: ZatcaTone;
  icon: ZatcaIconName;
  /** The server's own messages, trimmed and without blanks. */
  messages: readonly string[];
}

export function sandboxWords(r: SandboxResultLike): SandboxWords {
  const status = r.status.toUpperCase();
  const messages = r.messages.map((m) => m.trim()).filter(Boolean);
  const accepted = r.httpStatus >= 200 && r.httpStatus < 300;
  if (!accepted || status === "ERROR" || status === "REJECTED")
    return { outcome: "error", tone: "danger", icon: "alert", messages };
  if (status === "WARNING") return { outcome: "warning", tone: "warning", icon: "alert", messages };
  // Only a status the console knows is a pass; anything else is "unknown", never a green tick (Y2).
  // Accepted with messages is accepted with warnings (an error would not be a 2xx answer).
  if ((status === "PASS" || status === "CLEARED" || status === "REPORTED") && messages.length > 0)
    return { outcome: "warning", tone: "warning", icon: "alert", messages };
  if (status === "PASS" || status === "CLEARED" || status === "REPORTED")
    return { outcome: "ok", tone: "success", icon: "check", messages };
  return { outcome: "unknown", tone: "default", icon: "clock", messages };
}
